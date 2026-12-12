// A recorded option waiver must also clear the step's rules check and flow blockers.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { folder } from '../../flow/test/lib/folder.mjs'
import { rulesWarnings, stageBlockers } from '../../flow/lib/rules-check.mjs'
import { loadBank, RULES_DIR } from '../lib/bank.mjs'
import { checklist } from '../lib/checklist.mjs'
import { judgmentStatus, scoreText, stampJudgment } from '../lib/judgment.mjs'
import { stepCheck } from '../lib/step-check.mjs'
import { effectiveVerdicts } from '../lib/verdicts.mjs'
import { removeWaiver } from '../lib/waivers.mjs'

const RULES = fileURLToPath(new URL('../rules.mjs', import.meta.url))
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/waiver-flow.json', import.meta.url), 'utf8'))

function setup(t) {
  const f = folder(t, structuredClone(FIXTURE))
  f.put('video.json', { ...FIXTURE.config, paths: { output: f.output } })
  const ids = checklist(loadBank(), 'hook', { format: 'build', cap: Infinity }).lines.map((l) => l.split(' ')[0])
  assert.ok(ids.includes('HK41'))
  f.put('rules/hook.json', ids.map((id) => ({ id, verdict: id === 'HK41' ? 'fail' : 'pass', why: id === 'HK41' ? 'A signpost follows the hook.' : 'ok' })))
  assert.deepEqual(stampJudgment({ root: f.root, config: f.config, step: 'hook' }).problems, [])
  f.run = (...args) => spawnSync(process.execPath, [RULES, ...args], { cwd: f.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: f.root } })
  f.check = () => stepCheck({ root: f.root, config: f.config, step: 'hook' }).problems
  return f
}

test('a recorded HK41 waiver appears in summary and check, with the owner quote', (t) => {
  const f = setup(t)
  const before = readFileSync(join(f.root, 'rules/hook.json'), 'utf8')
  for (const command of ['summary', 'check']) {
    const r = f.run(command, 'hook')
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /YouTuber rules 0 failed/)
    assert.match(r.stdout, /YouTuber rules waived by the owner:\n- HK41:.*"keep as is the hook"/)
  }
  assert.equal(readFileSync(join(f.root, 'rules/hook.json'), 'utf8'), before, 'reports leave the recorded verdict untouched')
})

test('the same waiver clears judgment, flow blockers, warnings and the reopened hook', (t) => {
  const f = setup(t)
  const status = judgmentStatus({ root: f.root, config: f.config, step: 'hook' })
  assert.equal(status.state, 'fresh')
  assert.equal(status.waived.get('dogs-86').get('HK41').quote, 'keep as is the hook')
  assert.equal(scoreText(status, 'dogs-86'), '[7.5/10, picked, waived: HK41]')
  const r = f.run('judgment', 'hook')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(f.check(), [])
  assert.deepEqual(stageBlockers({ root: f.root, config: f.config, stageId: 'hook' }), [])
  assert.deepEqual(rulesWarnings({ root: f.root, stages: [{ id: 'hook', state: 'done' }] }), [])
  assert.equal(f.stage('hook', { rulesDir: RULES_DIR }).state, 'done')
})

test('a hook derived from the waived option inherits it without a new judgment stamp', (t) => {
  const f = setup(t)
  const candidates = f.read('hook/candidates.json')
  candidates.candidates[1].derivedFrom = 'dogs-86'
  f.put('hook/candidates.json', candidates)
  f.put('hook/pick.json', { ...FIXTURE.files['hook/pick.json'], id: 'dogs-question' })
  assert.equal(judgmentStatus({ root: f.root, config: f.config, step: 'hook' }).state, 'fresh')
  assert.deepEqual(f.check(), [])
  assert.match(f.run('summary', 'hook').stdout, /HK41:.*"keep as is the hook"/)
})

test('a waiver cannot clear another option, another rule, another step, a stale judgment or a withdrawn waiver', (t) => {
  const f = setup(t)
  f.put('hook/pick.json', { ...FIXTURE.files['hook/pick.json'], id: 'dogs-question' })
  assert.match(f.check().join('\n'), /YouTuber rules failed for hook \(HK41\)/)
  f.put('hook/pick.json', FIXTURE.files['hook/pick.json'])
  for (const change of [{ rule: 'HK1' }, { step: 'packaging' }]) {
    f.put('rules/waivers.json', { waivers: [{ ...FIXTURE.files['rules/waivers.json'].waivers[0], ...change }] })
    assert.match(f.check().join('\n'), /YouTuber rules failed for hook \(HK41\)/)
  }
  f.put('rules/waivers.json', FIXTURE.files['rules/waivers.json'])
  const candidates = f.read('hook/candidates.json')
  candidates.candidates[0].sentence = 'A changed hook.'
  f.put('hook/candidates.json', candidates)
  assert.match(f.check().join('\n'), /options changed after judging/)
  f.put('hook/candidates.json', FIXTURE.files['hook/candidates.json'])
  assert.equal(removeWaiver(f.root, { step: 'hook', option: 'dogs-86', rule: 'HK41' }), true)
  assert.match(f.check().join('\n'), /YouTuber rules failed for hook \(HK41\)/)
})

test('before a pick, every kept option failing HK41 needs its own waiver', (t) => {
  const f = setup(t)
  f.rm('hook/pick.json')
  assert.match(f.check().join('\n'), /YouTuber rules failed for hook \(HK41\)/)
  const waiver = FIXTURE.files['rules/waivers.json'].waivers[0]
  f.put('rules/waivers.json', { waivers: [waiver, { ...waiver, option: 'dogs-question' }] })
  assert.deepEqual(f.check(), [])
})

test('waiving HK41 keeps another strict fail blocked and leaves weaker notes alone', (t) => {
  const f = setup(t)
  f.put('rules/hook.json', f.read('rules/hook.json').map((e) => ['HK1', 'HK19'].includes(e.id) ? { ...e, verdict: 'fail' } : e))
  assert.match(f.check().join('\n'), /YouTuber rules failed for hook \(HK1\)/)
  const r = f.run('summary', 'hook')
  assert.match(r.stdout, /YouTuber rules 1 failed/)
  assert.match(r.stdout, /YouTuber notes 1 failed/)
  assert.match(r.stdout, /YouTuber rules waived by the owner:\n- HK41:/)
})

test('packaging waivers follow the picked title and thumbnail separately, including descendants', (t) => {
  const f = setup(t)
  const candidates = {
    titles: [{ text: 'One' }],
    thumbnails: [{ idea: 'First' }, { idea: 'Second' }],
    pick: { title: 1, thumbnail: 2 },
  }
  f.put('packaging/candidates.json', candidates)
  const waiver = { step: 'packaging', quote: 'keep these', at: '2026-12-12' }
  f.put('rules/waivers.json', { waivers: [
    { ...waiver, option: 'title-1', rule: 'TI2' },
    { ...waiver, option: 'thumbnail-1', rule: 'TH29' },
  ] })
  const entries = ['TI2', 'TH29'].map((id) => ({ id, verdict: 'fail', why: 'x' }))
  const effective = (step = 'packaging') => effectiveVerdicts(loadBank(), entries, { root: f.root, config: f.config, step })
  assert.deepEqual(effective().map((e) => e.verdict), ['waived', 'fail'])
  candidates.thumbnails[1].derivedFrom = 'thumbnail-1'
  f.put('packaging/candidates.json', candidates)
  assert.deepEqual(effective().map((e) => e.verdict), ['waived', 'waived'])
  assert.deepEqual(effective('packaging:thumbnail').map((e) => e.verdict), ['waived', 'waived'])
})
