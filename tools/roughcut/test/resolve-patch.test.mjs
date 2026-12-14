import assert from 'node:assert/strict'
import { test } from 'node:test'

import { selectionLine, selectUpdates, stateOf } from '../lib/resolve-patch.mjs'

const mk = (files, over = {}) => stateOf({
  timeline: 'T', project: 'p', fps: 30, width: 1920, height: 1080, audioFiles: ['v.wav', 'm.wav'],
  beats: files.map((f) => ({ file: f, inSec: 0, durFrames: 60 })), ...over,
})

test('no earlier import, --full: full', () => {
  assert.equal(selectUpdates(null, mk(['a'])).mode, 'full')
  assert.equal(selectUpdates(mk(['a']), mk(['a']), { full: true }).why, '--full')
})

test('same state: nothing to do', () => {
  assert.equal(selectUpdates(mk(['a', 'b']), mk(['a', 'b'])).mode, 'none')
})

test('one beat re-rendered: only that clip is patched, with its start frame', () => {
  const s = selectUpdates(mk(['a', 'b', 'c']), mk(['a', 'b2', 'c']))
  assert.equal(s.mode, 'patch')
  assert.deepEqual(s.changed, [2])
  assert.deepEqual(s.clips, [{ beat: 2, frame: 60, durFrames: 60, oldFile: 'b', newFile: 'b2' }])
})

test('length, count, in point, audio, format changes force a full import', () => {
  const prev = mk(['a', 'b'])
  assert.match(selectUpdates(prev, mk(['a', 'b'], { beats: [{ file: 'a', durFrames: 60 }, { file: 'b', durFrames: 75 }] })).why, /ripple/)
  assert.match(selectUpdates(prev, mk(['a'])).why, /beat count/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { beats: [{ file: 'a', durFrames: 60 }, { file: 'b', inSec: 2, durFrames: 60 }] })).why, /another part/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { audioFiles: ['v2.wav', 'm.wav'] })).why, /audio/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { fps: 60 })).why, /format/)
})

test('an old file shared with an unchanged beat is not swapped', () => {
  const s = selectUpdates(mk(['a', 'a']), mk(['a', 'a2']))
  assert.equal(s.mode, 'full')
  assert.match(s.why, /also played/)
})

test('two changed beats on one old file must agree', () => {
  assert.equal(selectUpdates(mk(['a', 'a']), mk(['x', 'x'])).mode, 'patch')
  assert.equal(selectUpdates(mk(['a', 'a']), mk(['x', 'y'])).mode, 'full')
})

test('audio order does not matter; lines say what happens', () => {
  assert.equal(mk(['a'], { audioFiles: ['m.wav', 'v.wav'] }).audio, mk(['a']).audio)
  assert.match(selectionLine(selectUpdates(mk(['a']), mk(['b']))), /swapped in the existing timeline/)
})
