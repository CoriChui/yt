import assert from 'node:assert/strict'
import { test } from 'node:test'

import { scoreBacktest, totalBacktest } from '../lib/backtest.mjs'

const beats = (n, off = []) => Array.from({ length: n }, (_, i) => ({ n: i + 1, label: `b${i + 1}`, eligible: !off.includes(i + 1) }))
const read = (scores, leaves = []) => ({ beats: scores.map((score, i) => ({ n: i + 1, label: `b${i + 1}`, score })), leaves: leaves.map((beat) => ({ beat })) })
const dip = (...own) => ({ at: '0:10.0', beat: own[0], beats: own, points: 6 })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`)

test('a dip is caught when one of its beats is among the N weakest, beside the chance of a random pick', () => {
  const a = { video: 'v', viewers: 500, beats: beats(4), dips: [dip(2), dip(4)] }
  const r = scoreBacktest(a, read([7, 2, 8, 9]), { n: 1 })
  assert.equal(r.weakest.hits, 1)
  near(r.weakest.chance, 0.5)
})

test('beats tied at the cutoff share the places left, whatever their order', () => {
  const a = { video: 'v', viewers: 500, beats: beats(4), dips: [dip(4)] }
  near(scoreBacktest(a, read([5, 5, 5, 5]), { n: 1 }).weakest.hits, 0.25)
  near(scoreBacktest({ ...a, dips: [dip(1)] }, read([5, 5, 5, 5]), { n: 1 }).weakest.hits, 0.25)
  near(scoreBacktest({ ...a, dips: [dip(3, 4)] }, read([1, 5, 5, 5]), { n: 2 }).weakest.hits, 2 / 3)
})

test('a read that gives every beat one score scores exactly chance', () => {
  const a = { video: 'v', viewers: 500, beats: beats(30), dips: [dip(3, 4), dip(9)] }
  const r = scoreBacktest(a, read(Array(30).fill(6)))
  near(r.weakest.hits, r.weakest.chance)
  near(r.rank, 0.5)
})

test('beats the dip rule skips take no place and give no hit', () => {
  const a = { video: 'v', viewers: 500, beats: beats(4, [1]), dips: [dip(2)] }
  const r = scoreBacktest(a, read([0, 3, 8, 9]), { n: 1 })
  assert.equal(r.weakest.hits, 1)
  near(r.weakest.chance, 1 / 3)
  assert.equal(scoreBacktest({ ...a, dips: [dip(1)] }, read([0, 3, 8, 9]), { n: 1 }).weakest.hits, 0)
})

test('a beat with no score is never weak, and is counted', () => {
  const a = { video: 'v', viewers: 500, beats: beats(3), dips: [dip(3)] }
  const r = scoreBacktest(a, read([4, 5]), { n: 3 })
  assert.equal(r.weakest.hits, 0)
  assert.equal(r.unscored, 1)
})

test('rows are placed by label when the number is wrong, and a wrong label is dropped', () => {
  const a = { video: 'v', viewers: 500, beats: beats(3), dips: [dip(3)] }
  const out = { beats: [{ n: 9, label: 'b3', score: 1 }, { n: 1, label: 'b1', score: 7 }, { n: 2, label: 'nope', score: 0 }] }
  assert.equal(scoreBacktest(a, out, { n: 1 }).weakest.hits, 1)
})

test('leaves are scored apart, with chance from how many beats were named', () => {
  const a = { video: 'v', viewers: 500, beats: beats(10), dips: [dip(5)] }
  const r = scoreBacktest(a, read(Array(10).fill(6), ['b5', 'b7', 'b5']))
  assert.deepEqual(r.leaves, { n: 2, hits: 1, chance: 0.2 })
})

test('no usable scores gives null', () => {
  const a = { video: 'v', viewers: 500, beats: beats(2), dips: [dip(1)] }
  assert.equal(scoreBacktest(a, null), null)
  assert.equal(scoreBacktest(a, { beats: [] }), null)
})

test('the total says when there is too little data', () => {
  const one = scoreBacktest({ video: 'v', viewers: 31, beats: beats(4), dips: [dip(2), dip(4)] }, read([7, 2, 8, 9]))
  const t = totalBacktest([one])
  assert.equal(t.enough, false)
  assert.match(t.why.join(' '), /2 dips/)
  assert.match(t.why.join(' '), /viewers/)
  const many = { ...one, viewers: 900, dips: 25 }
  assert.equal(totalBacktest([many]).enough, true)
})
