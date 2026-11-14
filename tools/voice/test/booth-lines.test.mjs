// The booth's lines from a cut, and the saved state when the cut moves under it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assemblePlan } from '../lib/assemble.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { refreshLines } from '../lib/booth-state.mjs'

const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cut = {
  name: 't',
  beats: [
    { label: 'HOOK 1: open', placeholder: 3, voice: 'First  line.', voiceAt: 0.5 },
    { label: 'QUIET', placeholder: 2 },
    { label: 'HOOK 2: next', placeholder: 3, voice: 'Second line.' },
    { label: 'TAIL', placeholder: 0.6, voice: 'Short.' },
    { label: 'HOOK 3: again', placeholder: 2, voice: 'Third.' },
  ],
}

test('one line per beat with a voice line, timed from voiceAt (else audio.lead) to the beat end minus audio.tail', () => {
  const lines = boothLines(cut, { config })
  assert.equal(lines.length, 4)
  assert.deepEqual(lines.map((l) => l.beat), [1, 3, 4, 5])
  assert.deepEqual(lines.map((l) => l.n), [1, 2, 3, 4])
  assert.equal(lines[0].text, 'First line.') // the same normalisation retime uses
  assert.equal(lines[0].slotStart, 0.5) // beat 1 starts at 0, voiceAt 0.5
  assert.equal(lines[0].slotEnd, 2.7) // ends at 3 - 0.3
  assert.equal(lines[1].slotStart, 5.25) // beat 3 starts at 5, lead 0.25
  assert.equal(lines[1].slotEnd, 7.7)
  assert.equal(lines[2].slotStart, 8.25) // a beat shorter than its line: the slot is never under 0.5 s
  assert.equal(lines[2].slotEnd, 8.75)
})

test('slugs come from the label head and stay unique', () => {
  const dup = { beats: [{ label: 'A: one', placeholder: 2, voice: 'x' }, { label: 'A: two', placeholder: 2, voice: 'y' }, { label: 'A-2', placeholder: 2, voice: 'z' }] }
  assert.deepEqual(boothLines(dup, { config }).map((l) => l.slug), ['a', 'a-2', 'a-2-2'])
})

test('a cut with no voice lines has no booth lines', () => {
  assert.deepEqual(boothLines({ beats: [{ label: 'x', placeholder: 2 }] }, { config }), [])
})

test('a line whose words changed sets its takes aside (audio stays); a moved line is only noted', () => {
  const lines = boothLines(cut, { config })
  const old = {
    version: 1, lines, segments: [{ file: 'seg-0001.wav', offset: 0, dur: 9, voiced: [[0.5, 2.6]] }, { file: 'seg-0002.wav', offset: 5, dur: 3, voiced: [[5.3, 7]] }],
    approved: { 'hook-1': 'seg-0001.wav', 'hook-2': 'seg-0002.wav' }, picked: { 'hook-1': 'seg-0001.wav' }, cleared: {},
  }
  const next = boothLines({ beats: cut.beats.map((b, i) => (i === 0 ? { ...b, voice: 'A new first line.' } : i === 2 ? { ...b, voiceAt: 1 } : b)) }, { config })
  const { state, notes } = refreshLines(old, next)
  assert.equal(state.approved['hook-1'], undefined)
  assert.equal(state.picked['hook-1'], undefined)
  assert.equal(state.cleared['hook-1'], 2)
  assert.equal(state.approved['hook-2'], 'seg-0002.wav') // moved by 0.75 s: kept, noted
  assert.equal(state.segments.length, 2) // nothing deleted
  assert.equal(state.lines[0].text, 'A new first line.')
  assert.equal(notes.length, 2)
  assert.match(notes[0], /line 1 .*changed since it was recorded/)
  assert.match(notes[1], /line 2 .*moved/)
})

test('a guide reading in the segments is never a take', () => {
  const lines = boothLines(cut, { config })
  const state = { lines, segments: [{ file: 'draft-guide-hook-1.wav', offset: 0, dur: 9, voiced: [[0.5, 2.6]] }], approved: { 'hook-1': 'draft-guide-hook-1.wav' }, picked: {}, cleared: {} }
  const plan = assemblePlan(state)
  assert.equal(plan.pieces.length, 0)
  assert.deepEqual(plan.missing, [1, 2, 3, 4])
})
