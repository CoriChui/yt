// The fingerprint and run-on voice lines: adding, changing or removing voiceSpan or voiceContinues makes that beat's approval
// stale, and only that beat's; voiceContinues: false is the same as no field.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { beatHashes } from '../lib/cut-hash.mjs'

const CUT = {
  name: 't',
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Room 2', src: 'A', in: 0, dur: 1.5, voice: 'Then I got through.' },
    { label: 'Room 3', src: 'A', in: 2, dur: 1.5 },
    { label: 'Sound', src: 'A', in: 4, dur: 2, voice: 'For sound, I asked,' },
    { label: 'Screen', placeholder: 2, voice: 'plus a test screen.' },
  ],
}
const edit = (fn) => {
  const c = structuredClone(CUT)
  fn(c)
  return c
}
const changed = (a, b) => beatHashes(a).map((h, i) => (h === beatHashes(b)[i] ? null : i + 1)).filter(Boolean)

test('voiceSpan added, changed or removed changes that beat only', () => {
  const one = edit((c) => { c.beats[0].voiceSpan = 1 })
  assert.deepEqual(changed(CUT, one), [1])
  assert.deepEqual(changed(one, edit((c) => { c.beats[0].voiceSpan = 2 })), [1])
  assert.deepEqual(changed(one, CUT), [1])
})

test('voiceContinues added or removed changes that beat only, a placeholder too', () => {
  assert.deepEqual(changed(CUT, edit((c) => { c.beats[3].voiceContinues = true })), [4])
  assert.deepEqual(changed(edit((c) => { c.beats[3].voiceContinues = true }), CUT), [4])
  assert.deepEqual(changed(CUT, edit((c) => { c.beats[2].voiceContinues = true })), [3])
})

test('voiceContinues: false is the same as no field', () => {
  assert.deepEqual(changed(CUT, edit((c) => { c.beats[3].voiceContinues = false })), [])
})
