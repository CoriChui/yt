// Line vs picture on a portrait cut: what the vertical render shows counts, not what the 16:9 source showed.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { linePicture } from '../lib/picture.mjs'

const { config } = loadConfig(null)
const cut = { width: 1080, height: 1920, fps: 30, media: { A: '/m/a.mp4' }, beats: [{ label: 'Win', src: 'A', in: 0, dur: 3, frame: { mode: 'follow' }, verify: ['47 seconds'], voice: 'It took 47 seconds.' }] }

test('a number the 16:9 source showed but the vertical crop cut out fails on a portrait cut', () => {
  assert.equal(linePicture(cut, { config, ocrByBeat: { 1: '47 seconds' } }).length, 0)
  assert.match(linePicture(cut, { config, ocrByBeat: { 1: 'seconds' }, portrait: true }).join('\n'), /said but not on screen: 47/)
  assert.deepEqual(linePicture(cut, { config, ocrByBeat: { 1: 'took 47 seconds' }, portrait: true }), [])
  // numbersShown still counts: the owner says the picture shows it
  assert.deepEqual(linePicture({ ...cut, beats: [{ ...cut.beats[0], numbersShown: ['47'] }] }, { config, ocrByBeat: { 1: 'tests' }, portrait: true }), [])
})

test('no vertical render is an error with the fix', () => {
  assert.deepEqual(linePicture(cut, { config, ocrByBeat: { 1: null }, portrait: true }), ['beat 1 "Win" at 0:00.0 (source A 0:00): no vertical render to check the line against; run yt cut focus'])
})
