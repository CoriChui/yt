import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import {
  laneLayout, timeToX, xToTime, beatAt, beatAtX, stepBeat, videoToTimeline, timelineToVideo, navSource,
} from '../lib/timeline-nav.mjs'
import { buildTimeline } from '../lib/timeline.mjs'
import { loadFixtureCut, syntheticCut } from './helpers.mjs'

const loaded = loadConfig(null).config
const config = { ...loaded, paths: { ...loaded.paths, output: mkdtempSync(join(tmpdir(), 'tln-')) } }
const OPTS = { pagePx: 1100, minBlockPx: 6 }
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`)

function beatsOf(cut) {
  const tl = buildTimeline(cut, { config, file: '/nowhere/cut.json', root: null })
  return { beats: tl.beats.map((b) => ({ start: b.start, end: b.end })), total: tl.totalSec }
}

function checkLane(beats, total) {
  const lay = laneLayout(beats, OPTS)
  assert.equal(lay.blocks.length, beats.length)
  let edge = 0
  for (const k of lay.blocks) {
    assert.ok(k.w >= OPTS.minBlockPx - 1e-9)
    near(k.x, edge)
    edge = k.x + k.w
  }
  near(lay.widthPx, edge)
  for (let t = 0; t <= total; t += total / 97) {
    const x = timeToX(lay, beats, t)
    near(xToTime(lay, beats, x), t)
    assert.ok(x >= 0 && x <= lay.widthPx)
  }
  return lay
}

test('12-beat fixture: round trip, monotonic, no overlap', () => {
  const { beats, total } = beatsOf(loadFixtureCut())
  checkLane(beats, total)
})

test('80-beat cut: blocks monotonic, round trip, lane fills the page', () => {
  const { beats, total } = beatsOf(syntheticCut(80, 900))
  const lay = checkLane(beats, total)
  near(lay.widthPx, 1100)
})

test('80 beats with many thin ones: the minimum forces the lane wider than the page', () => {
  const cut = syntheticCut(80, 900)
  cut.beats.forEach((b, i) => { b.placeholder = i % 2 ? 0.2 : 20 })
  const { beats, total } = beatsOf(cut)
  const lay = checkLane(beats, total)
  assert.ok(lay.widthPx > 1100)
})

test('zero-second and tiny beats: minimum width, monotonic x, a click selects them', () => {
  const beats = [
    { start: 0, end: 10 }, { start: 10, end: 10 }, { start: 10, end: 10.01 },
    { start: 10.01, end: 20 },
  ]
  const lay = laneLayout(beats, OPTS)
  assert.equal(lay.blocks[1].w, 6)
  assert.equal(lay.blocks[2].w, 6)
  for (let i = 1; i < 4; i++) assert.ok(lay.blocks[i].x > lay.blocks[i - 1].x)
  for (let i = 0; i < 4; i++) {
    const k = lay.blocks[i]
    assert.equal(beatAtX(lay, k.x + k.w / 2), i)
    assert.equal(beatAtX(lay, k.x), i)
  }
  // the playhead inside a thin block maps back to the same beat
  assert.equal(beatAtX(lay, timeToX(lay, beats, 10.005)), 2)
  // nothing turns into NaN on a zero-second block
  for (let x = 0; x <= lay.widthPx; x += 3) assert.ok(Number.isFinite(xToTime(lay, beats, x)))
  assert.ok(Number.isFinite(timeToX(lay, beats, 10)))
})

test('playhead and click agree on the beat for every beat of an 80-beat cut', () => {
  const { beats } = beatsOf(syntheticCut(80, 900))
  const lay = laneLayout(beats, OPTS)
  beats.forEach((b, i) => {
    assert.equal(beatAtX(lay, timeToX(lay, beats, (b.start + b.end) / 2)), i)
    const mid = lay.blocks[i].x + lay.blocks[i].w / 2
    assert.equal(beatAt(beats, xToTime(lay, beats, mid)), i)
  })
})

test('clamps and empty input', () => {
  const beats = [{ start: 0, end: 4 }, { start: 4, end: 8 }]
  const lay = laneLayout(beats, OPTS)
  assert.equal(timeToX(lay, beats, -5), 0)
  near(timeToX(lay, beats, 99), lay.widthPx)
  assert.equal(xToTime(lay, beats, -50), 0)
  assert.equal(xToTime(lay, beats, 1e9), 8)
  assert.equal(beatAt(beats, -1), 0)
  assert.equal(beatAt(beats, 99), 1)
  assert.equal(beatAt(beats, 4), 1)
  const none = laneLayout([], OPTS)
  assert.equal(none.widthPx, 0)
  assert.equal(timeToX(none, [], 3), 0)
  assert.equal(xToTime(none, [], 3), 0)
})

test('stepBeat clamps at both ends', () => {
  assert.equal(stepBeat(0, -1, 5), 0)
  assert.equal(stepBeat(4, 1, 5), 4)
  assert.equal(stepBeat(2, 1, 5), 3)
  assert.equal(stepBeat(2, -1, 5), 1)
  assert.equal(stepBeat(0, 1, 1), 0)
})

test('videoToTimeline does not drift over 36 beats with a frame of rounding each', () => {
  const frame = 1 / 30
  let start = 0
  let prev = 0
  const draft = []
  for (let i = 0; i < 36; i++) {
    const len = 2 + (i % 5) * 0.37
    draft.push({ start, end: start + len, previewStart: prev, previewLen: len + frame })
    start += len
    prev += len + frame
  }
  for (const b of draft) {
    assert.ok(Math.abs(videoToTimeline(draft, b.previewStart + 0.5) - (b.start + 0.5)) < frame)
  }
  const last = draft[35]
  assert.ok(Math.abs(videoToTimeline(draft, last.previewStart + last.previewLen) - last.end) < frame)
  assert.equal(videoToTimeline(draft, -1), 0)
  assert.equal(videoToTimeline(draft, 1e6), last.end)
})

test('navSource run through new Function gives the same answers as the direct calls', () => {
  const api = new Function(
    `${navSource()}\nreturn { laneLayout, beatAt, beatAtX, timeToX, xToTime, stepBeat, videoToTimeline }`,
  )()
  const { beats } = beatsOf(syntheticCut(80, 900))
  const lay = laneLayout(beats, OPTS)
  assert.deepEqual(api.laneLayout(beats, OPTS), lay)
  const draft = beats.map((b, i) => ({ ...b, previewStart: i * 11.3, previewLen: 11.3 }))
  for (let s = 0; s < 20; s++) {
    const t = ((s * 47.3) % 950) - 20
    const x = ((s * 131.7) % 1700) - 30
    const i = s % 80
    const d = s % 2 ? 1 : -1
    assert.equal(api.beatAt(beats, t), beatAt(beats, t))
    assert.equal(api.beatAtX(lay, x), beatAtX(lay, x))
    assert.equal(api.timeToX(lay, beats, t), timeToX(lay, beats, t))
    assert.equal(api.xToTime(lay, beats, x), xToTime(lay, beats, x))
    assert.equal(api.stepBeat(i, d, 80), stepBeat(i, d, 80))
    assert.equal(api.videoToTimeline(draft, t), videoToTimeline(draft, t))
  }
})

test('videoToTimeline answers 0 for an empty draft instead of throwing', () => {
  assert.equal(videoToTimeline([], 3), 0)
  assert.equal(videoToTimeline([], -1), 0)
})

test('timelineToVideo maps a timeline time into its part, and survives a draft shorter than the beats', () => {
  const beats = [{ start: 0, end: 4 }, { start: 4, end: 6 }, { start: 6, end: 9 }]
  const draft = [{ start: 0, end: 4, previewStart: 0, previewLen: 4 }, { start: 4, end: 6, previewStart: 4, previewLen: 2 }]
  assert.equal(timelineToVideo(draft, beats, 1), 1)
  assert.equal(timelineToVideo(draft, beats, 5), 5)
  // a time past the end of the draft's parts clamps to the last part
  assert.equal(timelineToVideo(draft, beats, 8), 6)
  assert.equal(timelineToVideo([], beats, 8), 0)
  const api = new Function(`${navSource()}\nreturn { timelineToVideo }`)()
  assert.equal(api.timelineToVideo(draft, beats, 8), 6)
})
