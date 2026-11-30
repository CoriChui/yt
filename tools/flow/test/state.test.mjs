import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import test from 'node:test'

import { boundaryAt, baselineFile, endRun, ensureBaseline, readState, sessionOf, startRun, stateFile, writeState } from '../lib/state.mjs'
import { nextStep } from '../lib/stages.mjs'
import { flowText, promptLine, PROMPT_MAX, SESSION_MAX, snapshot, STOP_MAX, stopReason } from '../lib/text.mjs'
import { fixture, folder } from './lib/folder.mjs'

const base = (f) => {
  const rawCut = existsSync(`${f.root}/cut.json`) ? f.read('cut.json') : null
  return ensureBaseline({ root: f.root, config: f.config, stages: f.stages(), rawCut })
}

test('gta6: the baseline skips what it is past, lists the lines with no source and pauses', (t) => {
  const f = fixture(t, 'gta6')
  const b = base(f)
  assert.ok(b.skipped.includes('moments') && b.skipped.includes('draft') && b.skipped.includes('brief'))
  assert.ok(!b.skipped.includes('voice'))
  assert.equal(b.lines.length, 2)
  assert.equal(readState(f.root).paused.why, 'baseline')
  assert.equal(nextStep(f.stages({ baseline: b })).by, 'owner')
})

test('mdc: a storyboard whose approval is stale is never taken as it is', (t) => {
  const f = fixture(t, 'mdc')
  const b = base(f)
  assert.ok(b.skipped.includes('moments') && b.skipped.includes('draft'))
  assert.ok(!('storyboard' in b.accepted))
  assert.equal(nextStep(f.stages({ baseline: b })).id, 'storyboard')
})

test('ep2: the stale candidates are taken as they are, the brief and the data check are not skipped', (t) => {
  const f = fixture(t, 'ep2')
  const b = base(f)
  assert.deepEqual(b.skipped, [])
  assert.deepEqual(Object.keys(b.accepted), ['candidates'])
  assert.equal(nextStep(f.stages({ baseline: b })).id, 'brief')
})

test('the baseline is written once', (t) => {
  const f = fixture(t, 'gta6')
  base(f)
  const text = readFileSync(baselineFile(f.root), 'utf8')
  writeState(f.root, (s) => { s.paused = null })
  base(f)
  assert.equal(readFileSync(baselineFile(f.root), 'utf8'), text)
  assert.equal(readState(f.root).paused, null)
})

test('a new folder has nothing to show, so it is not paused', (t) => {
  const f = folder(t)
  base(f)
  assert.equal(readState(f.root).paused, null)
})

test('a broken state file is named, odd shapes read as empty', (t) => {
  const f = folder(t, { files: { 'flow/state.json': '{"runs": 3, "sessions": []}' } })
  assert.deepEqual([readState(f.root).runs, readState(f.root).sessions], [[], {}])
  writeFileSync(stateFile(f.root), '{')
  assert.throws(() => readState(f.root), /state\.json/)
})

test('a state that did not change is not written', (t) => {
  const f = folder(t)
  writeState(f.root, () => {})
  assert.equal(existsSync(stateFile(f.root)), false)
})

test('only the newest sessions are kept', (t) => {
  const f = folder(t)
  writeState(f.root, (s) => { for (let i = 0; i < 30; i++) sessionOf(s, `s${i}`, i) })
  const ids = Object.keys(readState(f.root).sessions)
  assert.equal(ids.length, 20)
  assert.ok(ids.includes('s29') && !ids.includes('s0'))
})

const stage = (more = {}) => ({ id: 'brief', title: 'story brief', state: 'missing', why: 'not filled', by: 'agent', how: 'write it', hash: 'h1', evidence: false, doneAt: null, ...more })

test('an end on a stage that is still missing is a failed run; two of them on the same inputs make it the owner\'s', (t) => {
  const f = folder(t)
  const s = readState(f.root)
  for (let i = 0; i < 2; i++) {
    assert.equal(startRun(s, f.stage('brief')).error, undefined)
    assert.equal(endRun(s, f.stage('brief')).run.ok, false)
  }
  const now = f.stage('brief', { state: s })
  assert.equal(now.state, 'failed')
  assert.match(startRun(s, now).error, /waits for the owner/)
  assert.equal(s.runs.length, 2)
})

test('an end with no start is refused; a start on an open run closes it without calling it a failure', () => {
  const s = { runs: [] }
  assert.match(endRun(s, stage()).error, /yt flow start brief/)
  startRun(s, stage(), { now: 1000 })
  assert.equal(startRun(s, stage(), { now: 2000 }).closed.length, 1)
  assert.equal(s.runs[0].ok, null)
  assert.equal(s.runs.filter((r) => !r.end).length, 1)
})

test('a run whose stage is the owner\'s now ended well, unless the file it left cannot be read', () => {
  const s = { runs: [] }
  startRun(s, stage())
  assert.equal(endRun(s, stage({ state: 'owner', by: 'owner' })).run.ok, true)
  startRun(s, stage())
  assert.equal(endRun(s, stage({ state: 'owner', by: 'owner', broken: true })).run.ok, false)
  startRun(s, stage())
  assert.equal(endRun(s, stage({ state: 'done' }), { failed: 'the page was down' }).run.why, 'the page was down')
})

const two = (board, next = 'voice') => [stage({ id: 'storyboard', title: 'storyboard', ...board }), stage({ id: next, title: next })]

test('a phase boundary stands in the session that crossed it and is gone in the next one', () => {
  const stages = two({ state: 'done', doneAt: 1000 })
  const at = (session, more = {}) => boundaryAt({ stages, state: { sessions: { a: { startedAt: 500 }, b: { startedAt: 1500 } }, ownerAt: null }, session, ...more })?.id ?? null
  assert.equal(at('a'), 'storyboard')
  assert.equal(at('b'), null)
  assert.equal(at('unknown'), 'storyboard')
  assert.equal(at('a', { handoff: 2000 }), 'storyboard', 'a handoff alone does not send the session on')
  assert.equal(boundaryAt({ stages, state: { sessions: {}, ownerAt: 3000 }, session: 'a', handoff: 2000 }), null)
  assert.equal(boundaryAt({ stages: two({ state: 'owner' }), state: {}, session: 'a' }), null)
  assert.equal(boundaryAt({ stages: [...two({ state: 'done', doneAt: 1000 })].reverse(), state: {}, session: 'a' }), null, 'work before the boundary is not past it')
})

test('every text keeps its limit, however long the reasons are', () => {
  const long = 'x'.repeat(900)
  const stages = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o'].map((id) => stage({ id, title: id, why: long, how: long }))
  const before = Object.fromEntries(stages.map((s) => [s.id, 'done']))
  assert.ok(flowText(stages, { paused: { words: long } }).length <= SESSION_MAX)
  assert.ok(promptLine(before, stages).length <= PROMPT_MAX)
  assert.ok(stopReason(stages[0]).length <= STOP_MAX)
  assert.match(stopReason(stage()), /yt flow start brief/)
})

test('a prompt line only when a stage changed', () => {
  const stages = [stage()]
  assert.equal(promptLine(null, stages), null)
  assert.equal(promptLine(snapshot(stages), stages), null)
  assert.match(promptLine({ brief: 'done' }, stages), /story brief missing/)
})
