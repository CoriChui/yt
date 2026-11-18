// Cutting a take at the approved trims, the time map, and the map file's picture times. Pure; samples are generated.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildFree, keepIntervals, phrasesOf } from '../lib/free-build.mjs'

const R = 48000
const W = (spec) => spec.split(/\s+/).map((p) => {
  const [word, at] = p.split('@')
  return { word, start: Number(at), end: +(Number(at) + 0.3).toFixed(3) }
})

test('keep intervals are the take minus the merged cuts', () => {
  assert.deepEqual(keepIntervals(10, [{ start: 2, end: 3 }, { start: 2.5, end: 4 }, { start: 8, end: 10 }]), [[0, 2], [4, 8]])
  assert.deepEqual(keepIntervals(5, []), [[0, 5]])
})

test('phrases split at sentence marks, long gaps and the word cap', () => {
  const w = W('So@0 it@0.3 works.@0.6 Now@1.0 look@1.3 here@3.0')
  assert.deepEqual(phrasesOf(w, { gapSec: 0.6, maxWords: 25 }).map((p) => p.map((x) => x.word)), [['So', 'it', 'works.'], ['Now', 'look'], ['here']])
  assert.equal(phrasesOf(W('a@0 b@0.3 c@0.6 d@0.9'), { maxWords: 2 }).length, 2)
})

test('build cuts the samples, maps words to the trimmed clock and phrases to the picture', () => {
  const take = { file: 'seg-0001.wav', offset: 10, samples: new Float32Array(R * 6).fill(0.2), words: W('Honestly@0.5 um@1.0 it@1.5 works.@1.8 Look@4.0 here.@4.3') }
  const trims = [{ id: 1, status: 'approved', take: 'seg-0001.wav', kind: 'stall', start: 1.0, end: 1.3 }, { id: 2, status: 'approved', take: 'seg-0001.wav', kind: 'dead-air', start: 2.35, end: 3.85 }]
  const out = buildFree([take], trims, { fadeSec: 0 })
  // 6 s minus 0.3 and 1.5 cut
  assert.equal(out.samples.length, Math.round(R * 4.2))
  assert.deepEqual(out.words.map((w) => w.word), ['Honestly', 'it', 'works.', 'Look', 'here.'])
  assert.equal(out.words[0].start, 0.5)
  assert.equal(out.words[1].start, 1.2) // 1.5 - 0.3
  assert.equal(out.words[3].start, 2.2) // 4.0 - 0.3 - 1.5
  assert.equal(out.words[3].pictureAt, 14) // offset 10 + 4.0
  assert.equal(out.phrases.length, 2)
  assert.deepEqual([out.phrases[0].text, out.phrases[0].voiceStart, out.phrases[0].pictureStart, out.phrases[0].pictureEnd], ['Honestly it works.', 0.5, 10.5, 12.1])
  assert.equal(out.phrases[1].pictureStart, 14)
  assert.deepEqual(out.takes.map((t) => [t.file, t.offset, t.voiceStart]), [['seg-0001.wav', 10, 0]])
})

test('a rejected or proposed trim cuts nothing', () => {
  const take = { file: 'a.wav', offset: 0, samples: new Float32Array(R * 3), words: W('hi@0.5') }
  const out = buildFree([take], [{ id: 1, status: 'rejected', take: 'a.wav', start: 1, end: 2 }, { id: 2, status: 'proposed', take: 'a.wav', start: 2, end: 2.5 }], { fadeSec: 0 })
  assert.equal(out.samples.length, R * 3)
})

test('two takes join in picture order; overlapping picture ranges are refused', () => {
  const a = { file: 'a.wav', offset: 20, samples: new Float32Array(R * 2), words: W('later@0.2') }
  const b = { file: 'b.wav', offset: 0, samples: new Float32Array(R * 3), words: W('first@0.2') }
  const out = buildFree([a, b], [], { fadeSec: 0 })
  assert.deepEqual(out.takes.map((t) => t.file), ['b.wav', 'a.wav'])
  assert.equal(out.takes[1].voiceStart, 3)
  assert.equal(out.words[1].start, 3.2)
  assert.throws(() => buildFree([{ ...a, offset: 1 }, b], [], { fadeSec: 0 }), /same picture/)
})

test('a fade at each join keeps the length and removes the step', () => {
  const take = { file: 'a.wav', offset: 0, samples: new Float32Array(R * 2).fill(0.5), words: [] }
  const out = buildFree([take], [{ id: 1, status: 'approved', take: 'a.wav', start: 0.5, end: 1 }], { fadeSec: 0.006 })
  assert.equal(out.samples.length, R * 1.5)
  const j = Math.round(R * 0.5)
  assert.ok(out.samples[j - 1] < 0.5 && out.samples[j] < 0.5, 'both sides of the join are faded')
  assert.equal(out.samples[0], 0.5, 'the start of the take is not faded')
})
