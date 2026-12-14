// recording-* and camera-kick rules (lib/qa-jerk.mjs), on made-up fixtures.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_QA } from '../lib/qa-config.mjs'
import { affineStep, checkRecordingJoins, detectKicks, kickSeries, recordingOf } from '../lib/qa-jerk.mjs'
import { RULES } from '../lib/qa-waivers.mjs'

const media = { A: '/r/a.mp4', Ap: '/r/a.mp4', B: '/r/b.mp4', X1: '/e/x1.mov', X2: '/e/x2.mov' }
const excerpts = { X1: { of: 'A', at: 100 }, X2: { of: 'A', at: 110 } }
const clip = (n, src, inSec, durSec, extra = {}) => ({ n, kind: 'clip', src, inSec, durSec, speed: 1, start: n * 3, ...extra })
const rules = (r) => r.map((f) => [f.beat, f.rule])

test('thresholds are in config and the rules are waivable names', () => {
  assert.equal(DEFAULT_QA.jerk.skipSec, 1.5)
  for (const r of ['recording-rewind', 'recording-skip', 'recording-flash', 'recording-cut-edge', 'camera-kick', 'camera-bounce']) assert.ok(RULES.includes(r), r)
})

test('two keys on one file are one recording; an excerpt maps to its parent plus its offset', () => {
  assert.equal(recordingOf('A', media).rec, recordingOf('Ap', media).rec)
  assert.deepEqual(recordingOf('X1', media, excerpts), { rec: '/r/a.mp4', off: 100 })
})

test('a rewind inside one recording is an error on the later beat', () => {
  const r = checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'A', 13, 3)], { media })
  assert.deepEqual(rules(r), [[2, 'recording-rewind']])
  assert.equal(r[0].severity, 'error')
  assert.match(r[0].evidence, /jumps back/)
})

test('a small forward skip is an error; a continuous join and a big skip are not', () => {
  assert.deepEqual(rules(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'A', 14.8, 3)], { media })), [[2, 'recording-skip']])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'A', 14, 3)], { media }), [])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'A', 30, 3)], { media }), [])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'B', 10.5, 3)], { media }), [])
})

test('the rewind is found through excerpt clips and through two keys on one file', () => {
  // X1 covers recording 100..; X2 starts at 110, so X2 inSec 0 is 110 s of A
  assert.deepEqual(rules(checkRecordingJoins([clip(1, 'X1', 8, 4), clip(2, 'X2', 0, 3)], { media, excerpts })), [[2, 'recording-rewind']])
  assert.deepEqual(rules(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'Ap', 12, 3)], { media })), [[2, 'recording-rewind']])
})

test('a refrain beat is let through', () => {
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'A', 12, 3, { refrain: true })], { media }), [])
})

test('a footage beat under a second between two beats of one recording is an A-B-A flash', () => {
  const beats = [clip(1, 'A', 10, 4), clip(2, 'B', 5, 0.6), clip(3, 'A', 14, 3)]
  assert.deepEqual(rules(checkRecordingJoins(beats, { media })), [[2, 'recording-flash']])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'B', 5, 2), clip(3, 'A', 14, 3)], { media }), [], 'long enough')
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 10, 4), clip(2, 'B', 5, 0.6), clip(3, 'B', 9, 3)], { media }), [], 'neighbours are not one recording')
})

test('a window that starts right after a camera cut in its source is flagged', () => {
  const cuts = { '/r/a.mp4': [20] }
  assert.deepEqual(rules(checkRecordingJoins([clip(1, 'A', 20.1, 3)], { media, sourceCuts: cuts })), [[1, 'recording-cut-edge']])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 20.5, 3)], { media, sourceCuts: cuts }), [])
  assert.deepEqual(checkRecordingJoins([clip(1, 'A', 19.9, 3)], { media, sourceCuts: cuts }), [])
})

const steady = (n, t0 = 1) => Array.from({ length: n }, (_, i) => ({ t: t0 + i / 30, s: 1, dx: 0, dy: 0 }))

test('a smooth run of 3 or more frames over the zoom limit is a kick; a sign flip is a bounce', () => {
  const kick = [...steady(5), ...[0.003, 0.003, 0.003].map((v, i) => ({ t: 1.2 + i / 30, s: 1 + v, dx: 0, dy: 0 })), ...steady(5, 1.5)]
  assert.deepEqual(detectKicks(kick, {}).map((f) => f.rule), ['camera-kick'])
  const bounce = [0.003, 0.003, -0.003, -0.003].map((v, i) => ({ t: 1 + i / 30, s: 1 + v, dx: 0, dy: 0 }))
  assert.deepEqual(detectKicks(bounce, {}).map((f) => f.rule), ['camera-bounce'])
  const shift = [0.4, 0.4, 0.4].map((v, i) => ({ t: 1 + i / 30, s: 1, dx: v, dy: 0 }))
  assert.deepEqual(detectKicks(shift, {}).map((f) => f.rule), ['camera-kick'])
})

