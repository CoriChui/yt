// yt motion track: the seed, the track file's maths (box at a time, the rect through the camera), the Focus ring that follows
// it, and the tracker itself on a made clip (skipped when its Python is not set up): a full track, and a clear loss.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { build } from '../hf/Focus/scene.mjs'
import { boxAt, followProblems, inlineFollow, parseSeed, readTrack, rectAt } from '../lib/track.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { ctxOf, full } from './helpers/stage3.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(HERE, '..', 'motion.mjs')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-track-'))
const TRACK = { version: 1, id: 't', width: 320, height: 180, ok: true, lost: null, frames: [[0, 10, 20, 40, 30, 1], [1, 110, 20, 40, 30, 1], [2, 110, 120, 60, 30, 1]] }

test('parseSeed takes a box or a centre and a size, and says what is missing', () => {
  assert.deepEqual(parseSeed({ seed: '10,20,30,40' }), [10, 20, 30, 40])
  assert.deepEqual(parseSeed({ point: '100,50', size: '40,20' }), [80, 40, 40, 20])
  assert.throws(() => parseSeed({}), /--seed x,y,w,h/)
  assert.throws(() => parseSeed({ seed: '1,2,3' }), /4 numbers/)
  assert.throws(() => parseSeed({ seed: '1,2,0,5' }), /no size/)
  assert.throws(() => parseSeed({ point: '1,2' }), /--seed x,y,w,h/)
})

test('boxAt blends between frames and holds at the ends', () => {
  assert.deepEqual(boxAt(TRACK, -1), { x: 10, y: 20, w: 40, h: 30 })
  assert.deepEqual(boxAt(TRACK, 0.5), { x: 60, y: 20, w: 40, h: 30 })
  assert.deepEqual(boxAt(TRACK, 1.5), { x: 110, y: 70, w: 50, h: 30 })
  assert.deepEqual(boxAt(TRACK, 9), { x: 110, y: 120, w: 60, h: 30 })
})

test('rectAt puts the box in the frame through the fit, then through the camera, and ends when the track was lost', () => {
  const fit = { x: 100, y: 50, w: 640, h: 360 } // the 320x180 clip at 2x
  assert.deepEqual(rectAt(TRACK, 0, { fit }), { x: 120, y: 90, w: 80, h: 60 })
  assert.deepEqual(rectAt(TRACK, 0, { fit, pad: 5 }), { x: 115, y: 85, w: 90, h: 70 })
  // camera: translate then scale from the top left
  assert.deepEqual(rectAt(TRACK, 0, { fit, cam: { s: 2, tx: -50, ty: 10 } }), { x: 190, y: 190, w: 160, h: 120 })
  const lost = { ...TRACK, ok: false, lost: { t: 2.5, frame: 62, reason: 'x' } }
  assert.ok(rectAt(lost, 2, { fit }))
  assert.equal(rectAt(lost, 2.5, { fit }), null)
})

test('follow entries are checked, and a file is read into the shot so the render key holds the track', () => {
  assert.deepEqual(followProblems(undefined), [])
  assert.match(followProblems({})[0], /list/)
  assert.match(followProblems([{}])[0], /needs file/)
  assert.match(followProblems([{ track: { version: 2 } }])[0], /not a track/)
  const d = tmp(), f = path.join(d, 'tracks', 't.json')
  fs.mkdirSync(path.dirname(f))
  fs.writeFileSync(f, JSON.stringify(TRACK))
  const p = inlineFollow({ follow: [{ file: 'tracks/t.json', pad: 4 }] }, (x) => path.join(d, x))
  assert.equal(p.follow[0].track.frames.length, 3)
  assert.equal(p.follow[0].file, undefined)
  assert.equal(p.follow[0].pad, 4)
  assert.throws(() => inlineFollow({ follow: [{ file: 'nope.json' }] }, (x) => path.join(d, x)), /not a readable track/)
  fs.writeFileSync(f, '{"version":2}')
  assert.throws(() => readTrack(f), /not a track file/)
  assert.match(sceneProblems('Focus', { video: 'file:x.mp4', fit: { x: 0, y: 0, w: 1, h: 1 }, samples: [], follow: [{}] }).join(';'), /follow\[0\] needs file/)
})

test('the Focus scene draws a ring on the tracked box each frame, inside the camera layer, and hides it once the track is lost', async () => {
  const lost = { ...TRACK, ok: false, lost: { t: 1.5, frame: 45, reason: 'x' }, frames: TRACK.frames.slice(0, 2) }
  const fit = { x: 0, y: 0, w: 1920, h: 1080 }
  const p = { ...full({ video: '_assets/c.mp4', fit, seconds: 2, samples: [], follow: [{ track: lost, pad: 6 }] }, { fps: 30, seconds: 2 }) }
  const html = (await build(p, ctxOf(p, { media: { '_assets/c.mp4': '/nowhere/c.mp4' } }))).files['index.html']
  const m = html.match(/id="follow0"[^>]*data-frames="([^"]*)"/)
  assert.ok(m, 'a follow0 element with frames')
  const frames = JSON.parse(m[1].replace(/&quot;/g, '"'))
  const at = (f) => frames.filter(([n]) => n <= f).at(-1)[1]
  const k = 1920 / 320
  const want = rectAt(lost, 15 / 30, { fit, pad: 6 })
  assert.equal(at(15).display, 'block')
  assert.ok(Math.abs(at(15).left - want.x) < 1e-3 && Math.abs(at(15).width - want.w) < 1e-3)
  assert.ok(Math.abs(at(15).left - (10 + 50) * k + 6) < 1, 'half way between the first two frames (x 10 -> 110) on the 6x fit')
  assert.equal(at(59).display, 'none', 'after the track is lost')
  // inside the camera layer: the ring's element sits under #cam
  assert.ok(html.indexOf('id="cam"') < html.indexOf('id="follow0"'))
})

