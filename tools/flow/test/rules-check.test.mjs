// The rules check warning: done stages only, mapped stages only, never a failure.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { reopenUnruled, rulesWarnings, stageBlockers, stageSteps } from '../lib/rules-check.mjs'
import { rulesFile } from '../../rules/lib/step-check.mjs'

const FIX = fileURLToPath(new URL('../../rules/test/fixtures/', import.meta.url))

function setup(t, flowStages = { hook: 'hook' }) {
  const base = mkdtempSync(join(tmpdir(), 'yt rules-check '))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const rulesDir = join(base, 'rules-bank')
  cpSync(FIX, rulesDir, { recursive: true })
  writeFileSync(join(rulesDir, 'steps.json'), JSON.stringify({ cap: 6000, steps: { hook: ['hooks', 'thumbnails'] }, flowStages }))
  const root = join(base, 'video')
  mkdirSync(join(root, 'rules'), { recursive: true })
  const ids = checklist(loadBank(rulesDir), 'hook').lines.map((l) => l.split(' ')[0])
  const put = (list) => writeFileSync(join(root, 'rules', 'hook.json'), JSON.stringify(list.map((id) => ({ id, verdict: 'pass', why: 'x' }))))
  const run = (stages) => rulesWarnings({ root, stages, rulesDir })
  return { base, rulesDir, root, ids, put, run }
}
const done = (id) => ({ id, state: 'done' })

test('a done mapped stage with no file warns', (t) => {
  const f = setup(t)
  assert.deepEqual(f.run([done('hook')]), ['rules check missing for hook: run yt rules checklist hook'])
})

test('a file with the current ids does not warn', (t) => {
  const f = setup(t)
  f.put(f.ids)
  assert.deepEqual(f.run([done('hook')]), [])
})

test('a file with an old id set warns as stale with the count', (t) => {
  const f = setup(t)
  f.put([...f.ids.slice(1), 'GONE1'])
  assert.deepEqual(f.run([done('hook')]), ['rules check is stale for hook (2 ids changed): run yt rules checklist hook'])
})

test('a stage that is not done, or not mapped, never warns', (t) => {
  const f = setup(t)
  assert.deepEqual(f.run([{ id: 'hook', state: 'ready' }, done('cut')]), [])
})

test('a broken bank does not fail the flow', (t) => {
  const f = setup(t)
  assert.deepEqual(rulesWarnings({ root: f.root, stages: [done('hook')], rulesDir: join(f.base, 'nope') }), [])
  writeFileSync(join(f.rulesDir, 'steps.json'), '{ not json')
  assert.deepEqual(f.run([done('hook')]), [])
})

const STUDY = {
  id: 'HK90', concept: 'hooks', origin: 'study', stat: 'commentary 2.8x, p 0.04', rule: 'Rule HK90.', short: 'Short HK90.', detail: 'Detail.', sources: [],
  evidence: 'C', formats: { build: { fit: 'yes' }, commentary: { fit: 'yes' }, character: { fit: 'yes' } }, status: 'active', related: [],
  checkable: 'judge', stage: 'Hook', verdict: 'ADOPT', why: { text: 'Why HK90 holds.', basis: 'ourData' },
  ourData: { verdict: 'untested', note: 'n', source: 's.md', date: '2026-12-09' },
}

test('a failed YouTuber rule warns with its id; a failed our-data rule does not', (t) => {
  const f = setup(t)
  const file = join(f.rulesDir, 'bank', 'hooks.json')
  writeFileSync(file, JSON.stringify([...JSON.parse(readFileSync(file, 'utf8')), STUDY]))
  const ids = checklist(loadBank(f.rulesDir), 'hook').lines.map((l) => l.split(' ')[0])
  assert.ok(ids.includes('HK90'))
  const creatorId = ids.find((id) => id !== 'HK90')
  const write = (failing) => writeFileSync(join(f.root, 'rules', 'hook.json'), JSON.stringify(ids.map((id) => ({ id, verdict: failing.includes(id) ? 'fail' : 'pass', why: 'x' }))))
  write(['HK90'])
  assert.deepEqual(f.run([done('hook')]), [])
  write([creatorId, 'HK90'])
  assert.deepEqual(f.run([done('hook')]), [`1 YouTuber rules failed for hook (${creatorId}): fix them or get the owner's waiver, yt rules summary hook`])
})

test('a stage stands on its mapped steps and on the steps whose options it shows', (t) => {
  const f = setup(t, { hook: 'hook', sound: ['music', 'sfx'] })
  assert.deepEqual(stageSteps('hook', f.rulesDir), ['hook'])
  assert.deepEqual(stageSteps('sound', f.rulesDir), ['music', 'sfx'])
  assert.deepEqual(stageSteps('thumbnail', f.rulesDir), ['packaging:thumbnail'])
  assert.deepEqual(stageSteps('title', f.rulesDir), ['packaging:title'])
  assert.deepEqual(stageSteps('lines', f.rulesDir), ['script'])
  assert.deepEqual(stageSteps('record', f.rulesDir), [])
  assert.deepEqual(stageSteps('hook', join(f.base, 'no bank')), ['hook'])
  // a list in flowStages warns per step
  assert.deepEqual(f.run([done('hook')]), ['rules check missing for hook: run yt rules checklist hook'])
})

