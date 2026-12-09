import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { folder } from '../../tools/flow/test/lib/folder.mjs'
import { call, started } from '../../tools/flow/test/lib/transcript.mjs'
import { readState } from '../../tools/flow/lib/state.mjs'
import { RULES_DIR, loadBank } from '../../tools/rules/lib/bank.mjs'
import { checklist } from '../../tools/rules/lib/checklist.mjs'
import { videoContext } from '../../tools/rules/lib/context.mjs'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')

// the machine's own locks stay out of it
function video(t, { flow = {}, pad = '' } = {}) {
  const f = folder(t)
  f.put('video.json', { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, capture: 'final', paths: { output: f.output }, ...(flow === null ? {} : { flow }) })
  if (pad) f.put('scratchpad.md', pad)
  f.env = { ...process.env, YT_PROJECT: '', HOME: f.base, YT_SESSIONS: join(f.base, 'ties'), YT_RENDER_LOCK: join(f.base, 'locks', 'render'), YT_HEAVY_LOCK: join(f.base, 'locks', 'heavy') }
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
  f.prompt('Another session sent a message:\n<cross-session-message from="x">go</cross-session-message>')
  assert.equal(readState(f.root).ownerAt, null)
  f.prompt('go on')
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

// a video with work to pick up: the next step is an agent's (start is done, the thumbnail ideas are missing; the thumbnail comes before the hook since 2026-12-09)
function driven(t, { flow = {}, drive = true } = {}) {
  const f = video(t, { flow: { ...flow, drive } })
  // the start's rules check stands, so the next step is the thumbnail and not the start reopened for its rules
  const bank = loadBank(RULES_DIR)
  f.put('rules/idea.json', checklist(bank, 'idea', videoContext(bank, [], { root: f.root })).lines.map((l) => ({ id: l.split(' ')[0], verdict: 'pass', why: 'x' })))
  f.start()
  f.prompt('go on')
  f.log = (...rows) => f.put('../log.jsonl', rows.join('\n') + '\n')
  f.log(started('owner'), call('Edit', { file_path: join(f.root, 'brief.md') }))
  f.stop = (more = {}) => {
    const r = f.run('stop', { transcript_path: join(f.base, 'log.jsonl'), last_assistant_message: 'Done.', permission_mode: 'default', background_tasks: [], ...more })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout ? JSON.parse(r.stdout) : null
  }
  return f
}

test('the stop hook sends a session on once for a stage with the same inputs', (t) => {
  const f = driven(t)
  const out = f.stop()
  assert.equal(out.decision, 'block')
  assert.match(out.reason, /^yt flow: the next step is the thumbnail stage/)
  assert.ok(out.reason.length <= 600)
  assert.equal(f.read('flow/lease.json').session, 's1')
  assert.equal(f.stop(), null)
})

test('the stop hook is silent with drive off, with the flow off, for a helper, and for a question', (t) => {
  assert.equal(driven(t, { drive: false }).stop(), null)
  const f = driven(t)
  assert.equal(f.stop({ agent_id: 'a1' }), null)
  assert.equal(f.stop({ last_assistant_message: 'Shall I?' }), null)
  assert.equal(f.stop({ transcript_path: '/nowhere.jsonl' }), null)
  assert.equal(f.stop({ background_tasks: [{ status: 'running' }] }), null)
  assert.equal(f.stop({ permission_mode: 'plan' }), null)
  assert.equal(existsSync(join(f.root, 'flow', 'lease.json')), false)
  assert.equal(f.stop().decision, 'block')
})

test('the stop hook: another session drives, a lock is held, paused', (t) => {
  const f = driven(t)
  f.put('flow/lease.json', { session: 's2', at: Date.now() })
  assert.equal(f.stop(), null)
  f.put('flow/lease.json', { session: 's2', at: Date.now() - 31 * 60e3 })
  f.put('../locks/render/owner.json', { pid: process.pid })
  assert.equal(f.stop(), null)
  f.put('../locks/render/owner.json', { pid: 2 ** 30 })
  f.put('flow/state.json', { ...f.read('flow/state.json'), paused: { why: 'owner', words: 'stop' } })
  assert.equal(f.stop(), null)
  f.put('flow/state.json', { ...f.read('flow/state.json'), paused: null })
  assert.equal(f.stop().decision, 'block')
})

test('over its cap the stop hook says what was spent, once for each of the owner\'s messages', (t) => {
  const f = driven(t, { flow: { cap: { between: 100 } } })
  const spend = () => f.put('flow/state.json', { ...f.read('flow/state.json'), runs: [{ stage: 'start', start: new Date().toISOString(), end: new Date(Date.now() + 5000).toISOString(), ok: true, spent: 2000 }] })
  spend()
  assert.match(f.stop().systemMessage, /2k token units since the owner's last message/)
  assert.equal(f.stop(), null)
  f.prompt('go on')
  spend()
  assert.match(f.stop().systemMessage, /over its cap/)
})

test('an error in the stop hook lets the session stop and prints one line', (t) => {
  const f = driven(t)
  f.put('flow/state.json', '{')
  const out = f.stop()
  assert.equal(out.decision, undefined)
  assert.match(out.systemMessage, /^yt flow: the next step could not be read \([^\n]+\), so nothing was sent on$/)
  assert.equal(driven(t, { drive: false }).stop(), null)
})

test('a session that never had a session start in the folder takes the baseline first', (t) => {
  const f = video(t, { flow: { drive: true } })
  for (const [p, v] of Object.entries({ 'cut.json': { name: 'v', sources: {}, beats: [{ label: 'a', placeholder: 5, voice: 'A line.' }] } })) f.put(p, v)
  f.put('../log.jsonl', [started('owner'), call('Edit', { file_path: join(f.root, 'cut.json') })].join('\n') + '\n')
  f.run('stop', { transcript_path: join(f.base, 'log.jsonl'), last_assistant_message: 'Done.' })
  assert.equal(existsSync(join(f.root, 'flow', 'baseline.json')), true)
  assert.equal(readState(f.root).paused.why, 'baseline')
})

test('the owner\'s hold stops it in that session until their next message', (t) => {
  const f = driven(t)
  f.prompt('wait, I look at it first')
  assert.equal(f.stop(), null)
  f.log(started('task'), call('Edit', { file_path: join(f.root, 'brief.md') }))
  assert.equal(f.stop(), null)
  assert.doesNotMatch(JSON.stringify(readState(f.root)), /look at it first/)
  f.prompt('<task-notification>\n<task-id>1</task-id>')
  assert.equal(f.stop(), null, 'a notice is not the owner')
  f.prompt('go on')
  assert.equal(f.stop().decision, 'block')
})

test('a question of the owner is answered first', (t) => {
  const f = driven(t)
  f.prompt('why is the brief so long?')
  assert.equal(f.stop(), null)
  f.log(started('task'), call('Edit', { file_path: join(f.root, 'brief.md') }))
  assert.equal(f.stop().decision, 'block')
})

test('what the hook is not told counts as a reason to stop', (t) => {
  const f = driven(t)
  assert.equal(f.stop({ background_tasks: undefined }), null)
  assert.equal(f.stop({ last_assistant_message: undefined }), null)
  assert.equal(f.stop().decision, 'block')
})

test('a command or an edit of a driving session keeps its lease', (t) => {
  const f = driven(t)
  f.stop()
  for (const [event, tool_input] of [['pre-bash', { command: 'ls' }], ['pre-write', { file_path: join(f.root, 'brief.md'), content: 'x' }]]) {
    f.put('flow/lease.json', { session: 's1', at: Date.now() - 40 * 60e3 })
    f.run(event, { tool_input })
    assert.ok(Date.now() - f.read('flow/lease.json').at < 60e3, event)
  }
})

test('a sent-on turn is a run, closed at the session\'s next stop', (t) => {
  const f = driven(t)
  f.stop()
  const open = readState(f.root).runs.at(-1)
  assert.deepEqual([open.stage, open.by, open.session, open.end], ['thumbnail', 'drive', 's1', null])
  f.stop()
  const closed = readState(f.root).runs
  assert.equal(closed.length, 1)
  assert.ok(closed[0].end)
  assert.equal(closed[0].ok, null)
})
