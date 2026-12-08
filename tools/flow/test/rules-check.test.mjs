// The rules check warning: done stages only, mapped stages only, never a failure.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { rulesWarnings } from '../lib/rules-check.mjs'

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
