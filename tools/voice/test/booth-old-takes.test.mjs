// voice.booth.keepOldTakes false: a new take of a line deletes that line's older takes (owner, gta6, 2026-11-23: "don't keep
// old takes", then "Delete for good"). A take still used by another line stays.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dropOldTakes } from '../lib/booth-state.mjs'

const lines = [
  { n: 1, slug: 'a', slotStart: 1, slotEnd: 3 },
  { n: 2, slug: 'b', slotStart: 3.5, slotEnd: 5 },
  { n: 3, slug: 'c', slotStart: 10, slotEnd: 12 },
]
const at = (file, offset, dur) => ({ file, offset, dur })
const state = (segments, more = {}) => ({ version: 1, lines, segments, approved: {}, picked: {}, cleared: {}, ...more })

test('a retake of one line deletes the older take of that line only', () => {
  const s = state([at('seg-0001.wav', 3, 3), at('seg-0002.wav', 3, 3)])
  const { state: out, drop } = dropOldTakes(s, 'seg-0002.wav')
  assert.deepEqual(drop, ['seg-0001.wav'])
  assert.deepEqual(out.segments.map((g) => g.file), ['seg-0002.wav'])
})

test('an older take that is still the take of another line stays', () => {
  // seg-0001 is a full pass (lines 1, 2, 3); seg-0002 retakes line 2 only: lines 1 and 3 still use seg-0001
  const s = state([at('seg-0001.wav', 0, 15), at('seg-0002.wav', 3, 3)])
  const { state: out, drop } = dropOldTakes(s, 'seg-0002.wav')
  assert.deepEqual(drop, [])
  assert.equal(out.segments.length, 2)
})

test('the new take replaces a pick and an approval of the lines it covers', () => {
  const s = state([at('seg-0001.wav', 3, 3), at('seg-0002.wav', 3, 3), at('seg-0003.wav', 3, 3)], {
    approved: { b: 'seg-0001.wav' }, picked: { b: 'seg-0002.wav' },
  })
  const { state: out, drop } = dropOldTakes(s, 'seg-0003.wav')
  assert.deepEqual(drop.sort(), ['seg-0001.wav', 'seg-0002.wav'])
  assert.deepEqual(out.approved, {})
  assert.deepEqual(out.picked, {})
  assert.deepEqual(out.segments.map((g) => g.file), ['seg-0003.wav'])
})

test('a take that covers no line deletes nothing', () => {
  const s = state([at('seg-0001.wav', 3, 3), at('seg-0002.wav', 6, 1)])
  assert.deepEqual(dropOldTakes(s, 'seg-0002.wav').drop, [])
})

test('a reset line keeps pointing past its reset after older takes are dropped', () => {
  // line c was reset after seg-0002 (cleared at 2 segments); seg-0001 and seg-0003 are takes of line b
  const s = state([at('seg-0001.wav', 3, 3), at('seg-0002.wav', 9, 4), at('seg-0003.wav', 3, 3)], { cleared: { c: 2 } })
  const { state: out, drop } = dropOldTakes(s, 'seg-0003.wav')
  assert.deepEqual(drop, ['seg-0001.wav'])
  assert.deepEqual(out.segments.map((g) => g.file), ['seg-0002.wav', 'seg-0003.wav'])
  assert.equal(out.cleared.c, 1) // still just past seg-0002, the last segment before the reset
})

test('the state passed in is not changed', () => {
  const s = state([at('seg-0001.wav', 3, 3), at('seg-0002.wav', 3, 3)], { picked: { b: 'seg-0001.wav' } })
  dropOldTakes(s, 'seg-0002.wav')
  assert.equal(s.segments.length, 2)
  assert.deepEqual(s.picked, { b: 'seg-0001.wav' })
})
