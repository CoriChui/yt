import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { agentContextNote, agentTranscript, decide, decideMain, handoffPath, mainHandoffDir, readAgent, wroteSomething, CAP, WARN_AT, URGENT_AT, NO_OUTPUT_AT, MAIN_WARN_AT, MAIN_STEP, MAIN_URGENT_AT, capsFor, mainStopLine } from '../lib/agent-context.mjs'
import { runtimeName } from '../../tools/core/lib/foundation.mjs'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')

const msg = (id, context) => JSON.stringify({ type: 'assistant', message: { id, model: 'm', usage: { input_tokens: 10, cache_read_input_tokens: context - 1010, cache_creation_input_tokens: 1000, output_tokens: 5 } } })

// a session transcript, and one helper agent's transcript in its subagents folder
function session(t) {
  const base = mkdtempSync(join(tmpdir(), 'yt-agent-ctx-'))
  t.after(() => spawnSync('rm', ['-rf', base]))
  const proj = join(base, 'projects', 'p')
  const sub = join(proj, 's1', 'subagents')
  mkdirSync(sub, { recursive: true })
  writeFileSync(join(proj, 's1.jsonl'), msg('main', 300_000) + '\n')
  const file = join(sub, 'agent-abc123def456.jsonl')
  writeFileSync(file, '')
  const input = { session_id: 's1', transcript_path: join(proj, 's1.jsonl'), agent_id: 'abc123def456', agent_type: 'yt:motion-designer', cwd: '/x/y/my-video' }
  return { base, file, input, add: (line) => appendFileSync(file, line + '\n') }
}

test('the agent transcript is found next to the session; a main session reads its own transcript, not an agent one', (t) => {
  const s = session(t)
  assert.equal(agentTranscript(s.input), s.file)
  assert.equal(agentTranscript({ ...s.input, transcript_path: s.file }), s.file)
  assert.equal(agentTranscript({ ...s.input, agent_id: undefined }), null)
  // the main transcript is at 300k: the main nudge, never the agent cap
  const note = agentContextNote({ ...s.input, agent_id: undefined }, { home: s.base })
  assert.match(note, /main session is at 300k/)
  assert.doesNotMatch(note, /cap|compacted|and end/)
})

test('a main session: nothing under 150k, one nudge at 150k, one more per 50k, and the marks start again after a clear', () => {
  const dir = '/h/.r/handoffs/my-video'
  let st = {}
  const step = (context) => { const r = decideMain({ context }, st, dir); st = r.state; return r.text }
  assert.equal(step(MAIN_WARN_AT - 1), '')
  assert.match(step(MAIN_WARN_AT), /150k context/)
  assert.doesNotMatch(decideMain({ context: MAIN_WARN_AT }, {}, dir).text, /Do not stop the task/)
  assert.equal(step(MAIN_WARN_AT + 10_000), '')
  assert.equal(step(MAIN_WARN_AT + MAIN_STEP - 1), '')
  assert.match(step(MAIN_WARN_AT + MAIN_STEP), /200k context/)
  assert.match(step(260_000), /260k/)
  assert.equal(step(40_000), '')
  assert.match(step(155_000), /155k/)
  const text = decideMain({ context: 151_000 }, {}, dir).text
  assert.match(text, /natural break/)
  assert.ok(text.includes(`${dir}/<topic>.md`))
  assert.match(text, /\/clear/)
})

test('the main handoff folder is the runtime handoffs folder under the working folder name', () => {
  assert.equal(mainHandoffDir({ cwd: '/x/y/my-video' }, '/h'), join('/h', `.${runtimeName()}`, 'handoffs', 'my-video'))
})

test('the context is the last message: fresh input, cache read and cache write; compactions are counted', (t) => {
  const s = session(t)
  s.add(msg('a', 90_000)); s.add(msg('b', 120_000)); s.add(JSON.stringify({ type: 'system', subtype: 'compact_boundary' }))
  assert.deepEqual(readAgent(s.file), { context: 120_000, compactions: 1 })
})

test('under 150k nothing; at 150k one handoff note; at 180k one stop note; never twice', () => {
  const p = '/h.md'
  let r = decide({ context: WARN_AT - 1, compactions: 0 }, {}, p)
  assert.equal(r.text, '')
  r = decide({ context: WARN_AT, compactions: 0 }, r.state, p)
  assert.match(r.text, /150k of the 200k cap.*write your handoff to \/h\.md.*end/)
  assert.equal(decide({ context: WARN_AT + 10_000, compactions: 0 }, r.state, p).text, '')
  r = decide({ context: URGENT_AT, compactions: 0 }, r.state, p)
  assert.match(r.text, /^yt: context 180k, near the 200k cap\. Stop after this step/)
  assert.equal(decide({ context: CAP - 1, compactions: 0 }, r.state, p).text, '')
})

