import assert from 'node:assert/strict'
import { test } from 'node:test'

import { asksSomething, readTurn, TAIL } from '../lib/turn.mjs'
import { folder } from './lib/folder.mjs'
import { call, compacted, meta, said, started } from './lib/transcript.mjs'

function reader(t) {
  const f = folder(t)
  return Object.assign((...rows) => readTurn(f.put('log.jsonl', rows.join('\n') + '\n'), f.root), { f, root: f.root })
}

test('who started the turn, and what is no start', (t) => {
  const read = reader(t)
  for (const [kind, by] of [['owner', 'owner'], ['task', 'task'], ['helper', 'task'], ['peer', 'peer'], ['scheduled', 'unknown']]) assert.equal(read(started('peer'), started(kind), said('ok')).startedBy, by, kind)
  assert.equal(read(started('owner'), meta('[Image: source: /x.png]'), meta('Stop hook feedback:\nyt flow')).startedBy, 'owner')
  assert.equal(read(started('task'), meta('Another session sent a message:\n<teammate-message teammate_id="x">done</teammate-message>')).startedBy, 'task')
  assert.equal(read(started('owner'), compacted('peer')).startedBy, 'peer')
  assert.equal(read(started('owner'), compacted(null)).startedBy, 'unknown')
  assert.equal(read(started('owner'), '{"type":"user","turn', '').startedBy, 'owner', 'a half-written line')
  assert.equal(read(said('ok')).startedBy, 'unknown')
})

test('a missing transcript, an empty one, and a start outside the part that is read', (t) => {
  const read = reader(t)
  assert.equal(readTurn('/nowhere/x.jsonl', read.root).startedBy, 'unknown')
  assert.equal(read('').startedBy, 'unknown')
  const big = said('x'.repeat(1 << 20))
  assert.equal(read(started('owner'), big, big).startedBy, 'owner')
  assert.equal(read(started('owner'), ...Array(1 + TAIL / (1 << 20)).fill(big)).startedBy, 'unknown')
})

test('work in the folder: an edit there, or a yt command there', (t) => {
  const read = reader(t)
  const { root } = read
  const at = (...a) => read(started('owner'), ...a).touched
  assert.equal(at(call('Edit', { file_path: `${root}/cut.json` })), true)
  assert.equal(at(call('Write', { file_path: 'cut.json' }, { cwd: root })), true)
  assert.equal(at(call('Edit', { file_path: `${root}-2/cut.json` })), false)
  assert.equal(at(call('Read', { file_path: `${root}/cut.json` })), false)
  for (const cmd of ['yt build', 'cd x && yt build', '/a/b/bin/yt flow end draft', 'YT_PROJECT=1 yt qa', 'taskpolicy -c utility yt build']) assert.equal(at(call('Bash', { command: cmd }, { cwd: root })), true, cmd)
  for (const cmd of ['ls', 'echo yt', 'cat yt-notes.md', 'grep yt x']) assert.equal(at(call('Bash', { command: cmd }, { cwd: root })), false, cmd)
  assert.equal(at(call('Bash', { command: 'yt build' })), false)
  assert.equal(at(call('Bash', { command: `(cd "${root}" && yt build)` })), true)
  assert.equal(read(started('owner'), call('Edit', { file_path: `${root}/cut.json` }), started('owner'), said('ok')).touched, false, 'the turn before')
})

test('what is open: a question, a plan, a refused call', (t) => {
  const read = reader(t)
  const is = (...a) => read(started('owner'), ...a)
  assert.equal(is(call('AskUserQuestion', {}, { answer: null })).asked, true)
  assert.equal(is(call('AskUserQuestion', {}, { error: true, answer: 'declined' })).asked, true)
  assert.equal(is(call('AskUserQuestion', {})).asked, false)
  assert.equal(is(call('ExitPlanMode', {}, { answer: null })).plan, true)
  assert.equal(is(call('ExitPlanMode', {})).plan, false)
  const no = (source) => ({ error: true, answer: 'no', decision: { decision: 'reject', source } })
  assert.equal(is(call('Bash', { command: 'x' }, no('user')), call('Bash', { command: 'ls' })).denied, true)
  assert.equal(is(call('Bash', { command: 'x' }, no('hook')), call('Bash', { command: 'ls' })).denied, false, 'a hook\'s refusal that was worked around')
  assert.equal(is(call('Bash', { command: 'x' }, no('hook'))).denied, true)
  assert.equal(is(call('Bash', { command: 'x' }, { error: true, answer: 'exit 1' })).denied, false)
  assert.equal(is(call('Bash', { command: 'x' }, { error: true, decision: null, answer: 'Permission to use Bash with command x has been denied.' })).denied, true)
})

test('a closing message that asks', () => {
  for (const m of ['Done. Go on?', 'Built.\n\nShould I swap it? I can also leave it. Say which.', 'Which one?\n\n1. A\n2. B']) assert.equal(asksSomething(m), true, m)
  for (const m of ['Done.', 'The hook is "Can it build a city?" now.', 'See https://x.y/z?a=1', '`a ? b : c` is fixed', '```\nwhy?\n```\nFixed.', 'Pick 2 is in the cut.', 'The draft is written. Next: the storyboard.', '']) assert.equal(asksSomething(m), false, m)
  for (const m of ['I need your pick.', 'Waiting for you.', 'It waits on your yes.', 'Pick one of these.', 'Tell me which.', 'Your call.', 'Reply with a number.', 'Say go and I start.', 'That’s up to you.', null, undefined]) assert.equal(asksSomething(m), true, String(m))
})

test('work: a note in the scratchpad and a command that only reads are none', (t) => {
  const read = reader(t)
  const sh = (command) => call('Bash', { command }, { cwd: read.root })
  const touched = (...rows) => read(started('owner'), ...rows).touched
  assert.equal(touched(call('Edit', { file_path: `${read.root}/scratchpad.md` })), false)
  assert.equal(touched(call('Edit', { file_path: `${read.root}/brief.md` })), true)
  for (const c of ['yt measure', 'yt flow', 'yt flow --json', 'yt tokens', 'yt rec status', 'yt help', 'yt sfx --help']) assert.equal(touched(sh(c)), false, c)
  for (const c of ['yt build', 'yt flow start brief', 'yt rec status && yt build', 'taskpolicy -c utility yt cut lint']) assert.equal(touched(sh(c)), true, c)
})
