// The line edges move onto the real pause, so a continuous recording is never cut inside a word.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cutsInSpeech, driftWarnings, joinDrift, parseSilences, snapToPauses } from '../lib/pauses.mjs'

test('a join far off its pause, and one with no pause, are warned about; a close one is not', () => {
  const spans = [{ beat: 42, from: 190, to: 196.63 }, { beat: 43, from: 196.81, to: 203 }, { beat: 44, from: 203.1, to: 210 }, { beat: 45, from: 210.6, to: 215 }]
  const drift = joinDrift(spans, [{ start: 197.06, end: 197.81 }, { start: 209.95, end: 210.6 }])
  assert.deepEqual(drift, [{ beat: 42, next: 43, shift: 1, noPause: false }, { beat: 43, next: 44, shift: 0, noPause: true }, { beat: 44, next: 45, shift: 0.05, noPause: false }])
  const w = driftWarnings(drift)
  assert.equal(w.length, 2)
  assert.match(w[0], /^warning: beat 43 -> 44: no pause found/)
  assert.match(w[1], /^1 of 3 joins had word times more than 0\.3 s off the real pause \(largest 1\.00 s, beat 42 -> 43\)/)
})

test('a piece edge in speech is a cut in a word; edges in silence and the recording ends are not', () => {
  // the recording is loud from 10 to 20 s, silent elsewhere
  const level = (t) => (t >= 10 && t < 20 ? -20 : -90)
  const pieces = [{ beat: 1, srcSec: 0, endSec: 9, t: 0 }, { beat: 2, srcSec: 9, endSec: 15, t: 9 }, { beat: 3, srcSec: 15, endSec: 25, t: 16 }]
  const cuts = cutsInSpeech(pieces, level, { recordingSec: 25 })
  assert.deepEqual(cuts.map((c) => [c.beat, c.side, c.t]), [[2, 'end', 15], [3, 'start', 16]])
  assert.equal(cuts[0].db, -20)
})

test('a last word stretched into the next line moves back to the pause (gta6 beat 28 -> 29)', () => {
  const spans = [{ beat: 28, from: 90.38, to: 92.98 }, { beat: 29, from: 92.61, to: 105.92 }]
  const [a, b] = snapToPauses(spans, [{ start: 91.1, end: 91.2 }, { start: 91.88, end: 92.6 }])
  assert.equal(a.to, 91.88)
  assert.equal(b.from, 92.6)
})

test('a stretch timed early moves forward to the pause (gta6 beat 42 -> 43)', () => {
  const [a, b] = snapToPauses([{ beat: 42, from: 190.68, to: 196.63 }, { beat: 43, from: 196.81, to: 203.64 }], [{ start: 197.06, end: 197.81 }])
  assert.equal(a.to, 197.06)
  assert.equal(b.from, 197.81)
})

test('no pause near the join, a short one, or one outside the lines: the word times stay', () => {
  const spans = [{ beat: 1, from: 0, to: 5 }, { beat: 2, from: 5.1, to: 9 }]
  assert.deepEqual(snapToPauses(spans, []), spans)
  assert.deepEqual(snapToPauses(spans, [{ start: 5, end: 5.1 }]), spans)
  assert.deepEqual(snapToPauses(spans, [{ start: 9.2, end: 10 }]), spans)
})

test('unheard spans are skipped and the input is not changed', () => {
  const spans = [{ beat: 1, from: 0, to: 5 }, { beat: 2, from: null, to: null }, { beat: 3, from: 5.6, to: 9 }]
  const out = snapToPauses(spans, [{ start: 4.7, end: 5.5 }])
  assert.equal(spans[0].to, 5)
  assert.deepEqual(out.map((s) => [s.from, s.to]), [[0, 4.7], [null, null], [5.5, 9]])
})

test('silencedetect output is read as pauses', () => {
  const log = '[silencedetect @ 0x1] silence_start: 6.84\n[silencedetect @ 0x1] silence_end: 7.52 | silence_duration: 0.68\nsilence_start: -0.01\nsilence_end: 0.2 | x'
  assert.deepEqual(parseSilences(log), [{ start: 6.84, end: 7.52 }, { start: 0, end: 0.2 }])
})
