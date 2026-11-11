import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { beatTextFromFrames, mergeBeatText, renderTranscript, shotLayout, words as wordsLine } from '../lib/qa-transcript.mjs'

const beats = [
  { n: 1, label: 'HOOK', scene: 'SC01', kind: 'clip', type: 'footage', tlStart: 0, tlEnd: 3, len: 3, speed: 1, src: 'A', b: { inSec: 12 }, voice: 'It ran forty tests.', about: '', shows: null },
  { n: 2, label: 'Lines', kind: 'clip', type: 'designed', tlStart: 3, tlEnd: 7.5, len: 4.5, speed: 1, src: 'M', b: { inSec: 0 }, voice: '', about: '', shows: null },
  { n: 3, label: 'Gap', kind: 'placeholder', type: 'footage', tlStart: 7.5, tlEnd: 9, len: 1.5, speed: 1, b: {}, voice: '' },
]
const shot = { composition: 'Lines', props: { title: 'Run log', fill: 0.92, lines: [{ text: 'first line' }, { text: 'second line', at: 2 }] } }
const result = {
  meta: { cut: 'cut.json', beats: 3, timelineSec: 9, cutHash: 'abc123', counts: { error: 1, warn: 0, info: 0 } },
  flags: [{ beat: 1, rule: 'privacy-text', severity: 'error', evidence: 'a path is visible' }],
  waived: [],
}
const th = { guards: {} }

test('one block per beat with the timeline time, the voice and the flags', () => {
  const t = renderTranscript({ result, beats, shots: new Map([[2, shot]]), words: null, wordsNote: 'no voice timing yet', text: { 1: ['TIMER 10'] }, th })
  assert.match(t, /^Cut check text view: cut\.json/)
  assert.match(t, /Beat 1 "HOOK" 0:00\.0 to 0:03\.0 \(3\.0 s\), footage, scene SC01/)
  assert.match(t, /voice: It ran forty tests\./)
  assert.match(t, /on screen: TIMER 10/)
  assert.match(t, /flags: error privacy-text: a path is visible/)
  assert.match(t, /Beat 3 "Gap".*placeholder/)
})

test('a designed beat lists its scene, scalar props and when each item comes in', () => {
  const t = renderTranscript({ result, beats, shots: new Map([[2, shot]]), words: null, text: {}, th })
  assert.match(t, /layout: Lines; title="Run log" fill=0\.92/)
  assert.match(t, /"first line" at 0\.\d s/)
  assert.match(t, /"second line" at 2\.0 s/)
})

test('word times are placed on the beat that holds them, as word@timeline seconds', () => {
  const words = [{ word: 'It', start: 0.4, end: 0.6 }, { word: 'ran', start: 0.7, end: 0.9 }, { word: 'late', start: 3.2, end: 3.4 }]
  const t = renderTranscript({ result, beats, shots: new Map(), words, text: {}, th })
  assert.match(t, /words: It@0\.4 ran@0\.7/)
  assert.match(t, /Beat 2[\s\S]*words: late@3\.2/)
  assert.equal(wordsLine([{ word: 'a', start: 1.04 }]), 'a@1.0')
})

test('without word times the text says why, once', () => {
  const t = renderTranscript({ result, beats, shots: new Map(), words: null, wordsNote: 'no voice timing yet (yt audio retime)', text: {}, th })
  assert.equal((t.match(/no voice timing yet/g) ?? []).length, 1)
})

test('a beat that was not read in this run says so, not that it has no text', () => {
  const t = renderTranscript({ result, beats, shots: new Map(), words: null, text: {}, th })
  assert.match(t, /on screen: \(not read yet\)/)
})

test('the view stays small: long lines are cut', () => {
  const long = Array.from({ length: 200 }, (_, i) => ({ word: `w${i}`, start: i * 0.01 + 0.1, end: 0.2 }))
  const t = renderTranscript({ result, beats, shots: new Map(), words: long, text: { 1: ['x'.repeat(500)] }, th })
  assert.ok(t.split('\n').every((l) => l.length <= 700), 'no line is longer than 700 chars')
})

test('shotLayout: scalars, counts of lists, no long text', () => {
  assert.match(shotLayout(shot).head, /^Lines; title="Run log" fill=0\.92 lines\[2\]/)
})

test('beat text from frames: unique lines in order, the strip lines left out', () => {
  const lines = new Map([
    ['f1', [{ text: 'TIMER 10', box: [0.1, 0.1, 0.5, 0.05] }, { text: 'TIMER 10', box: [0.1, 0.1, 0.5, 0.05] }]],
    ['f2', [{ text: 'Done', box: [0.1, 0.4, 0.2, 0.05] }, { text: 'burned label', box: [0.1, 0.95, 0.2, 0.03] }]],
  ])
  assert.deepEqual(beatTextFromFrames(['f1', 'f2'], lines, { labelStrip: 0.9 }), ['TIMER 10', 'Done'])
})

test('mergeBeatText keeps an earlier read for a beat that was not read now, while its label matches', () => {
  const old = { 1: { label: 'HOOK', lines: ['old'] }, 2: { label: 'Other', lines: ['gone'] } }
  const merged = mergeBeatText(old, { 3: { label: 'Gap', lines: ['new'] } }, beats)
  assert.deepEqual(merged[1].lines, ['old'])
  assert.equal(merged[2], undefined, 'a changed label drops the old read')
  assert.deepEqual(merged[3].lines, ['new'])
})

test('the QA run writes the text view next to its json', async () => {
  // covered by the sample run; here the file name rule
  const { textFile } = await import('../lib/qa-transcript.mjs')
  assert.equal(textFile('/o/qa/cut-qa'), '/o/qa/cut-qa.txt')
  void fs; void os; void path
})
