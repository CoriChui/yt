// The voice pieces of run-on lines: a pair (voiceContinues) sounds like one sentence, its second half audio.joinGapSec after
// the first half's last word, and a line that runs on over its group is not named as running past its beat.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { overrunWarnings } from '../../roughcut/lib/voice-mix.mjs'
import { retimePlan, voicePieces } from '../lib/retime.mjs'

const { config: defaults } = loadConfig(null)
const FPS = 30
const span = (beat, voice, from, to) => ({ beat, voice, from, to })
const FIRST = 'For sound, I asked for things the NES could actually play,'
const SECOND = 'plus a test screen so I could hear every one of them.'
const PAIR = {
  name: 'Pair',
  fps: FPS,
  media: { A: '/m/a.mp4', B: '/m/b.mp4' },
  beats: [
    { label: 'Sound', src: 'A', in: 0, dur: 2, voice: FIRST },
    { label: 'Test screen', src: 'B', in: 0, dur: 2, voice: SECOND, voiceContinues: true },
  ],
}
// read with a 0.8 s pause between the halves
const SPANS = [span(1, FIRST, 0.5, 3.5), span(2, SECOND, 4.3, 7.3)]
const OPT = { lead: 0.25, tail: 0.3 }

function pieces(spans = SPANS, opt = OPT) {
  const cut = retimePlan(structuredClone(PAIR), spans, { ...OPT, config: defaults }).cut
  return voicePieces(cut, readCut(cut, { config: defaults }), spans, opt)
}

test('the config has audio.joinGapSec 0.1 with its why', () => {
  assert.equal(defaults.audio.joinGapSec, 0.1)
  assert.match(defaults.audio.why.joinGapSec, /comma/)
})

test('a pair: no tail air after the first half, the second half 0.1 s after its last word', () => {
  const [a, b] = pieces()
  assert.equal(a.srcFrame + a.durFrames, Math.round(a.to * FPS), 'the first half ends at its last word')
  assert.ok(Math.abs(b.toTimeline(b.from) - a.toTimeline(a.to) - 0.1) <= 1 / FPS, `${b.toTimeline(b.from) - a.toTimeline(a.to)}`)
  assert.ok(Math.abs((b.from * FPS - b.srcFrame) / FPS - 0.1) <= 1 / FPS, 'its air before the first word is the gap, not the lead')
  assert.ok(b.startFrame >= a.startFrame + a.durFrames, 'the halves never play at once')
  // the 0.8 s pause in the reading is gone
  assert.ok(b.toTimeline(b.from) - a.toTimeline(a.to) < 0.2)
})

test('the gap follows audio.joinGapSec', () => {
  const [a, b] = pieces(SPANS, { ...OPT, joinGap: 0.2 })
  assert.ok(Math.abs(b.toTimeline(b.from) - a.toTimeline(a.to) - 0.2) <= 1 / FPS)
})

test('a pair whose first half was never heard places the second half as today', () => {
  const spans = [span(1, FIRST, null, null), SPANS[1]]
  const [b] = voicePieces(PAIR, readCut(PAIR, { config: defaults }), spans, OPT)
  assert.ok(Math.abs(b.toTimeline(b.from) - (2 + 0.25)) <= 1 / FPS)
  assert.equal(b.srcFrame, Math.round((4.3 - 0.25) * FPS))
})

test('a pair whose second half was never heard keeps the tail on the first', () => {
  const [a] = voicePieces(PAIR, readCut(PAIR, { config: defaults }), [SPANS[0], span(2, SECOND, null, null)], OPT)
  assert.equal(a.srcFrame + a.durFrames, Math.round((3.5 + 0.3) * FPS))
})

const TWELVE = 'Then I got through rooms two and three and made it out.'
const ROOMS = (spanned) => ({
  name: 'Rooms',
  fps: FPS,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Room 2', src: 'A', in: 0, dur: 1.5, voice: TWELVE, voiceAt: 0.25, ...(spanned ? { voiceSpan: 3 } : {}) },
    { label: 'Room 3', src: 'A', in: 10, dur: 1.5 },
    { label: 'Room 4', src: 'A', in: 20, dur: 1.5 },
    { label: 'Room 5', src: 'A', in: 30, dur: 1.5 },
  ],
})

test('a line that runs on over its group is not named as running past its beat', () => {
  const line = [span(1, TWELVE, 1, 5.5)]
  const warn = (cut) => {
    const read = readCut(cut, { config: defaults })
    return overrunWarnings(voicePieces(cut, read, line, OPT), cut, read)
  }
  assert.deepEqual(warn(ROOMS(true)), [])
  assert.match(warn(ROOMS(false)).join('\n'), /beat 1 at 0:00\.0: its line runs 3\.\d s past the beat/)
})