test('a single-frame spike, a short run, the first 0.3 s, a card slide and a calm drift are not kicks', () => {
  assert.deepEqual(detectKicks([...steady(3), { t: 1.1, s: 1.2, dx: 90, dy: 0 }, ...steady(3, 1.2)], {}), [], 'a source cut')
  assert.deepEqual(detectKicks([0.003, 0.003].map((v, i) => ({ t: 1 + i / 30, s: 1 + v, dx: 0, dy: 0 })), {}), [], 'two frames')
  const early = [0.003, 0.003, 0.003].map((v, i) => ({ t: 0.1 + i / 30, s: 1 + v, dx: 0, dy: 0 }))
  assert.deepEqual(detectKicks(early, {}), [], 'first 0.3 s')
  const run = [0.003, 0.003, 0.003].map((v, i) => ({ t: 1 + i / 30, s: 1 + v, dx: 0, dy: 0 }))
  assert.deepEqual(detectKicks(run, { slides: [[0.9, 1.2]] }), [], 'card slide')
  assert.deepEqual(detectKicks([0.0005, 0.0005, 0.0005, 0.0005].map((v, i) => ({ t: 1 + i / 30, s: 1 + v, dx: 0.1, dy: 0 })), {}), [], 'calm')
})

test('the fit reads a shift and a zoom between two made-up gray frames', () => {
  const w = 96
  const h = 54
  const make = (ox, k) => Uint8Array.from({ length: w * h }, (_, i) => {
    const x = ((i % w) - w / 2) / k - ox
    const y = (Math.floor(i / w) - h / 2) / k
    return 128 + 100 * Math.sin(x / 5) * Math.cos(y / 4)
  })
  const a = make(0, 1)
  const moved = affineStep(a, make(2, 1), w, h)
  assert.ok(Math.abs(moved.dx - 2) < 0.8, `dx ${moved.dx}`)
  const zoomed = affineStep(a, make(0, 1.01), w, h)
  assert.ok(zoomed.s > 1.004, `s ${zoomed.s}`)
  assert.equal(kickSeries([a, a, a], w, h, 30).length, 2)
})

// ---- read from real pixels (lib/qa-kick-footage.mjs), on a tiny video made by ffmpeg ----
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkKickFootage } from '../lib/qa-kick-footage.mjs'

const hasFf = spawnSync('ffmpeg', ['-version']).status === 0
// a blurred static noise picture; z is the zoom for frame n
const noise = (seed) => `color=c=gray:s=1280x720:r=30,noise=alls=90:allf=u:all_seed=${seed},gblur=sigma=3`
const zoom = (z) => `scale=w='trunc(1280*(${z})/2)*2':h='trunc(720*(${z})/2)*2':eval=frame,crop=1280:720`
const make = (dir, name, args) => {
  const out = path.join(dir, name)
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '10', out], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return out
}

test('a 6-frame scale pulse in a static picture is a camera kick; a hard cut and a still are not', { skip: !hasFf && 'no ffmpeg', timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kick-'))
  try {
    const pulse = make(dir, 'pulse.mp4', ['-f', 'lavfi', '-i', `${noise(1)},${zoom('1+0.004*clip(n-30,0,6)')}`, '-t', '2'])
    const cut = make(dir, 'cut.mp4', ['-f', 'lavfi', '-i', `${noise(1)},trim=end_frame=45`, '-f', 'lavfi', '-i', `${noise(7)},trim=end_frame=15`, '-filter_complex', '[0][1]concat=n=2:v=1:a=0'])
    const still = make(dir, 'still.mp4', ['-f', 'lavfi', '-i', noise(1), '-t', '2'])
    const items = [{ beat: 1, file: pulse, start: 0, len: 2, at: 10 }, { beat: 2, file: cut, start: 0, len: 2, at: 20 }, { beat: 3, file: still, start: 0, len: 2, at: 30 }]
    const cacheFile = path.join(dir, 'cache.json')
    const flags = await checkKickFootage(items, {}, { cacheFile })
    assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[1, 'camera-kick', 'error']])
    assert.ok(flags[0].t >= 10.9 && flags[0].t <= 11.2, `timeline time ${flags[0].t}`)
    assert.ok(fs.existsSync(cacheFile), 'fits are cached')
    const again = await checkKickFootage(items, {}, { cacheFile })
    assert.deepEqual(again.map((f) => f.t), flags.map((f) => f.t), 'the cached run gives the same answer')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a zoom in then out is a bounce', { skip: !hasFf && 'no ffmpeg', timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kick-'))
  try {
    const f = make(dir, 'bounce.mp4', ['-f', 'lavfi', '-i', `${noise(2)},${zoom('1+0.004*(clip(n-30,0,4)-clip(n-34,0,4))')}`, '-t', '2'])
    const flags = await checkKickFootage([{ beat: 1, file: f, start: 0, len: 2 }], {})
    assert.deepEqual(flags.map((x) => x.rule), ['camera-bounce'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
