// Free-take mode seen by the checks: the mode flag, the trimmed transcript as the voice of each beat, the opening text, and
// story errors shown as warnings.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { freeOpening, isFree, voiceFromPhrases, warnOnly } from '../lib/free-voice.mjs'

const map = { phrases: [
  { n: 1, text: 'Honestly I never built a city.', voiceStart: 0.5, voiceEnd: 3, pictureStart: 0.5, pictureEnd: 3 },
  { n: 2, text: 'Look at these streets.', voiceStart: 3.5, voiceEnd: 5, pictureStart: 6.2, pictureEnd: 8 },
  { n: 3, text: 'It drives.', voiceStart: 5.5, voiceEnd: 6.5, pictureStart: 12, pictureEnd: 13 },
] }

test('the mode comes from voice.mode', () => {
  assert.equal(isFree({ voice: { mode: 'free' } }), true)
  assert.equal(isFree({ voice: { mode: 'lines' } }), false)
  assert.equal(isFree({}), false)
})

test('each beat gets the phrases that began inside it, and the planned line is replaced', () => {
  const raw = { beats: [{ label: 'A', voice: 'planned line' }, { label: 'B' }, { label: 'C', voice: 'old' }] }
  const starts = [{ start: 0, end: 6 }, { start: 6, end: 10 }, { start: 10, end: 14 }]
  const out = voiceFromPhrases(raw, starts, map)
  assert.deepEqual(out.beats.map((b) => b.voice), ['Honestly I never built a city.', 'Look at these streets.', 'It drives.'])
  assert.equal(raw.beats[0].voice, 'planned line', 'the cut list itself is not changed')
  const two = voiceFromPhrases({ beats: [{ label: 'A' }] }, [{ start: 0, end: 20 }], map)
  assert.equal(two.beats[0].voice, 'Honestly I never built a city. Look at these streets. It drives.')
})

test('a beat with no phrase has no voice', () => {
  const out = voiceFromPhrases({ beats: [{ label: 'A', voice: 'x' }, { label: 'B' }] }, [{ start: 20, end: 21 }, { start: 21, end: 22 }], map)
  assert.deepEqual(out.beats.map((b) => b.voice), [undefined, undefined])
})

test('the opening is the trimmed voice up to the window', () => {
  assert.equal(freeOpening(map, 4), 'Honestly I never built a city. Look at these streets.')
  assert.equal(freeOpening(map, 0.1), '')
})

test('story errors are shown as warnings in free mode', () => {
  const r = { stats: {}, findings: [{ rule: 'number-without-picture', level: 'error', detail: 'x', beats: [] }, { rule: 'long-sentence', level: 'warn', detail: 'y', beats: [] }] }
  const out = warnOnly(r)
  assert.deepEqual(out.findings.map((f) => f.level), ['warn', 'warn'])
  assert.match(out.findings[0].detail, /^x/)
  assert.equal(r.findings[0].level, 'error', 'the input is not changed')
})
