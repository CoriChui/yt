// Run-on voice lines: voiceSpan (a line's time runs on over the next silent beats) and voiceContinues (a line goes on with
// the sentence of the voiced beat right before it). One helper says which beats a line covers; readCut checks the fields.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readCut } from '../lib/cut.mjs'
import { isRunOn, voiceRuns } from '../lib/voice-runs.mjs'

const clip = (label, extra = {}) => ({ label, placeholder: 1.5, ...extra })
const BEATS = [
  clip('Room 2', { voice: 'Then I got through rooms 2, 3 and 4, and made it to room 5.', voiceSpan: 3 }),
  clip('Room 3'),
  clip('Room 4'),
  clip('Room 5'),
  clip('Sound', { voice: 'For sound, I asked for things the NES could actually play,' }),
  clip('Test screen', { voice: 'plus a test screen so I could hear every one of them.', voiceContinues: true }),
  clip('Quiet'),
]
const cut = (beats) => ({ name: 't', fps: 30, beats })
const problems = (beats) => {
  try {
    readCut(cut(beats))
    return ''
  } catch (e) {
    return e.message
  }
}

test('voiceRuns: the group a line covers, the pair links and the reading each beat belongs to', () => {
  const r = voiceRuns(BEATS)
  assert.deepEqual(r.owner, [0, 0, 0, 0, 4, 5, -1])
  assert.deepEqual(r.groupEnd, [3, -1, -1, -1, 4, 5, -1])
  assert.deepEqual(r.continues, [-1, -1, -1, -1, -1, 4, -1])
  assert.deepEqual(r.continuedBy, [-1, -1, -1, -1, 5, -1, -1])
  assert.deepEqual(r.reading, [0, 0, 0, 0, 4, 4, -1])
  assert.deepEqual(r.readingEnd, [3, -1, -1, -1, 5, -1, -1])
  assert.equal(r.any, true)
  assert.equal(isRunOn(r, 0), true)
  assert.equal(isRunOn(r, 4), true)
})

test('voiceRuns without the fields: every voiced beat is a reading of its own', () => {
  const beats = [clip('A', { voice: 'One.' }), clip('B'), clip('C', { voice: 'Two.', voiceContinues: false })]
  const r = voiceRuns(beats)
  assert.deepEqual(r.owner, [0, -1, 2])
  assert.deepEqual(r.reading, [0, -1, 2])
  assert.deepEqual(r.readingEnd, [0, -1, 2])
  assert.equal(r.any, false)
  assert.equal(isRunOn(r, 0), false)
})

test('voiceRuns never throws on bad values; a span is cut at the last beat', () => {
  const r = voiceRuns([clip('A', { voice: 'x', voiceSpan: 5 }), clip('B'), null])
  assert.deepEqual(r.groupEnd, [2, -1, -1])
  assert.doesNotThrow(() => voiceRuns(undefined))
})

test('readCut keeps voiceSpan and voiceContinues: true', () => {
  const read = readCut(cut(BEATS))
  assert.equal(read.beats[0].voiceSpan, 3)
  assert.equal(read.beats[5].voiceContinues, true)
  assert.equal(read.beats[4].voiceContinues, undefined)
})

test('a span over a voiced beat is an error naming both beats', () => {
  const m = problems([clip('A', { voice: 'x', voiceSpan: 2 }), clip('B'), clip('C', { voice: 'y' })])
  assert.match(m, /beat 1 "A".*voiceSpan 2 runs over beat 3 "C", which has a voice line of its own/)
})

test('a span over an ownSound beat is an error naming both beats', () => {
  const m = problems([clip('A', { voice: 'x', voiceSpan: 2 }), clip('B'), clip('Tune', { ownSound: true })])
  assert.match(m, /beat 1 "A".*voiceSpan 2 runs over beat 3 "Tune", which is ownSound/)
})

test('a span past the last beat is an error', () => {
  assert.match(problems([clip('A', { voice: 'x', voiceSpan: 2 }), clip('B')]), /beat 1 "A".*voiceSpan 2 runs past the last beat/)
})

test('voiceSpan must be a whole number from 1 to 8, on a beat with a voice line', () => {
  for (const v of [0, 9, 1.5, '2']) assert.match(problems([clip('A', { voice: 'x', voiceSpan: v }), clip('B')]), /voiceSpan must be a whole number from 1 to 8/, String(v))
  assert.match(problems([clip('A', { voiceSpan: 1 }), clip('B')]), /beat 1 "A".*voiceSpan needs a voice line on the same beat/)
})

test('voiceContinues needs a voiced beat right before it', () => {
  assert.match(problems([clip('A', { voice: 'x,' }), clip('B'), clip('C', { voice: 'y', voiceContinues: true })]), /beat 3 "C".*voiceContinues: beat 2 "B" right before it has no voice line/)
  assert.match(problems([clip('A', { voice: 'x', voiceContinues: true })]), /beat 1 "A".*voiceContinues: there is no beat before it/)
  assert.match(problems([clip('A', { voice: 'x,' }), clip('B', { voiceContinues: true })]), /beat 2 "B".*voiceContinues needs a voice line on the same beat/)
  assert.match(problems([clip('A', { voice: 'x,' }), clip('B', { voice: 'y', voiceContinues: 'yes' })]), /voiceContinues must be true or false/)
})

test('voiceContinues right after the last beat of a group is fine', () => {
  assert.equal(problems([clip('A', { voice: 'x,', voiceSpan: 1 }), clip('B'), clip('C', { voice: 'y', voiceContinues: true })]), '')
})
