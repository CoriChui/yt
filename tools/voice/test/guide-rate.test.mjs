import test from 'node:test'
import assert from 'node:assert/strict'
import { inlineWpm, matchedSpeed, median } from '../lib/guide-rate.mjs'

test('rate includes short gaps and excludes pauses', () => {
  const words = [{ start: 0, end: 0.5 }, { start: 0.7, end: 1.2 }, { start: 2, end: 2.3 }]
  assert.ok(Math.abs(inlineWpm(words) - 120) < 1e-9)
})

test('word overlaps are removed once and a gap of 0.35 seconds is excluded', () => {
  assert.equal(inlineWpm([{ s: 0, e: 0.6 }, { s: 0.5, e: 1 }]), 120)
  assert.ok(Math.abs(inlineWpm([{ start: 0, end: 0.5 }, { start: 0.85, end: 1.35 }]) - 120) < 1e-9)
})

test('invalid timings and rates fail clearly', () => {
  for (const words of [[], [{ s: 1, e: 0 }], [{ s: 0, e: 0 }], [{ s: 0, e: NaN }], [{ s: -1, e: 0 }], [{ s: 1, e: 2 }, { s: 0, e: 1 }]]) assert.throws(() => inlineWpm(words))
  assert.throws(() => median([]))
  assert.throws(() => median([NaN]))
  assert.throws(() => matchedSpeed(0, 200))
})

test('speed is the ratio, clamped to the supported Kokoro range', () => {
  assert.equal(matchedSpeed(172, 200), 0.86)
  assert.equal(matchedSpeed(50, 200), 0.5)
  assert.equal(matchedSpeed(500, 200), 2)
})

test('median resists an outlier and handles even counts', () => {
  assert.equal(median([198, 173, 172, 172, 166]), 172)
  assert.equal(median([10, 40, 20, 30]), 25)
})