test('after a compaction the agent is told to re-read its handoff, once, and the marks start again', () => {
  const p = '/h.md'
  let r = decide({ context: 40_000, compactions: 1 }, { warned: 2, compactions: 0 }, p)
  assert.match(r.text, /compacted\. Read your handoff \/h\.md before anything else/)
  assert.deepEqual(r.state, { warned: 0, compactions: 1 })
  assert.equal(decide({ context: 41_000, compactions: 1 }, r.state, p).text, '')
  assert.match(decide({ context: WARN_AT, compactions: 1 }, r.state, p).text, /handoff/)
})

test('the handoff goes in the runtime handoffs folder, under the working folder name and the agent type', () => {
  assert.equal(handoffPath({ cwd: '/a/b/my-video', agent_type: 'yt:pose-tracer', agent_id: 'abc123def456' }, '/home'),
    join('/home', `.${runtimeName()}`, 'handoffs', 'my-video', 'agents', 'pose-tracer-abc123de.md'))
})

test('the guard prints the note as PostToolUse context in any folder, once, and the main nudge once for a main session', (t) => {
  const s = session(t)
  s.add(msg('a', 160_000))
  const run = (input) => spawnSync(process.execPath, [guard, 'post-tool'], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, HOME: s.base } })
  const out = run({ ...s.input, cwd: s.base })
  assert.equal(out.status, 0)
  const j = JSON.parse(out.stdout)
  assert.equal(j.hookSpecificOutput.hookEventName, 'PostToolUse')
  assert.match(j.hookSpecificOutput.additionalContext, /160k of the 200k cap/)
  assert.ok(existsSync(join(s.base, `.${runtimeName()}`, 'handoffs')))
  assert.equal(run({ ...s.input, cwd: s.base }).stdout, '')
  const main = run({ ...s.input, agent_id: undefined, cwd: s.base })
  assert.match(JSON.parse(main.stdout).hookSpecificOutput.additionalContext, /main session is at 300k/)
  assert.equal(run({ ...s.input, agent_id: undefined, cwd: s.base }).stdout, '')
  assert.equal(spawnSync(process.execPath, [guard, 'post-tool'], { input: 'not json', encoding: 'utf8' }).status, 0)
})

const tool = (name, input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name, input }] } })

test('a write is a Write or Edit under the working folder, or a Bash command that writes; reading is not', (t) => {
  const s = session(t)
  const wrote = (...lines) => { writeFileSync(s.file, lines.join('\n') + '\n'); return wroteSomething(s.file, '/x/y/my-video') }
  assert.equal(wrote(tool('Read', { file_path: '/x/y/my-video/cut.json' }), tool('Bash', { command: 'yt cut digest 2>/dev/null | head' }), tool('Bash', { command: 'cat a 2>&1' })), false)
  assert.equal(wrote(tool('Edit', { file_path: '/x/y/my-video/cut.json' })), true)
  assert.equal(wrote(tool('Write', { file_path: '/elsewhere/a.md' })), false)
  assert.equal(wrote(tool('Bash', { command: 'yt build' })), true)
  assert.equal(wrote(tool('Bash', { command: 'echo hi > notes.txt' })), true)
})

test('at 90k with no output yet: one line to write the first change or split the task; never when it has written; never again', () => {
  const p = '/h.md'
  assert.equal(decide({ context: NO_OUTPUT_AT - 1, compactions: 0, wrote: false }, {}, p).text, '')
  assert.equal(decide({ context: NO_OUTPUT_AT, compactions: 0, wrote: true }, {}, p).text, '')
  assert.equal(decide({ context: NO_OUTPUT_AT, compactions: 0 }, {}, p).text, '')
  let r = decide({ context: NO_OUTPUT_AT, compactions: 0, wrote: false }, {}, p)
  assert.match(r.text, /no output yet.*write the first change now or split the task/)
  assert.equal(decide({ context: NO_OUTPUT_AT + 5000, compactions: 0, wrote: false }, r.state, p).text, '')
  // the 150k note still comes after it
  assert.match(decide({ context: WARN_AT, compactions: 0, wrote: false }, r.state, p).text, /handoff/)
})

test('the handoff note asks for a changed-so-far line first', () => {
  assert.match(decide({ context: WARN_AT, compactions: 0 }, {}, '/h.md').text, /first line "changed so far: <files or none>"/)
})

