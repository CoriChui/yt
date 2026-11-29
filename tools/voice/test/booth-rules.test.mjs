// The booth page's small rules (lib/booth-rules.mjs): each one was a mistake found while recording a real episode.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cutSoundOn, lineAt, playSpan, playbackAllowed } from '../lib/booth-rules.mjs'

const lines = [{ slotStart: 1, slotEnd: 3 }, { slotStart: 3.1, slotEnd: 5 }, { slotStart: 8, slotEnd: 9 }]

test('a line stays current 0.25 s past its slot, but a line that has started beats that grace', () => {
  assert.equal(lineAt(lines, 3.2), 1) // line 0's grace runs to 3.25, but line 1 started at 3.1
  assert.equal(lineAt(lines, 3.05), 0) // inside line 0's grace and line 1 has not started
  assert.equal(lineAt(lines, 2), 0)
  assert.equal(lineAt(lines, 5.2), 1)
  assert.equal(lineAt(lines, 6), 2) // in a pause: the next line is the current one
  assert.equal(lineAt(lines, 99), 2)
  assert.equal(lineAt(lines, 0), 0)
})

test("a line's take skips the previous line's tail and keeps its own over-run", () => {
  // the take runs on from the line before: a stretch 9.0 to 10.1 crosses the region start 10; most of it lies before the edge
  assert.deepEqual(playSpan([10, 14], [[9, 10.1]]), [10.15, 14])
  // a word read a little past the region end (13.9 to 14.8, most of it past the edge, stays whole)
  assert.deepEqual(playSpan([10, 14], [[12, 14.2]]), [10, 14.45])
  // a stretch mostly inside the region does not move it
  assert.deepEqual(playSpan([10, 14], [[9.9, 12]]), [10, 14])
  assert.deepEqual(playSpan([10, 14], []), [10, 14])
})

test('playback is muted while recording unless headphones are on', () => {
  assert.equal(playbackAllowed({ recording: true, headphones: false }), false)
  assert.equal(playbackAllowed({ recording: true }), false)
  assert.equal(playbackAllowed({ recording: true, headphones: true }), true)
  assert.equal(playbackAllowed({ recording: false, headphones: false }), true)
})

test("the cut's own sound switch mutes the video, and never unmutes it while recording without headphones", () => {
  assert.equal(cutSoundOn({ recording: false, headphones: false, cutSound: true }), true)
  assert.equal(cutSoundOn({ recording: false, headphones: false, cutSound: false }), false)
  assert.equal(cutSoundOn({ recording: true, headphones: true, cutSound: false }), false)
  assert.equal(cutSoundOn({ recording: true, headphones: false, cutSound: true }), false)
  assert.equal(cutSoundOn({ recording: true, headphones: true, cutSound: true }), true)
  assert.equal(cutSoundOn({ recording: false }), true) // the switch defaults to on
})
