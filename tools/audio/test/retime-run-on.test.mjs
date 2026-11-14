// Run-on voice lines in retime and the voice pieces: a line with voiceSpan is fitted over its whole group (a growth shared
// by its beats, or one slow-down for all of them), and a pair (voiceContinues) is fitted and placed as one sentence.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { replayedRanges } from '../../roughcut/lib/qa-replay.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { retimePlan, voicePieces } from '../lib/retime.mjs'

const { config: defaults } = loadConfig(null)
const OPT = { lead: 0.25, tail: 0.3, config: defaults }
const TWELVE = 'Then I got through rooms two and three and made it out.'
const frames = (cut) => timelineStarts(readCut(cut, { config: defaults })).map((s) => s.endFrame - s.startFrame)
const span = (beat, voice, from, to) => ({ beat, voice, from, to })

// four 1 s shots from four recordings, the line over all of them
const ROOMS = {
  name: 'Rooms',
  fps: 30,
  media: { A: '/m/a.mp4', B: '/m/b.mp4', C: '/m/c.mp4', D: '/m/d.mp4' },
  beats: [
    { label: 'Room 2', src: 'A', in: 0, dur: 1, voice: TWELVE, voiceSpan: 3 },
    { label: 'Room 3', src: 'B', in: 0, dur: 1 },
    { label: 'Room 4', src: 'C', in: 0, dur: 1 },
    { label: 'Room 5', src: 'D', in: 0, dur: 1 },
  ],
}
// the line takes 5.25 s: 0.25 + 5.25 + 0.3 = 5.8 s = 174 frames against 120
const ROOM_SPAN = [span(1, TWELVE, 1, 6.25)]

test('a group grows by its need, shared across its beats in proportion to their length', () => {
  const plan = retimePlan(structuredClone(ROOMS), ROOM_SPAN, OPT)
  assert.deepEqual(frames(plan.cut), [44, 44, 43, 43], '54 extra frames: 13.5 each, the two left over to the first beats')
  assert.equal(plan.cut.beats[0].voiceAt, 0.25)
  for (const b of plan.cut.beats.slice(1)) assert.equal(b.voiceAt, undefined, 'a beat in the group gets no voiceAt')
  const head = plan.beats.find((b) => b.beat === 1)
  assert.equal(head.needFrames, 174)
  assert.deepEqual(head.reading, [1, 2, 3, 4])
  assert.deepEqual(plan.beats.map((b) => [b.beat, b.addFrames]), [[1, 14], [2, 14], [3, 13], [4, 13]])
  assert.equal(plan.beats.find((b) => b.beat === 3).line, 1)
  assert.match(plan.report, /beats 1 to 4 .*need 5\.80 s, the 4 beats are 4\.00 s: \+54 frames shared/)
  // the same line on one beat would have grown that beat alone
  const alone = structuredClone(ROOMS)
  delete alone.beats[0].voiceSpan
  assert.deepEqual(frames(retimePlan(alone, ROOM_SPAN, OPT).cut), [174, 30, 30, 30])
})

test('running retime again on its own result changes nothing', () => {
  const plan = retimePlan(structuredClone(ROOMS), ROOM_SPAN, OPT)
  assert.equal(retimePlan(plan.cut, ROOM_SPAN, OPT).changed, false)
})

test('each beat of the group is capped by its own source, and the shortfall is named', () => {
  const plan = retimePlan(structuredClone(ROOMS), ROOM_SPAN, { ...OPT, sourceLen: { B: 1.2 } })
  assert.deepEqual(frames(plan.cut), [44, 36, 43, 43])
  assert.equal(plan.beats.find((b) => b.beat === 2).heldFrames, 8)
  assert.match(plan.report, /source B ends at 1\.2 s: 8 frames short/)
})

test('a placeholder in the group grows with the others', () => {
  const cut = structuredClone(ROOMS)
  cut.beats[1] = { label: 'Room 3', placeholder: 1 }
  const plan = retimePlan(cut, ROOM_SPAN, OPT)
  assert.deepEqual(frames(plan.cut), [44, 44, 43, 43])
  assert.equal(plan.cut.beats[1].placeholder, 1.4667)
})

// four 1.5 s slices of one recording: growing a slice would replay the opening of the next
const SLICES = {
  name: 'Slices',
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Room 2', src: 'A', in: 0, dur: 1.5, voice: TWELVE, voiceSpan: 3 },
    { label: 'Room 3', src: 'A', in: 1.5, dur: 1.5 },
    { label: 'Room 4', src: 'A', in: 3, dur: 1.5 },
    { label: 'Room 5', src: 'A', in: 4.5, dur: 1.5 },
  ],
}

