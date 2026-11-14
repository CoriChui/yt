// picture-sync and run-on lines: it already looks at every beat the words overlap, so a number said over the third beat of a
// voiceSpan group is checked against that beat's picture, not the voiced beat's. This pins it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkVoicePicture } from '../lib/picture-sync.mjs'

const config = { picture: { ignoreWords: ['I'] }, story: {}, audio: { pictureSync: { beforeSec: 0.5, afterSec: 1, ocrStepSec: 0.5, level: 'error' } } }
const say = (text, t0 = 0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.5).toFixed(3), end: +(t0 + i * 0.5 + 0.3).toFixed(3) }))
const beats = [0, 1, 2, 3].map((k) => ({ n: k + 1, label: `Room ${k + 2}`, start: k * 2, end: k * 2 + 2, kind: 'clip' }))
// "five" is said at 4.5 s, on the third beat of the group (4 to 6 s)
const words = [say('then i made it to room five', 1.5), null, null, null]
const check = (shownOn) => checkVoicePicture({
  beats,
  raws: beats.map((b, k) => ({ ...(k === 0 ? { voice: 'Then I made it to room 5.', voiceSpan: 3 } : {}), ...(k === shownOn ? { numbersShown: ['room 5'] } : {}) })),
  words,
  toTimeline: [(s) => s, null, null, null],
  config,
  shotsOf: () => [],
})

test('a number said over the third beat of a group is found on that beat', async () => {
  const r = await check(2)
  assert.equal(r.checked, 1)
  assert.deepEqual(r.problems, [])
})

test('the same number shown only on the voiced beat is not on screen when it is said', async () => {
  const r = await check(0)
  assert.equal(r.problems.length, 1)
  assert.match(r.problems[0].message, /"five" said at 0:04\.5 is not on screen/)
})
