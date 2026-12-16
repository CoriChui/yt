import test from 'node:test'
import assert from 'node:assert/strict'
import { marksOf, markProblems, ringOnUnit } from '../lib/marks.mjs'

const shot = {
  name: 's1',
  props: {
    seconds: 3,
    marks: [{ kind: 'bracket', box: [1, 2, 3, 4], why: 'two tanks, unclear whose' }, { kind: 'tag', label: 'CLAUDE' }],
    events: [{ k: 'ring', t: 0, track: [[0, 10, 10, 5, 5], [1, 200, 10, 5, 5]], why: 'x' }, { k: 'dim', t: 0 }],
  },
}

test('marks are found in marks and events, other events are not marks', () => {
  assert.equal(marksOf(shot.props).length, 3)
})

test('warns on a mark without why and on a ring on a unit', () => {
  const rules = markProblems(shot).map((f) => f.rule).sort()
  assert.deepEqual(rules, ['mark-without-why', 'ring-on-unit'])
})

test('a still ring on a building is fine', () => {
  const m = { kind: 'ring', mark: { k: 'ring', why: 'x', on: 'building', track: [[0, 0, 0, 1, 1], [1, 300, 0, 1, 1]] } }
  assert.equal(ringOnUnit(m), false)
})
