// yt audio retime slows a beat that is one slice of a continuous recording instead of extending it (extending would play
// the next beat's opening again, which QA rejects as replayed footage), down to audio.fit.minSpeed.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { replayedRanges } from '../../roughcut/lib/qa-replay.mjs'
import { beatFrames } from '../../roughcut/lib/timeline.mjs'
import { retimePlan, speedForFrames, voiceSpans } from '../lib/retime.mjs'

const { config: defaults } = loadConfig(null)
const clone = (x) => JSON.parse(JSON.stringify(x))
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))

// Ring plays A 10 to 12.5 (75 frames) and Pause goes on from 12.5. Ring's line needs 0.25 + 2.7 + 0.3 s = 98 frames.
const CUT = {
  name: 'Slow test',
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Card', placeholder: 1 },
    { label: 'Ring', src: 'A', in: 10, dur: 2.5, voice: 'When it reaches zero, it rings loudly.' },
    { label: 'Pause', src: 'A', in: 12.5, dur: 3, voice: 'Then a pause key.' },
    { label: 'End', placeholder: 2 },
  ],
}
const WORDS = [...say('It counts down.', 0.5), ...say('When it reaches zero, it rings loudly.', 3), ...say('Then a pause key.', 6.2)]
const PARAS = CUT.beats.filter((b) => b.voice).map((b) => b.voice)
const spans = (cut = CUT) => voiceSpans(WORDS, PARAS, cut.beats)
const withFit = (minSpeed) => ({ ...clone(defaults), audio: { ...clone(defaults.audio), fit: { ...defaults.audio.fit, minSpeed } } })
const OPT = (config = defaults) => ({ lead: 0.25, tail: 0.3, config })
const clips = (cut) => readCut(cut, { config: defaults }).beats.map((b, i) => ({ n: i + 1, src: b.src, inSec: b.inSec, durSec: b.durSec, speed: b.speed }))

test('the settings are in config with a why that says minSpeed 1 turns the slow-down off', () => {
  assert.equal(defaults.audio.fit.minSpeed, 0.75)
  assert.match(defaults.audio.fit.why.minSpeed, /1 turns the slow-down off/)
  for (const k of ['targetPauseSec', 'keepSec', 'minBeatSec', 'maxSpeed', 'motionThreshold']) assert.ok(defaults.audio.tighten.why[k], k)
})

test('a joined slice slows instead of extending: whole frames, same source range, no replayed footage', () => {
  const plan = retimePlan(clone(CUT), spans(), OPT())
  const ring = plan.cut.beats[2]
  assert.equal(ring.dur, 2.5, 'its source range stays the same')
  assert.equal(ring.speed, 0.7653)
  assert.deepEqual(ring.speedBy, { by: 'retime', speed: 0.7653 })
  assert.equal(beatFrames(readCut(plan.cut, { config: defaults }).beats[2], 30), 98)
  assert.equal(plan.beats.find((b) => b.beat === 3).slowed, true)
  assert.equal(plan.beats.find((b) => b.beat === 3).addFrames, 23)
  assert.deepEqual(replayedRanges(clips(plan.cut), 0.3), [])
  assert.match(plan.report, /plays slower instead of longer: speed 1 -> 0.7653 \(\+23 frames/)
  assert.match(plan.report, /the cut grows from/)
  // the voice line of the next beat is untouched
  assert.equal(plan.cut.beats[3].speed, undefined)
  // run again on the written cut: nothing more to do
  assert.equal(retimePlan(plan.cut, spans(plan.cut), OPT()).changed, false)
})

test('the slowing moves the sound cues after it by the frames it added', () => {
  const lib = mkdtempSync(join(tmpdir(), 'yt-slow-sfx-'))
  for (const f of ['a.wav', 'b.wav']) writeFileSync(join(lib, f), '')
  const config = { ...clone(defaults), audio: { ...clone(defaults.audio), sfx: { ...defaults.audio.sfx, dir: lib } } }
  const cut = { ...clone(CUT), sfx: [{ at: 1, file: 'a.wav' }, { at: 7, file: 'b.wav' }] }
  const plan = retimePlan(cut, spans(cut), OPT(config))
  assert.deepEqual(plan.cut.sfx.map((c) => c.at), [1, Math.round((7 + 23 / 30) * 1000) / 1000])
  assert.deepEqual(plan.cues.map((c) => c.beat), [4])
})

test('minSpeed 1 turns the slow-down off: the beat extends and QA would see replayed footage', () => {
  const plan = retimePlan(clone(CUT), spans(), OPT(withFit(1)))
  assert.equal(plan.cut.beats[2].speed, undefined)
  assert.equal(plan.cut.beats[2].speedBy, undefined)
  assert.ok(plan.cut.beats[2].dur > 2.5)
  assert.ok(replayedRanges(clips(plan.cut), 0.3).length > 0)
})

test('a slow-down past minSpeed is reported as needing a hold or a shorter line, and the beat is left as it is', () => {
  const plan = retimePlan(clone(CUT), spans(), OPT(withFit(0.8)))
  const b = plan.beats.find((x) => x.beat === 3)
  assert.equal(b.short, true)
  assert.equal(plan.cut.beats[2].dur, 2.5)
  assert.equal(plan.cut.beats[2].speed, undefined)
  assert.equal(plan.cut.beats[2].voiceAt, 0.25, 'the lead is still set')
  assert.match(plan.report, /beat 3 "Ring".*speed 0\.77, under the minimum 0\.8 \(audio\.fit\.minSpeed\): needs a hold or a shorter line/)
})

test('a beat marked ownSound is never slowed', () => {
  const cut = clone(CUT)
  cut.beats[2].ownSound = true
  const plan = retimePlan(cut, spans(cut), OPT())
  assert.equal(plan.cut.beats[2].speed, undefined)
  assert.equal(plan.cut.beats[2].speedBy, undefined)
})

test('a beat that is not a slice of one recording still extends, as before', () => {
  const cut = clone(CUT)
  cut.beats[3].in = 30
  const plan = retimePlan(cut, spans(cut), OPT())
  assert.equal(plan.cut.beats[2].speed, undefined)
  assert.ok(plan.cut.beats[2].dur > 2.5)
})

test('speedForFrames gives the speed at which the source takes exactly that many whole frames', () => {
  for (const [dur, fps, frames] of [[2.5, 30, 98], [3, 60, 211], [7.3333, 24, 190]]) {
    const s = speedForFrames(dur, fps, frames)
    assert.equal(beatFrames({ durSec: dur, speed: s }, fps), frames, `${dur} s at ${fps} fps in ${frames} frames`)
  }
})