test('the hook reads the transcript for writes only between 90k and 150k, and says it once', (t) => {
  const s = session(t)
  s.add(msg('a', 100_000)); s.add(tool('Read', { file_path: '/x/y/my-video/cut.json' }))
  assert.match(agentContextNote(s.input, { home: s.base }), /no output yet/)
  assert.equal(agentContextNote(s.input, { home: s.base }), '')
})

test('caps per agent type: the editor hands over at 200k and is compacted at 250k; every other type keeps 150k and 200k', () => {
  assert.deepEqual(capsFor('yt:editor'), { warn: 200_000, urgent: 230_000, cap: 250_000 })
  assert.equal(capsFor('editor').warn, 200_000)
  for (const t of ['yt:motion-designer', 'yt:script-writer', '', undefined]) {
    assert.deepEqual(capsFor(t), { warn: WARN_AT, urgent: URGENT_AT, cap: CAP })
  }
  const p = '/h.md'
  const caps = capsFor('yt:editor')
  assert.equal(decide({ context: 160_000, compactions: 0 }, {}, p, caps).text, '')
  let r = decide({ context: 200_000, compactions: 0 }, {}, p, caps)
  assert.match(r.text, /200k of the 250k cap.*write your handoff/)
  r = decide({ context: 230_000, compactions: 0 }, r.state, p, caps)
  assert.match(r.text, /near the 250k cap/)
  // the other types are unchanged
  assert.match(decide({ context: 160_000, compactions: 0 }, {}, p, capsFor('yt:script-writer')).text, /160k of the 200k cap/)
})

test('the hook uses the editor caps for an editor agent', (t) => {
  const s = session(t)
  s.add(tool('Edit', { file_path: '/x/y/my-video/cut.json' })); s.add(msg('a', 170_000))
  assert.equal(agentContextNote({ ...s.input, agent_type: 'yt:editor' }, { home: s.base }), '')
  s.add(msg('b', 205_000))
  assert.match(agentContextNote({ ...s.input, agent_type: 'yt:editor' }, { home: s.base }), /205k of the 250k cap/)
})

test('every agent file compacts at its cap: the editor at 250000, the rest at 200000', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'agents')
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const m = readFileSync(join(dir, f), 'utf8').match(/^autoCompactWindow: (\d+)/m)
    if (!m) continue
    assert.equal(Number(m[1]), f === 'editor.md' ? 250_000 : 200_000, f)
  }
})

test('a main session is only warned, at every mark: the size, a handoff and /clear at a natural break, never a stop', () => {
  const dir = '/h/.r/handoffs/my-video'
  for (const [context, warned] of [[151_000, 0], [MAIN_URGENT_AT, 2], [MAIN_URGENT_AT + MAIN_STEP, 3], [360_000, 4]]) {
    const t = decideMain({ context }, { warned }, dir).text
    assert.match(t, /main session is at \d+k context/)
    assert.ok(t.includes(`${dir}/<topic>.md`))
    assert.match(t, /\/clear/)
    assert.match(t, /natural break/)
    assert.doesNotMatch(t, /no new agent|no new task|hand off now|Do not stop the task/i)
  }
})

test('the stop line: one line for the owner at 250k and over, nothing under it, and nothing for an agent', (t) => {
  const s = session(t)
  const file = s.input.transcript_path
  assert.equal(mainStopLine({ ...s.input, agent_id: undefined, cwd: '/x/y/my-video' }, { home: s.base }).includes('main session is at 300k'), true)
  writeFileSync(file, msg('a', 200_000) + '\n')
  assert.equal(mainStopLine({ ...s.input, agent_id: undefined }, { home: s.base }), '')
  assert.equal(mainStopLine(s.input, { home: s.base }), '')
  const out = spawnSync(process.execPath, [guard, 'stop'], { input: JSON.stringify({ ...s.input, agent_id: undefined, cwd: s.base }), encoding: 'utf8', env: { ...process.env, HOME: s.base } })
  assert.equal(out.stdout, '')
  writeFileSync(file, msg('a', 300_000) + '\n')
  const out2 = spawnSync(process.execPath, [guard, 'stop'], { input: JSON.stringify({ ...s.input, agent_id: undefined, cwd: s.base }), encoding: 'utf8', env: { ...process.env, HOME: s.base } })
  assert.match(JSON.parse(out2.stdout).systemMessage, /300k.*\/clear/)
  assert.doesNotMatch(JSON.parse(out2.stdout).systemMessage, /no new agent|no new task|hand off now/i)
})
