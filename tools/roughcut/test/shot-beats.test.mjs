// shotsByBeat: a shot names its beat by number or label; a shot with no beat is found by its output file (the beat's media path).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { beatHashes } from '../lib/cut-hash.mjs'
import { shotsByBeat } from '../lib/shot-beats.mjs'

const cut = {
  media: { A: '/m/rec.mov', G: '/out/motion/tries.mp4', H: '~/out/motion/other.draft.mp4' },
  beats: [
    { label: 'Open', src: 'A', in: 0, dur: 2 },
    { label: 'Tries', src: 'G', in: 0, dur: 4, type: 'graphic', evidence: 'render' },
    { label: 'Other', src: 'H', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
  ],
}
const lines = { name: 'tries', composition: 'Lines', props: { seconds: 4, lines: [{ text: 'a' }] } }

test('a shot with no beat is linked to the beat whose media is its output file, final or draft; one with a beat keeps that beat', () => {
  assert.deepEqual([...shotsByBeat([lines], cut.beats, cut.media).keys()], [2])
  assert.deepEqual([...shotsByBeat([{ name: 'other' }], cut.beats, cut.media).keys()], [3], 'the draft file name counts too')
  assert.deepEqual([...shotsByBeat([{ ...lines, beat: 1 }], cut.beats, cut.media).keys()], [1], 'a named beat wins')
  assert.deepEqual([...shotsByBeat([lines], cut.beats).keys()], [], 'without the media nothing is guessed')
  assert.deepEqual([...shotsByBeat([{ name: 'nothing' }], cut.beats, cut.media).keys()], [])
})

test('a shot with no beat that renders to a graphic beat enters its fingerprint: an engine change makes the beat stale', () => {
  const hf = beatHashes(cut, { motion: { shots: [lines] } })
  const remotion = beatHashes(cut, { motion: { shots: [{ ...lines, engine: 'remotion' }] } })
  const none = beatHashes(cut, { motion: null })
  assert.notEqual(hf[1], none[1], 'the shot counts')
  assert.notEqual(hf[1], remotion[1], 'its engine counts')
  assert.equal(hf[0], remotion[0])
  assert.equal(hf[2], remotion[2])
  const props = beatHashes(cut, { motion: { shots: [{ ...lines, props: { ...lines.props, seconds: 5 } }] } })
  assert.notEqual(props[1], hf[1], 'its props count')
})
