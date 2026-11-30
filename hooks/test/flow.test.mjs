import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { folder } from '../../tools/flow/test/lib/folder.mjs'
import { readState } from '../../tools/flow/lib/state.mjs'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')

function video(t, { flow = {}, pad = '' } = {}) {
  const f = folder(t)
  f.put('video.json', { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, capture: 'final', paths: { output: f.output }, ...(flow === null ? {} : { flow }) })
  if (pad) f.put('scratchpad.md', pad)
  f.env = { ...process.env, YT_PROJECT: '', HOME: f.base, YT_SESSIONS: join(f.base, 'ties') }
  f.run = (event, input = {}, cwd = f.root) => spawnSync(process.execPath, [guard, event], { input: JSON.stringify({ cwd, session_id: 's1', ...input }), encoding: 'utf8', env: f.env })
  f.start = (source = 'startup', session_id = 's1') => f.run('session-start', { source, session_id })
  f.prompt = (prompt, session_id = 's1') => f.run('prompt', { prompt, session_id })
  return f
}
const PAD = Array.from({ length: 60 }, (_, i) => `- [ ] item ${i} ${'long words '.repeat(30)}`).join('\n')

test('flow off: the session start is today\'s text, a prompt says nothing, no file is written', (t) => {
  const f = video(t, { flow: null, pad: '- [ ] retake the intro\n' })
  assert.equal(f.start().stdout, 'yt video: v, "V", pitch abcdef12\nOpen scratchpad items:\n- retake the intro')
  assert.equal(f.prompt('hello').stdout, '')
  assert.equal(existsSync(join(f.root, 'flow')), false)
})

test('flow on: the slug line and the open items stay, the stages come after, all within 1,500', (t) => {
  const f = video(t, { pad: PAD })
  const out = f.start().stdout
  assert.ok(out.length <= 1500, String(out.length))
  assert.match(out, /^yt video: v/)
  assert.match(out, /- item 0 /)
  assert.ok(out.indexOf('Flow: next is') > out.indexOf('- item 0 '))
})

test('a fresh or cleared start marks the session, a compacted or resumed one does not', (t) => {
  const f = video(t)
  for (const [source, marked] of [['startup', true], ['clear', true], ['compact', false], ['resume', false]]) {
    f.start(source, `s-${source}`)
    assert.equal(Boolean(readState(f.root).sessions[`s-${source}`].startedAt), marked, source)
  }
})

test('a prompt says nothing until a stage changed, then one line once', (t) => {
  const f = video(t)
  f.start()
  assert.equal(f.prompt('hello').stdout, '')
  f.put('hook/candidates.json', { candidates: [] })
  f.put('hook/pick.json', { id: 'a', at: '2026-11-01T00:00:00Z', words: 'yes', sentence: 'It built a city.', family: 'x' })
  const line = JSON.parse(f.prompt('and now').stdout).hookSpecificOutput
  assert.equal(line.hookEventName, 'UserPromptSubmit')
  assert.match(line.additionalContext, /^yt flow: hook /)
  assert.ok(line.additionalContext.length <= 200)
  assert.equal(f.prompt('again').stdout, '')
})

test('the owner\'s prompt is their last word; a message from another session or a note is not', (t) => {
  const f = video(t)
  f.start()
  f.prompt('<task-notification>\n<task-id>1</task-id>')
  assert.equal(readState(f.root).ownerAt, null)
  assert.equal(readState(f.root).sessions.s1.turn.kind, 'note')
  f.prompt('Another session sent a message:\n<cross-session-message from="x">go</cross-session-message>')
  assert.equal(readState(f.root).sessions.s1.turn.kind, 'peer')
  assert.equal(readState(f.root).ownerAt, null)
  f.prompt('go on')
  assert.equal(readState(f.root).sessions.s1.turn.kind, 'owner')
  assert.ok(readState(f.root).ownerAt > 0)
})

test('the capture note and the flow line are one answer', (t) => {
  const f = video(t)
  f.put('video.json', { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, flow: {}, paths: { output: f.output }, capture: { mode: 'build', freeze: { kind: 'copy', paths: ['world'] } } })
  f.put('world/a.js', '1')
  f.start()
  f.prompt('make it bigger')
  f.run('pre-write', { tool_input: { file_path: join(f.root, 'world', 'a.js'), content: '2' } })
  f.put('world/a.js', '2')
  f.put('hook/pick.json', { id: 'a', at: '2026-11-01T00:00:00Z', words: 'yes', sentence: 'It built a city.', family: 'x' })
  f.put('hook/candidates.json', { candidates: [] })
  const text = JSON.parse(f.prompt('next').stdout).hookSpecificOutput.additionalContext
  assert.match(text, /^yt capture: card/)
  assert.match(text, /\nyt flow: hook/)
})

test('a broken state file: today\'s text, no line, exit 0', (t) => {
  const f = video(t)
  f.put('flow/state.json', '{')
  const s = f.start()
  assert.equal(s.status, 0)
  assert.equal(s.stdout, 'yt video: v, "V", pitch abcdef12')
  const p = f.prompt('hello')
  assert.deepEqual([p.status, p.stdout], [0, ''])
})

test('started above the videos: one line for each with the flow on and not shipped, three levels down, nothing written', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'yt-parent-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const put = (dir, flow, extra) => {
    mkdirSync(join(base, dir), { recursive: true })
    writeFileSync(join(base, dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, ...(flow ? { flow: {} } : {}) }))
    if (extra) { mkdirSync(join(base, dir, dirname(extra)), { recursive: true }); writeFileSync(join(base, dir, extra), '{}') }
  }
  put('one', true); put('a/two', true); put('a/b/three', true); put('a/b/c/four', true); put('off', false); put('done', true, 'measure/shipped.json'); put('.hidden', true); put('node_modules/x', true)
  const r = spawnSync(process.execPath, [guard, 'session-start'], { input: JSON.stringify({ cwd: base, session_id: 's', source: 'startup' }), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0)
  assert.deepEqual(r.stdout.split('\n').map((l) => l.match(/^yt flow: (\S+): /)?.[1]), ['one', 'a/two', 'a/b/three'])
  assert.equal(existsSync(join(base, 'one', 'flow')), false)
})

test('started in a plain folder: nothing', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const r = spawnSync(process.execPath, [guard, 'session-start'], { input: JSON.stringify({ cwd: base, session_id: 's', source: 'startup' }), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.deepEqual([r.status, r.stdout], [0, ''])
})