test('slices of one recording are slowed by one shared speed, within minSpeed', () => {
  // 0.25 + 6.9 + 0.3 = 7.45 s = 224 frames against 180
  const plan = retimePlan(structuredClone(SLICES), [span(1, TWELVE, 1, 7.9)], OPT)
  assert.deepEqual(frames(plan.cut), [56, 56, 56, 56])
  const speeds = plan.cut.beats.map((b) => b.speed)
  for (const s of speeds) assert.ok(Math.abs(s - speeds[0]) < 0.001, `${speeds}`)
  assert.ok(speeds[0] >= 0.75)
  assert.deepEqual(plan.cut.beats.map((b) => b.speedBy?.by), ['retime', 'retime', 'retime', 'retime'])
  assert.deepEqual(plan.cut.beats.map((b) => b.dur), [1.5, 1.5, 1.5, 1.5], 'the source ranges stay the same')
  const clips = readCut(plan.cut, { config: defaults }).beats.map((b, i) => ({ n: i + 1, src: b.src, inSec: b.inSec, durSec: b.durSec, speed: b.speed }))
  assert.deepEqual(replayedRanges(clips, 0.3), [])
  assert.match(plan.report, /play slower instead of longer: speed 0\.8035 on every beat \(\+44 frames shared/)
  assert.equal(retimePlan(plan.cut, [span(1, TWELVE, 1, 7.9)], OPT).changed, false)
})

test('a slow-down under minSpeed changes nothing but voiceAt and asks for a hold or a shorter line', () => {
  const plan = retimePlan(structuredClone(SLICES), [span(1, TWELVE, 1, 10.1)], OPT)
  assert.deepEqual(frames(plan.cut), [45, 45, 45, 45])
  assert.equal(plan.cut.beats[0].voiceAt, 0.25)
  assert.equal(plan.cut.beats[0].speed, undefined)
  assert.equal(plan.beats.find((b) => b.beat === 1).short, true)
  assert.match(plan.report, /under the minimum 0\.75 \(audio\.fit\.minSpeed\): needs a hold or a shorter line/)
})

test('a slice group with a placeholder in it grows instead of slowing', () => {
  const cut = structuredClone(SLICES)
  cut.beats[3] = { label: 'Room 5', placeholder: 1.5 }
  const plan = retimePlan(cut, [span(1, TWELVE, 1, 7.9)], OPT)
  assert.equal(plan.cut.beats[0].speed, undefined)
  assert.equal(frames(plan.cut).reduce((a, b) => a + b, 0), 224)
})

const FIRST = 'For sound, I asked for things the NES could actually play,'
const SECOND = 'plus a test screen so I could hear every one of them.'
const PAIR = {
  name: 'Pair',
  fps: 30,
  media: { A: '/m/a.mp4', B: '/m/b.mp4' },
  beats: [
    { label: 'Sound', src: 'A', in: 0, dur: 2, voice: FIRST },
    { label: 'Test screen', src: 'B', in: 0, dur: 2, voice: SECOND, voiceContinues: true },
  ],
}
const PAIR_SPANS = [span(1, FIRST, 0.5, 3.5), span(2, SECOND, 4.3, 7.3)]

test('a pair is fitted as one reading: one need, the join counted as audio.joinGapSec', () => {
  // 0.25 + 3 + 0.1 + 3 + 0.3 = 6.65 s = 200 frames against 120
  const plan = retimePlan(structuredClone(PAIR), PAIR_SPANS, OPT)
  assert.deepEqual(frames(plan.cut), [100, 100])
  assert.equal(plan.cut.beats[0].voiceAt, 0.25)
  assert.equal(plan.cut.beats[1].voiceAt, undefined, 'the second half follows the first, not its beat start')
  assert.equal(plan.beats.find((b) => b.beat === 1).needFrames, 200)
  assert.equal(retimePlan(plan.cut, PAIR_SPANS, OPT).changed, false)
})

test('a pair whose second half was never heard fits the first half alone', () => {
  const plan = retimePlan(structuredClone(PAIR), [PAIR_SPANS[0], span(2, SECOND, null, null)], OPT)
  // 0.25 + 3 + 0.3 = 3.55 s = 107 frames, on beat 1 only
  assert.deepEqual(frames(plan.cut), [107, 60])
  assert.match(plan.report, /beat 2 "Test screen".*not heard/)
})
