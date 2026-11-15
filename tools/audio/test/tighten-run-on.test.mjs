// yt audio tighten with run-on lines: the pause after a line with voiceSpan is closed at its group's last beat, and the
// two halves of a pair are never pulled apart or together.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { tightenPlan } from '../lib/tighten.mjs'

const { config: defaults } = loadConfig(null)
const OPT = { lead: 0.25, tail: 0.3, config: defaults, motion: () => 0.1 }
const span = (beat, voice, from, to) => ({ beat, voice, from, to })

test('the pause after a line with voiceSpan is closed on the last beat of its group', () => {
  const cut = {
    name: 't',
    fps: 30,
    media: { S: '/m/s.mp4' },
    beats: [
      { label: 'Room 2', src: 'S', in: 0, dur: 2, voice: 'One two three.', voiceAt: 0.25, voiceSpan: 1 },
      { label: 'Room 3', src: 'S', in: 10, dur: 4 },
      { label: 'Next', src: 'S', in: 20, dur: 3, voice: 'Four five six.', voiceAt: 0.25 },
    ],
  }
  const plan = tightenPlan(cut, [span(1, 'One two three.', 0.5, 1.6), span(3, 'Four five six.', 3, 4.1)], OPT)
  assert.equal(plan.changes.length, 1)
  assert.equal(plan.changes[0].beat, 2)
  assert.equal(plan.changes[0].label, 'Room 3')
  assert.equal(plan.cut.beats[0].dur, 2, 'the voiced beat keeps its length')
  assert.equal(plan.cut.beats[1].dur, 1.2, 'the group end is trimmed down to minBeatSec')
})

test('the halves of a pair are never tightened between them', () => {
  const cut = {
    name: 't',
    fps: 30,
    media: { S: '/m/s.mp4' },
    beats: [
      { label: 'Sound', src: 'S', in: 0, dur: 6, voice: 'For sound, I asked,', voiceAt: 0.25 },
      { label: 'Screen', src: 'S', in: 10, dur: 6, voice: 'plus a test screen.', voiceContinues: true },
      { label: 'Next', src: 'S', in: 20, dur: 3, voice: 'Four five six.', voiceAt: 0.25 },
    ],
  }
  const plan = tightenPlan(cut, [span(1, 'For sound, I asked,', 0.5, 1.6), span(2, 'plus a test screen.', 3.5, 4.6), span(3, 'Four five six.', 7, 8.1)], OPT)
  assert.ok(plan.changes.every((c) => c.beat !== 1), JSON.stringify(plan.changes.map((c) => c.beat)))
  assert.ok(plan.skipped.every((c) => c.beat !== 1))
  // even with a join gap over the target pause, the sentence is left alone
  const wide = { ...defaults, audio: { ...defaults.audio, joinGapSec: 1.5 } }
  const loose = tightenPlan(cut, [span(1, 'For sound, I asked,', 0.5, 1.6), span(2, 'plus a test screen.', 3.5, 4.6), span(3, 'Four five six.', 7, 8.1)], { ...OPT, config: wide })
  assert.ok([...loose.changes, ...loose.skipped].every((c) => c.beat !== 1))
})
