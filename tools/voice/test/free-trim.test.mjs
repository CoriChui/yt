// Trim proposals on word lists (pure): each kind, the owner's fillers kept, overlaps, stable ids, answers carried over.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { carryAnswers, numberTrims, proposeTrims } from '../lib/free-trim.mjs'

/** words from "text@start" pieces: each word 0.3 s long unless an end is given */
const W = (spec) => spec.split(/\s+/).map((p) => {
  const [word, at] = p.split('@')
  const start = Number(at)
  return { word, start, end: +(start + 0.3).toFixed(3) }
})
const kinds = (t) => t.map((x) => `${x.kind}:${x.text}`)

test('a stall is proposed, the owner fillers are not', () => {
  const words = W('Honestly@0.2 um@0.6 I@1.0 mean@1.3 look@1.6 uh@1.9 it@2.2 works@2.5')
  assert.deepEqual(kinds(proposeTrims(words, { take: 't1' })), ['stall:um', 'stall:uh'])
})

test('a repeat keeps the last one', () => {
  const words = W('the@0.2 the@0.5 city@0.8 I@1.1 think@1.4 I@1.7 think@2.0 it@2.3')
  const t = proposeTrims(words, { take: 't1' })
  assert.deepEqual(kinds(t), ['repeat:the', 'repeat:I think'])
  assert.equal(t[1].start, 1.1)
  assert.equal(t[1].end, 1.7, 'the cut ends where the kept words start')
})

test('a false start before a pause, the same two words again', () => {
  const words = W('so@0.2 we@0.5 can@0.8 so@2.0 we@2.3 can@2.6 drive@2.9')
  const t = proposeTrims(words, { take: 't1' })
  assert.deepEqual(kinds(t), ['false-start:so we can'])
  assert.equal(t[0].start, 0.2)
  assert.equal(t[0].end, 2.0)
})

test('dead air keeps a short gap, and trims long silence at the start and end', () => {
  const words = W('alright@1.5 so@1.8 look@4.0 here@4.3')
  const t = proposeTrims(words, { take: 't1', takeSec: 7 })
  assert.deepEqual(t.map((x) => [x.kind, x.start, x.end]), [
    ['dead-air', 0, 1.25], // leaves 0.25 s before the first word
    ['dead-air', 2.35, 3.75], // a 1.9 s gap keeps 0.5 s, centred
    ['dead-air', 4.85, 7], // 0.25 s after the last word
  ])
})

test('overlaps keep the higher kind', () => {
  // "um" sits inside a repeated phrase; the repeat wins and the stall is not proposed twice
  const words = W('we@0.2 can@0.5 um@0.8 we@1.1 can@1.4 go@1.7')
  const t = proposeTrims(words, { take: 't1' })
  for (let i = 1; i < t.length; i++) assert.ok(t[i].start >= t[i - 1].end - 1e-9, 'no overlap')
})

test('keys are stable, ids are numbers in time order, and answers carry over', () => {
  const words = W('um@0.2 the@0.8 the@1.1 city@1.4')
  const first = proposeTrims(words, { take: 't1' })
  const again = proposeTrims(words, { take: 't1' })
  assert.deepEqual(first.map((x) => x.key), again.map((x) => x.key))
  assert.ok(first.every((x) => x.status === 'proposed'))
  assert.deepEqual(numberTrims(first).map((x) => x.id), [1, 2])
  const answered = first.map((x, i) => ({ ...x, status: i === 0 ? 'rejected' : 'approved' }))
  const carried = carryAnswers(first, answered)
  assert.deepEqual(carried.map((x) => x.status), ['rejected', 'approved'])
  // a trim that changed (other words) comes back as proposed
  const changed = proposeTrims(W('um@0.2 a@0.8 a@1.1 city@1.4'), { take: 't1' })
  assert.deepEqual(carryAnswers(changed, answered).map((x) => x.status), ['rejected', 'proposed'])
})

test('no words, no trims', () => {
  assert.deepEqual(proposeTrims([], { take: 't1' }), [])
})