test('the blockers: the rules check and the judge\'s scores, both', (t) => {
  const f = setup(t)
  const block = () => stageBlockers({ root: f.root, config: {}, stageId: 'hook', rulesDir: f.rulesDir })
  assert.deepEqual(block(), [`rules check missing for hook: run yt rules checklist hook and write rules/hook.json`])
  f.put(f.ids)
  assert.deepEqual(block(), [])
  mkdirSync(join(f.root, 'hook'), { recursive: true })
  writeFileSync(join(f.root, 'hook', 'candidates.json'), JSON.stringify({ candidates: [{ id: 'a', sentence: 's', facts: [] }] }))
  assert.deepEqual(block(), ['the hook options are not judged: the yt:judge agent for the hook step, then yt rules judgment hook --stamp'])
})

test('a done stage with no rules check is reopened for the agent; a current one stays done', (t) => {
  const f = setup(t)
  const reopen = (stage, more = {}) => reopenUnruled(stage, { root: f.root, config: {}, rulesDir: f.rulesDir, ...more })
  const r = reopen(done('hook'))
  assert.deepEqual([r.state, r.by, r.why, r.reopened], ['stale', 'agent', 'rules check missing for hook', 'hook'])
  assert.match(r.how, /the yt:judge agent for the hook step writes rules\/hook\.json/)
  // a stage that is not done, not mapped, or settled before the flow, is left as it is
  assert.equal(reopen({ id: 'hook', state: 'owner' }).state, 'owner')
  assert.equal(reopen(done('record')).state, 'done')
  assert.equal(reopen({ ...done('hook'), hash: 'h' }, { baseline: { settled: { hook: 'h' } } }).state, 'done')
  f.put(f.ids)
  assert.equal(reopen(done('hook')).state, 'done')
})

test('a bank change reopens a done stage; a YouTuber fail reopens it for the owner', (t) => {
  const f = setup(t)
  const reopen = () => reopenUnruled(done('hook'), { root: f.root, config: {}, rulesDir: f.rulesDir })
  f.put([...f.ids.slice(1), 'GONE1'])
  assert.deepEqual([reopen().state, reopen().why], ['stale', 'rules check is stale for hook (2 ids changed)'])
  writeFileSync(join(f.root, 'rules', 'hook.json'), JSON.stringify(f.ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'fail', why: 'x' }))))
  assert.deepEqual([reopen().state, reopen().by], ['stale', 'owner'])
  assert.match(reopen().how, /waiver in their words/)
})

test('options never judged reopen a done stage for the judge', (t) => {
  const f = setup(t)
  f.put(f.ids)
  mkdirSync(join(f.root, 'hook'), { recursive: true })
  writeFileSync(join(f.root, 'hook', 'candidates.json'), JSON.stringify({ candidates: [{ id: 'a', sentence: 's', facts: [] }] }))
  const r = reopenUnruled(done('hook'), { root: f.root, config: {}, rulesDir: f.rulesDir })
  assert.deepEqual([r.state, r.why], ['stale', 'the hook options are not judged'])
  assert.match(r.how, /yt rules judgment hook --stamp/)
})

test('the idea step reads its rules check from the idea folder video.json names, unless the video folder has one', (t) => {
  const f = setup(t, { start: 'idea' })
  writeFileSync(join(f.rulesDir, 'steps.json'), JSON.stringify({ cap: 6000, steps: { idea: ['hooks', 'thumbnails'] }, flowStages: { start: 'idea' } }))
  const ids = checklist(loadBank(f.rulesDir), 'idea').lines.map((l) => l.split(' ')[0])
  const ideaDir = join(f.base, 'ideas', 'one')
  mkdirSync(join(ideaDir, 'rules'), { recursive: true })
  const config = { idea: { report: join(ideaDir, 'report.html') } }
  const reopen = () => reopenUnruled(done('start'), { root: f.root, config, rulesDir: f.rulesDir })
  assert.equal(reopen().why, 'rules check missing for idea')
  writeFileSync(join(ideaDir, 'rules', 'idea.json'), JSON.stringify(ids.map((id) => ({ id, verdict: 'pass', why: 'x' }))))
  assert.equal(reopen().state, 'done')
  assert.equal(rulesFile({ root: f.root, config, step: 'idea' }), join(ideaDir, 'rules', 'idea.json'))
  // the video folder's own file wins once the judge writes one there
  writeFileSync(join(f.root, 'rules', 'idea.json'), JSON.stringify([{ id: 'GONE1', verdict: 'pass', why: 'x' }]))
  assert.equal(reopen().state, 'stale')
  assert.equal(rulesFile({ root: f.root, config, step: 'hook' }), join(f.root, 'rules', 'hook.json'))
})
