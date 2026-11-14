// The speed check for run-on lines (voiceSpan, voiceContinues): a line is timed over the beats it covers, a pair as one reading.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { estimateVoice } from '../../roughcut/lib/voice-estimate.mjs'
import { voiceoverScript } from '../lib/script.mjs'

const TWELVE = 'Then I got through rooms two and three and made it out.'
const ROOMS = (span) => ({
  fps: 30,
  beats: [
    { label: 'Room 2', placeholder: 1.5, voice: TWELVE, ...(span ? { voiceSpan: 3 } : {}) },
    { label: 'Room 3', placeholder: 1.5 },
    { label: 'Room 4', placeholder: 1.5 },
    { label: 'Room 5', placeholder: 1.5 },
  ],
})
const pair = (sec) => ({
  fps: 30,
  beats: [
    { label: 'Sound', placeholder: sec, voice: 'For sound, I asked for things the NES could actually play,' },
    { label: 'Test screen', placeholder: sec, voice: 'plus a test screen so I could hear every one of them.', voiceContinues: true },
  ],
})

test('a 12-word line over four 1.5 s beats passes; the same line on one beat is too fast', () => {
  const group = voiceoverScript(ROOMS(true)).lines
  assert.equal(group[0].words, 12)
  assert.equal(group[0].length, 6)
  assert.equal(group[0].wpm, 120)
  assert.deepEqual(group[0].flags, [])
  assert.deepEqual(group[1].flags, ['runs on'], 'a beat in the group is not silent')
  const alone = voiceoverScript(ROOMS(false)).lines
  assert.equal(alone[0].wpm, 480)
  assert.deepEqual(alone[0].flags, ['too fast'])
  assert.deepEqual(alone[1].flags, ['silent'])
})

test('a pair is timed as one reading over both beats', () => {
  const short = voiceoverScript(pair(2)).lines
  const words = short[0].words + short[1].words
  assert.equal(short[0].wpm, Math.round((words * 60) / 4))
  assert.equal(short[1].wpm, short[0].wpm)
  assert.deepEqual(short[0].flags, ['too fast'])
  const long = voiceoverScript(pair(4)).lines
  assert.equal(long[0].wpm, Math.round((words * 60) / 8))
  assert.deepEqual(long[0].flags, [])
  assert.deepEqual(long[1].flags, [])
  // the script keeps one paragraph per line: the read is split at the paragraph
  assert.equal(voiceoverScript(pair(4)).text.split('\n\n').length, 2)
})

test('the estimate measures a run-on line against its group end', () => {
  const config = { preview: { voice: { wpm: 165 } }, audio: { lead: 0.25 } }
  const read = { fps: 30, beats: [{ durSec: 1.5 }, { durSec: 1.5 }, { durSec: 1.5 }, { durSec: 1.5 }] }
  const [e] = estimateVoice(ROOMS(true), read, { config })
  assert.equal(e.beatEnd, 6)
  assert.ok(e.end > 1.5 && e.end < 6)
  assert.equal(e.over, 0)
  const [alone] = estimateVoice(ROOMS(false), read, { config })
  assert.equal(alone.beatEnd, 1.5)
  assert.ok(alone.over > 0)
})
