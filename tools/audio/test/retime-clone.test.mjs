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
  // a tempo-shaped copy is shorter than the reading the sidecar describes: its times no longer hold
  assert.deepEqual(cloneReadSpans(spans, sidecar, { recordingSec: 9.2 }), spans)
})
