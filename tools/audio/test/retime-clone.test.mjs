// yt audio retime on a reading the clone made from text (yt voice clone read): each line's start and end in the file are
// known exactly from the sidecar, so they replace the transcript's guess. The transcript put line edges up to a second
// early (gta6-style-city, 2026-11-23: the owner trimmed 19 voice clips in Resolve by hand, cut-off last words and the
// tail of the line before at the start).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cloneReadSpans } from '../lib/retime.mjs'

const spans = [
  { beat: 1, voice: 'First line here.', from: 0.1, to: 1.2 },
  { beat: 3, voice: 'Second line.', from: 1.55, to: 2.9 },
  { beat: 4, voice: 'Never heard.', from: null, to: null },
]
const sidecar = {
  clone: true, mode: 'read', sec: 10,
  lines: [
    { n: 1, beat: 1, line: 'First line here.', start: 0, end: 1.6 },
    { n: 2, beat: 3, line: 'Second   line.', start: 2.2, end: 3.4 },
    { n: 3, beat: 4, line: 'Never heard.', start: 4, end: 5 },
  ],
}

test('cloneReadSpans: a text read takes each line\'s edges from the sidecar, the unheard line too', () => {
  const r = cloneReadSpans(spans, sidecar, { recordingSec: 10.001 })
  assert.deepEqual(r.map((s) => [s.beat, s.from, s.to]), [[1, 0, 1.6], [3, 2.2, 3.4], [4, 4, 5]])
  assert.equal(r[1].voice, 'Second line.')
})

test('cloneReadSpans: a line changed since the read keeps the transcript\'s span', () => {
  const changed = { ...sidecar, lines: [sidecar.lines[0], { ...sidecar.lines[1], line: 'Another line.' }, sidecar.lines[2]] }
  const r = cloneReadSpans(spans, changed, { recordingSec: 10 })
  assert.deepEqual(r.map((s) => [s.from, s.to]), [[0, 1.6], [1.55, 2.9], [4, 5]])
})

test('cloneReadSpans: no sidecar, a re-voiced reading, or a recording of another length changes nothing', () => {
  assert.deepEqual(cloneReadSpans(spans, null, { recordingSec: 10 }), spans)
  assert.deepEqual(cloneReadSpans(spans, { ...sidecar, mode: 'revoice' }, { recordingSec: 10 }), spans)
  // too far from any tempo step to be the same reading
  assert.deepEqual(cloneReadSpans(spans, sidecar, { recordingSec: 4 }), spans)
})

// 20261123-223536-b38e: voice-pvc2.wav -> .fast.wav is the same reading at another tempo, so the sidecar's times scale with
// it. The line starts the transcript heard prove it: a file trimmed or cut to another length does not line up when scaled.
const long = { clone: true, mode: 'read', sec: 40, lines: [0, 10, 20, 30].map((start, k) => ({ n: k + 1, beat: k + 1, line: `Line ${k + 1}.`, start, end: start + 8 })) }
const heardAt = (f) => long.lines.map((l) => ({ beat: l.beat, voice: l.line, from: f(l.start) - 0.1, to: f(l.end) - 0.2 }))

test('cloneReadSpans: a tempo-shaped copy takes the sidecar\'s edges scaled to its length', () => {
  const r = cloneReadSpans(heardAt((t) => t * 0.8), long, { recordingSec: 32 })
  assert.deepEqual(r.map((s) => [s.from, s.to].map((x) => Number(x.toFixed(3)))), [[0, 6.4], [8, 14.4], [16, 22.4], [24, 30.4]])
})

test('cloneReadSpans: a copy of another length that was cut, not sped up, keeps the transcript\'s edges', () => {
  // two seconds trimmed off the head: the starts sit 2 s early, not scaled
  const trimmed = heardAt((t) => Math.max(0.2, t - 2))
  assert.deepEqual(cloneReadSpans(trimmed, long, { recordingSec: 38 }), trimmed)
  // one gap in the middle cut: half the lines move, half do not
  const gap = heardAt((t) => (t >= 20 ? t - 2 : t))
  assert.deepEqual(cloneReadSpans(gap, long, { recordingSec: 38 }), gap)
})

test('cloneReadSpans: too few heard lines to prove the tempo keeps the transcript\'s edges', () => {
  const few = heardAt((t) => t * 0.8).map((s, k) => (k < 1 ? s : { ...s, from: null, to: null }))
  assert.deepEqual(cloneReadSpans(few, long, { recordingSec: 32 }), few)
})