// --- the tracker on made clips (needs the venv Python and ffmpeg)
const PY = process.env.YT_TRACK_PYTHON || path.join(os.userInfo().homedir, 'Library', 'Caches', 'yt', 'motion', 'track', 'bin', 'python')
const haveTracker = fs.existsSync(PY) && spawnSync('ffmpeg', ['-version']).status === 0
const track = (cwd, args) => spawnSync(process.execPath, [MOTION, 'track', ...args], { cwd, encoding: 'utf8', env: { ...process.env, YT_TRACK_PYTHON: PY, YT_PROJECT: '' } })
const clip = (d, name, vanish) => {
  const f = path.join(d, name)
  const r = spawnSync(PY, ['-I', path.join(HERE, 'fixtures', 'make-track-clip.py'), f, ...(vanish ? [String(vanish)] : [])])
  assert.equal(r.status, 0, String(r.stderr))
  return f
}

test('yt motion track follows a moving square within 4 px, writes the file and a check sheet', { skip: !haveTracker }, () => {
  const d = tmp(), f = clip(d, 'ok.mp4')
  const r = track(d, [f, '--from', '0', '--to', '1.9', '--seed', '20,30,40,40', '--id', 'sq', '--out', d])
  assert.equal(r.status, 0, r.stderr)
  const t = readTrack(path.join(d, 'sq.json'))
  assert.equal(t.ok, true)
  assert.equal(t.width, 320)
  assert.equal(t.frames.length, 48)
  for (const [time, x, y, w, h] of t.frames) {
    const n = Math.round(time * 25)
    assert.ok(Math.abs(x - (20 + 4 * n)) <= 4 && Math.abs(y - (30 + 2 * n)) <= 4, `frame ${n}: ${x},${y}`)
    assert.ok(Math.abs(w - 40) <= 4 && Math.abs(h - 40) <= 4)
  }
  // the shape yt cut qa reads: tracks[].frames[].box with fps, width and height at the top
  assert.equal(t.tracks[0].id, 'sq')
  assert.equal(t.tracks[0].frames.length, 48)
  assert.deepEqual(t.tracks[0].frames[10], { t: t.frames[10][0], box: t.frames[10].slice(1, 5) })
  assert.ok(t.fps > 0 && t.height === 180)
  assert.ok(fs.statSync(path.join(d, 'sq.sheet.png')).size > 1000)
  assert.match(r.stdout, /tracked 48 frames/)
})

test('yt motion track says plainly when the object is lost, keeps the good frames, and exits 1', { skip: !haveTracker }, () => {
  const d = tmp(), f = clip(d, 'gone.mp4', 30)
  const r = track(d, [f, '--from', '0', '--to', '1.9', '--point', '40,50', '--size', '40,40', '--id', 'gone', '--out', d])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /the object was lost at 1\.2 s into the range/)
  assert.match(r.stderr, /seed again/)
  const t = readTrack(path.join(d, 'gone.json'))
  assert.equal(t.ok, false)
  assert.equal(t.lost.frame, 30)
  assert.equal(t.frames.length, 30)
  assert.ok(fs.existsSync(path.join(d, 'gone.sheet.png')))
})

test('yt motion track refuses a missing file, a bad range and a seed outside the picture', { skip: !haveTracker }, () => {
  const d = tmp(), f = clip(d, 'ok.mp4')
  assert.match(track(d, [path.join(d, 'nope.mp4'), '--from', '0', '--to', '1', '--seed', '1,1,10,10']).stderr, /does not exist/)
  assert.match(track(d, [f, '--from', '2', '--to', '1', '--seed', '1,1,10,10']).stderr, /--to after --from/)
  assert.match(track(d, [f, '--from', '0', '--to', '1', '--seed', '300,1,50,50', '--out', d]).stderr, /outside the 320x180 picture/)
  assert.match(track(d, [f, '--from', '0', '--to', '1']).stderr, /--seed x,y,w,h/)
})

test('yt motion track says how to set up its Python when it is missing', () => {
  const d = tmp()
  const r = spawnSync(process.execPath, [MOTION, 'track', path.join(d, 'x.mp4'), '--from', '0', '--to', '1', '--seed', '1,1,10,10'], { encoding: 'utf8', env: { ...process.env, YT_TRACK_PYTHON: path.join(d, 'no-python') } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /does not exist|not set up/)
})
