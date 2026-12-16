import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lintBrief } from '../../core/lib/brief-lint.mjs'
import { main } from '../brief.mjs'

test('items under a tasks heading count as jobs, other lists do not', () => {
  const r = lintBrief('# Context\n- the cut is at 3:10\n- read the handoff\n\n## Tasks\n- fix the 52 joins\n')
  assert.equal(r.count, 1)
  assert.equal(r.warn, false)
})

test('three numbered items with no tasks heading warn', () => {
  const r = lintBrief('Do this:\n1. build shot 14\n2. fix the joins\n3. retime the voice\n')
  assert.equal(r.count, 3)
  assert.equal(r.warn, true)
  assert.deepEqual(r.jobs, ['build shot 14', 'fix the joins', 'retime the voice'])
})

test('a plain paragraph is one brief with no counted jobs', () => {
  assert.equal(lintBrief('Fix the 52 joins and report the frames.').warn, false)
})

test('yt brief lint prints the jobs when there are too many, and refuses a bad call', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brief-')), 'b.md')
  fs.writeFileSync(f, '## Jobs\n- a\n- b\n- c\n')
  const lines = []
  assert.equal(main(['lint', f], { out: (l) => lines.push(l) }), true)
  assert.match(lines[0], /has 3 jobs, the limit is 2/)
  assert.equal(lines.length, 4)
  assert.throws(() => main(['check', f]), /usage/)
})
