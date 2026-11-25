import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')
const run = (event, input) => spawnSync(process.execPath, [guard, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
const context = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null)

const PAD = '# Scratchpad: V\n\n## Log\n\n| time | rec offset | what | fix | edit note |\n|---|---|---|---|---|\n\n## Changes\n'

function video(capture = { freeze: { paths: ['world'] } }) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-capture-hook-'))
  const out = join(dir, 'out')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, capture }))
  writeFileSync(join(dir, 'scratchpad.md'), PAD)
  mkdirSync(join(dir, 'world'))
  writeFileSync(join(dir, 'world', 'index.html'), 'v1')
  return { dir, out, cards: () => readFileSync(join(dir, 'capture', 'cards.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)), state: () => JSON.parse(readFileSync(join(out, 'capture', 'state.json'), 'utf8')) }
}
const prompt = (v, words) => run('prompt', { cwd: v.dir, session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: words })
const edit = (v, file) => run('pre-write', { cwd: v.dir, tool_name: 'Edit', tool_input: { file_path: file } })

test('a prompt, then an edit in a tracked path, opens a card with the words as typed and a before-freeze', () => {
  const v = video()
  const p = prompt(v, 'make teh sky blue')
  assert.equal(p.status, 0)
  assert.equal(p.stdout, '')
  assert.deepEqual(v.state().pending.map((x) => x.words), ['make teh sky blue'])
  assert.match(readFileSync(join(v.dir, 'capture', 'prompts.jsonl'), 'utf8'), /make teh sky blue/)
  const r = edit(v, join(v.dir, 'world', 'index.html'))
  assert.equal(r.status, 0)
  const out = context(r)
  assert.equal(out.hookEventName, 'PreToolUse')
  assert.equal(out.permissionDecision, undefined, 'capture never decides for the edit')
  assert.match(out.additionalContext, /card R1 opened/)
  const [card] = v.cards()
  assert.equal(card.id, 'R1')
  assert.equal(card.words, 'make teh sky blue')
  assert.equal(card.state, 'open')
  assert.equal(readFileSync(join(v.out, 'capture', 'freezes', 'R1-before', 'files', 'world', 'index.html'), 'utf8'), 'v1')
  assert.deepEqual(v.state(), { pending: [], open: 'R1' })
  // a second edit in the same card is silent
  assert.equal(edit(v, join(v.dir, 'world', 'index.html')).stdout, '')
})

test('the next prompt freezes after and closes a card that changed, and closes one with no change with after null', () => {
  const v = video()
  prompt(v, 'one')
  edit(v, join(v.dir, 'world', 'index.html'))
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v2')
  const p = prompt(v, 'two')
  assert.equal(context(p).hookEventName, 'UserPromptSubmit')
  assert.match(context(p).additionalContext, /card R1 closed.*yt card note R1/)
  assert.equal(readFileSync(join(v.out, 'capture', 'freezes', 'R1-after', 'files', 'world', 'index.html'), 'utf8'), 'v2')
  assert.equal(v.cards()[0].after, 'freezes/R1-after')
  assert.equal(v.cards()[0].state, 'closed')
  edit(v, join(v.dir, 'world', 'index.html'))
  prompt(v, 'three')
  const r2 = v.cards()[1]
  assert.equal(r2.words, 'two')
  assert.equal(r2.after, null)
  assert.equal(r2.state, 'closed')
})

test('prompts with no tracked edit all wait and go on the next card in order, and an untracked edit opens none', () => {
  const v = video()
  prompt(v, 'what is the status?')
  prompt(v, 'ok, now\nmake it big')
  assert.equal(edit(v, join(v.dir, 'scratchpad.md')).stdout, '')
  assert.equal(existsSync(join(v.dir, 'capture', 'cards.jsonl')), false)
  edit(v, join(v.dir, 'world', 'new.js'))
  assert.equal(v.cards()[0].words, 'what is the status?\n\nok, now\nmake it big')
})

test('final mode: no prompt log, no state, no cards, nothing printed', () => {
  const v = video('final')
  assert.equal(prompt(v, 'hello').stdout, '')
  assert.equal(edit(v, join(v.dir, 'world', 'index.html')).stdout, '')
  assert.equal(existsSync(join(v.dir, 'capture')), false)
  assert.equal(existsSync(join(v.out, 'capture')), false)
})

test('outside a video folder the prompt hook prints nothing and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  const r = run('prompt', { cwd: dir, prompt: 'hi' })
  assert.equal(r.status, 0)
  assert.equal(r.stdout, '')
  assert.equal(existsSync(join(dir, 'capture')), false)
})

test('a failed before-freeze still lets the edit through, opens the card and logs a scratchpad row', () => {
  const v = video()
  prompt(v, 'change it')
  // the freezes folder cannot be made: a file stands where it goes
  writeFileSync(join(v.out, 'capture', 'freezes'), 'in the way')
  const r = edit(v, join(v.dir, 'world', 'index.html'))
  assert.equal(r.status, 0)
  const out = context(r)
  assert.equal(out.permissionDecision, undefined)
  assert.match(out.additionalContext, /before-freeze failed/)
  assert.match(v.cards()[0].freezeError, /^before: /)
  assert.match(readFileSync(join(v.dir, 'scratchpad.md'), 'utf8'), /\| capture: the before-freeze of R1 failed .*\| yt freeze before --card R1 \|/)
})

test('a broken capture store never blocks the prompt or the edit', () => {
  const v = video()
  mkdirSync(join(v.out, 'capture'), { recursive: true })
  chmodSync(join(v.out, 'capture'), 0o500)
  try {
    const p = prompt(v, 'go')
    assert.equal(p.status, 0)
    assert.doesNotMatch(p.stdout, /"decision"/)
    const r = edit(v, join(v.dir, 'world', 'index.html'))
    assert.equal(r.status, 0)
    assert.doesNotMatch(r.stdout, /deny/)
  } finally {
    chmodSync(join(v.out, 'capture'), 0o700)
  }
})

test('the raw folder deny still wins over capture', () => {
  const v = video({ freeze: { paths: ['raw'] } })
  mkdirSync(join(v.dir, 'raw'))
  prompt(v, 'x')
  const r = edit(v, join(v.dir, 'raw', 'a.mov'))
  assert.equal(context(r).permissionDecision, 'deny')
  assert.equal(existsSync(join(v.dir, 'capture', 'cards.jsonl')), false)
})

// Shapes taken from real session transcripts: a message from another session comes with a lead line, then the tag.
const WRAPPED = [
  'Another agent session sent a message:\n<cross-session-message from="uds:/tmp/cc-socks/1.sock" from-name="gta6-ab" from-mode="bypass">\nmake the road wider\n</cross-session-message>',
  '<cross-session-message from="x">make the road wider</cross-session-message>',
  '<teammate-message teammate_id="team-lead" summary="next">\nmake the road wider\n</teammate-message>',
  '<task-notification>\n<task-id>b22xofvam</task-id>\n<status>completed</status>\n</task-notification>',
  '<system-reminder>\n[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated background-task event.\n</system-reminder>',
  '[SYSTEM NOTIFICATION - NOT USER INPUT]\nA background task finished.',
  '  \n<local-command-stdout>done</local-command-stdout>',
]

test('a prompt that is a wrapped message from another session or agent is not the owner: no log, no card opened or closed', () => {
  const v = video()
  prompt(v, 'one')
  edit(v, join(v.dir, 'world', 'index.html'))
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v2')
  for (const words of WRAPPED) {
    const p = prompt(v, words)
    assert.equal(p.status, 0)
    assert.equal(p.stdout, '', words)
  }
  assert.equal(readFileSync(join(v.dir, 'capture', 'prompts.jsonl'), 'utf8').trim().split('\n').length, 1, 'only the owner\'s prompt is logged')
  assert.deepEqual(v.state(), { pending: [], open: 'R1' }, 'R1 stays open, nothing waits')
  assert.equal(v.cards().length, 1)
  assert.equal(v.cards()[0].words, 'one')
  // the owner's own words that only mention a tag, or start with plain html, still count
  for (const words of ['why did <teammate-message> show up?', '<div> is too wide, make it narrower']) prompt(v, words)
  assert.equal(v.cards()[0].state, 'closed')
  assert.deepEqual(v.state().pending.map((x) => x.words), ['why did <teammate-message> show up?', '<div> is too wide, make it narrower'])
})
