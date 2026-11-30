// same-moment-zoom: two beats in a row that show the same stretch of one recording through nearly the same window.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_QA } from '../lib/qa-config.mjs'
import { checkSameMoment, windowsOf } from '../lib/qa-same-moment.mjs'
import { RULES } from '../lib/qa-waivers.mjs'

const crop = (n, src, inSec, durSec, rect, extra = {}) => ({ n, src, inSec, durSec, speed: 1, frame: { mode: 'crop', crop: rect }, ...extra })

test('the thresholds are in config', () => {
  assert.equal(typeof DEFAULT_QA.sameMoment.gapSec, 'number')
  assert.equal(typeof DEFAULT_QA.sameMoment.minShare, 'number')
})

test('a crop is one window; a stack is its two panels; follow and no frame have none', () => {
  assert.deepEqual(windowsOf(crop(1, 'A', 2, 3, [0, 0, 100, 200])), [{ src: 'A', rect: [0, 0, 100, 200], from: 2, to: 5 }])
  const stack = { n: 2, src: 'A', inSec: 1, durSec: 2, speed: 1, frame: { mode: 'stack', top: { crop: [0, 0, 10, 10] }, bottom: { src: 'B', in: 4, crop: [5, 5, 10, 10] } } }
  assert.deepEqual(windowsOf(stack), [{ src: 'A', rect: [0, 0, 10, 10], from: 1, to: 3 }, { src: 'B', rect: [5, 5, 10, 10], from: 4, to: 6 }])
  assert.deepEqual(windowsOf({ n: 3, src: 'A', inSec: 0, durSec: 2, frame: { mode: 'follow' } }), [])
  assert.deepEqual(windowsOf({ n: 3, src: 'A', inSec: 0, durSec: 2 }), [])
})

test('a slight zoom into the same window of the same moment, one beat after the other, is flagged on the later beat', () => {
  const r = checkSameMoment([crop(2, 'A', 0, 2.5, [0, 0, 1000, 1000]), crop(3, 'A', 2.5, 2.5, [100, 100, 800, 800])], DEFAULT_QA.sameMoment)
  assert.deepEqual(r.map((f) => [f.beat, f.rule, f.severity]), [[3, 'same-moment-zoom', 'warn']])
  assert.match(r[0].evidence, /beat 3 shows the same part of A as beat 2/)
})

test('a different part of the frame, a later moment, another recording or a non-adjacent beat is not flagged', () => {
  const th = DEFAULT_QA.sameMoment
  const a = crop(1, 'A', 0, 2, [0, 0, 1000, 1000])
  assert.deepEqual(checkSameMoment([a, crop(2, 'A', 2, 2, [1000, 0, 1000, 1000])], th), [], 'other half of the frame')
  assert.deepEqual(checkSameMoment([a, crop(2, 'A', 30, 2, [0, 0, 1000, 1000])], th), [], 'far later in the recording')
  assert.deepEqual(checkSameMoment([a, crop(2, 'B', 2, 2, [0, 0, 1000, 1000])], th), [], 'another recording')
  assert.deepEqual(checkSameMoment([a, crop(2, 'C', 0, 2, [0, 0, 10, 10]), crop(3, 'A', 2, 2, [0, 0, 1000, 1000])], th), [], 'not next to each other')
})

test('the same window on a continuing take is one shot cut in two, not a zoom', () => {
  const th = DEFAULT_QA.sameMoment
  assert.deepEqual(checkSameMoment([crop(1, 'A', 0, 2, [0, 0, 1000, 1000]), crop(2, 'A', 2, 2, [0, 0, 1000, 1000])], th), [])
  assert.deepEqual(checkSameMoment([crop(1, 'A', 0, 2, [0, 0, 1000, 1000]), crop(2, 'A', 2, 2, [20, 20, 960, 960])], th), [], 'a 4% shrink of the area is not a visible zoom')
})

test('the real case: the Deco strip pushed in, then its right panel full frame, beats 3 and 4 of real-miami', () => {
  const b3 = { n: 3, src: 'D', inSec: 5.083, durSec: 2.9167, speed: 1.08, frame: { mode: 'stack', top: { crop: [192, 596, 1536, 1364] }, bottom: { src: 'D', in: 5.083, crop: [2112, 596, 1536, 1364] } } }
  const b4 = crop(4, 'D', 7.917, 2.2917, [2344, 0, 1072, 1906], { speed: 1.127 })
  assert.deepEqual(checkSameMoment([b3, b4], DEFAULT_QA.sameMoment).map((f) => f.beat), [4])
})

test('same-moment-zoom is a known rule name, so a beat can waive it', () => assert.ok(RULES.includes('same-moment-zoom')))

test('a window covers the beat\'s source length whatever its speed', () => {
  assert.deepEqual(windowsOf(crop(1, 'A', 1, 2, [0, 0, 10, 10], { speed: 1.25 }))[0], { src: 'A', rect: [0, 0, 10, 10], from: 1, to: 3 })
})
