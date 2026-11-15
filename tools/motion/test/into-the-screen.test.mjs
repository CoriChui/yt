// IntoTheScreen, the first HyperFrames scene: the game plays on a small grey TV, the camera pushes in, and at cutAt
// a hard cut shows the same clip at full frame. Prop checks, what build() hands the engine, and one real render
// (skipped with the reason when the engine or its headless Chrome is missing).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { checkEngine } from '../lib/hf.mjs'
import { sceneProblems } from '../lib/props.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const SCENE = path.join(here, '..', 'hf', 'IntoTheScreen', 'scene.mjs')
const REPO = path.resolve(here, '..', '..', '..')

const made = []
const tmp = prefix => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

/** A test clip: a moving test pattern, 320x180 at 30 fps, `seconds` long. */
function clip(seconds = 4) {
  const f = path.join(tmp('yt-its-clip-'), 'game play.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=320x180:r=30:d=${seconds}`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '12', '-y', f])
  assert.equal(r.status, 0, String(r.stderr))
  return f
}

const hf = (props, extra = {}) => sceneProblems('IntoTheScreen', { seconds: 3, clip: '_assets/abc.mp4', ...props }, { engine: 'hyperframes', ...extra })

// ---------- prop checks ----------

test('a shot with no clip stops with "IntoTheScreen: needs clip"', () => {
  assert.deepEqual(sceneProblems('IntoTheScreen', { seconds: 3 }, { engine: 'hyperframes' }), ['IntoTheScreen: needs clip'])
  assert.deepEqual(hf({}), [], 'clip alone is enough: clipStart, cutAt and device have defaults')
})

test('cutAt outside 0..seconds stops, and so do a negative clipStart and an unknown device', () => {
  assert.deepEqual(hf({ cutAt: 2.5 }), [])
  assert.deepEqual(hf({ cutAt: 3 }), [], 'a cut on the last frame is allowed')
  for (const cutAt of [0, -1, 3.5, '2']) {
    const bad = hf({ cutAt })
    assert.equal(bad.length, 1, `cutAt ${JSON.stringify(cutAt)}`)
    assert.match(bad[0], /^IntoTheScreen: cutAt is a time inside the shot/)
  }
  assert.match(hf({ clipStart: -0.5 })[0], /^IntoTheScreen: clipStart/)
  assert.match(hf({ device: 'lcd' })[0], /^IntoTheScreen: device is "crt-grey"/)
  assert.deepEqual(hf({ device: 'crt-grey', clipStart: 1.5 }), [])
})

test('the render stops on a missing clip with a sentence naming the shot', () => {
  const dir = tmp('yt-its-video-')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'out') } }))
  write(path.join(dir, 'motion.json'), JSON.stringify({ out: path.join(dir, 'out'), shots: [{ name: 'tv', composition: 'IntoTheScreen', engine: 'hyperframes', props: { seconds: 2 } }] }))
  const r = spawnSync(process.execPath, [RENDER, path.join(dir, 'motion.json'), '--still'], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /tv: IntoTheScreen: needs clip/)
})

// ---------- build() ----------

/** Runs build() the way the render does: the clip cloned into a temp project first, a scratch folder beside it. */
async function built(props, frame = { width: 1280, height: 720, fps: 30 }) {
  const project = tmp('yt-its-project-')
  const scratch = tmp('yt-its-scratch-')
  const name = '_assets/0123456789ab.mp4'
  fs.mkdirSync(path.join(project, '_assets'))
  fs.copyFileSync(props.clipFile, path.join(project, name))
  const look = { colors: { match: '#58d854' }, backdrop: { centre: '#26272b', edge: '#151618', cy: 0.45 } }
  const { build } = await import(SCENE)
  const out = await build({ seconds: 2, ...props, clip: name, clipFile: undefined }, { ...frame, seconds: props.seconds ?? 2, look, media: { [name]: path.join(project, name) }, scratch })
  return { out, project, scratch }
}

test('build gives an index.html at the frame size and length, the clip as frames, and no absolute path outside the project', async () => {
  const src = clip(3)
  const { out, project, scratch } = await built({ clipFile: src, seconds: 2, cutAt: 1.5, clipStart: 0.5 })
  const files = out.files
  const html = String(files['index.html'])
  for (const want of ['data-width="1280"', 'data-height="720"', 'data-fps="30"', 'data-duration="2"']) assert.ok(html.includes(want), want)
  const frames = Object.keys(files).filter(k => k.startsWith('frames/')).sort()
  assert.equal(frames.length, 60, 'one clip frame per shot frame')
  assert.equal(frames[0], 'frames/f00000.png')
  // text files never point outside the project: no home folder, temp folder, repo or file:// URL
  const outside = [os.homedir(), os.tmpdir(), fs.realpathSync(os.tmpdir()), REPO, project, scratch, path.dirname(src), 'file://']
  for (const [rel, data] of Object.entries(files)) {
    assert.ok(!path.isAbsolute(rel) && !rel.split('/').includes('..'), `${rel} stays in the project`)
    if (/\.(html|js|css|json)$/.test(rel)) {
      const text = String(data)
      for (const o of outside) assert.ok(!text.includes(o), `${rel} has ${o}`)
    } else if (data && typeof data === 'object' && !Buffer.isBuffer(data)) {
      assert.ok(String(data.file).startsWith(scratch + path.sep), `${rel} is copied from the scratch folder, not from ${data.file}`)
    }
  }
})

test('build stops with a sentence when the clip is shorter than clipStart plus the shot', async () => {
  const src = clip(2)
  await assert.rejects(built({ clipFile: src, seconds: 2, clipStart: 1 }), /IntoTheScreen: the clip is 2(\.0+)? s long/)
})

test('build stops with a sentence when the clip gives fewer frames than the shot needs (its picture ends before its sound)', async () => {
  const f = path.join(tmp('yt-its-clip-'), 'short picture.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', '-y', f])
  assert.equal(r.status, 0, String(r.stderr))
  await assert.rejects(built({ clipFile: f, seconds: 3 }), /IntoTheScreen: the clip gives \d+ frames from clipStart 0 and the shot needs 90/)
})

test('onSeek: a draw that fails fails its own seek only, and the next seek draws', async () => {
  const handlers = []
  const window = { THREE: {}, addEventListener: (name, fn) => handlers.push(fn) }
  vm.runInNewContext(fs.readFileSync(path.join(here, '..', 'hf', '_shared', 'three-stage.js'), 'utf8'), { window, document: {} })
  const drawn = []
  window.ThreeStage.onSeek(t => (t === 1 ? Promise.reject(new Error('a frame did not decode')) : Promise.resolve(drawn.push(t))))
  const seek = time => { let p; handlers[0]({ detail: { time, waitUntil: x => { p = x } } }); return p }
  const one = seek(1)
  const two = seek(2)
  await assert.rejects(one, /did not decode/)
  await two
  await seek(3)
  assert.deepEqual(drawn, [2, 3])
})

// ---------- one real render ----------

const engine = checkEngine()
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

/** One frame of a video as raw RGB at w x h. */
function rgb(file, { frame = null, at = null, w, h }) {
  const pick = frame !== null ? ['-i', file, '-vf', `select=eq(n\\,${frame}),scale=${w}:${h}:flags=area`] : ['-ss', String(at), '-i', file, '-vf', `scale=${w}:${h}:flags=area`]
  const r = spawnSync('ffmpeg', ['-v', 'error', ...pick, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 })
  assert.equal(r.stdout.length, w * h * 3, String(r.stderr))
  return r.stdout
}
const psnr = (a, b) => {
  let se = 0
  for (let i = 0; i < a.length; i++) se += (a[i] - b[i]) ** 2
  const mse = se / a.length
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse)
}

test('a 3 s shot renders at the draft size with every frame, and the frame after cutAt is the clip at full frame', { skip, timeout: 600000 }, t => {
  const src = clip(4)
  const dir = tmp('yt-its-video-')
  const out = path.join(dir, 'out')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
  const list = path.join(dir, 'motion.json')
  write(list, JSON.stringify({ out, shots: [{ name: 'tv', composition: 'IntoTheScreen', engine: 'hyperframes', props: { seconds: 3, clip: `file:${src}`, clipStart: 0.5, cutAt: 2 } }] }))
  const r = spawnSync(process.execPath, [RENDER, list], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const mp4 = path.join(out, 'tv.draft.mp4')
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }).stdout.trim().split(',')
  assert.deepEqual(p.slice(0, 2), ['1280', '720'])
  const [n, d] = p[2].split('/').map(Number)
  const fps = n / d
  assert.equal(Number(p[3]), Math.round(3 * fps))
  // after the cut (shot 2.5 s = clip 3.0 s) the frame is the clip itself; before it (shot 1 s) it is the TV
  const after = psnr(rgb(mp4, { frame: Math.round(2.5 * fps), w: 320, h: 180 }), rgb(src, { at: 3.0, w: 320, h: 180 }))
  const before = psnr(rgb(mp4, { frame: Math.round(1 * fps), w: 320, h: 180 }), rgb(src, { at: 1.5, w: 320, h: 180 }))
  t.diagnostic(`PSNR against the clip: after the cut ${after.toFixed(1)} dB, before it ${before.toFixed(1)} dB`)
  assert.ok(after > 30, `after the cut the frame matches the clip (PSNR ${after.toFixed(1)} dB)`)
  assert.ok(before < 20, `before the cut it is the TV, not the clip at full frame (PSNR ${before.toFixed(1)} dB)`)
})

/** The brightest channel of each pixel inside a box of a picture (x0, y0, x1, y1 as fractions): { mean, p99 }. */
function blackLevel(file, [x0, y0, x1, y1]) {
  const [w, h] = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(',').map(Number)
  const [cx, cy, cw, ch] = [Math.round(x0 * w), Math.round(y0 * h), Math.round((x1 - x0) * w), Math.round((y1 - y0) * h)]
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `crop=${cw}:${ch}:${cx}:${cy}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }).stdout
  const v = []
  for (let i = 0; i < raw.length; i += 3) v.push(Math.max(raw[i], raw[i + 1], raw[i + 2]))
  v.sort((a, b) => a - b)
  return { mean: v.reduce((s, x) => s + x, 0) / v.length, p99: v[Math.floor(v.length * 0.99)] }
}

test('the glass never washes out the game once the push closes in: a black clip stays black on the screen at 5 s and 8 s', { skip, timeout: 600000 }, t => {
  const src = path.join(tmp('yt-its-clip-'), 'black.mp4')
  const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=768x720:r=30:d=11', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-y', src])
  assert.equal(made.status, 0, String(made.stderr))
  const dir = tmp('yt-its-video-')
  const out = path.join(dir, 'out')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
  const list = path.join(dir, 'motion.json')
  write(list, JSON.stringify({ out, shots: [{ name: 'tv', composition: 'IntoTheScreen', engine: 'hyperframes', props: { seconds: 10, clip: `file:${src}` } }] }))
  const r = spawnSync(process.execPath, [RENDER, list, '--still', '--at', '5,8'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  // the inside of the screen in each still (the push lands on it, so it grows from 5 s to 8 s)
  for (const [at, box] of [[5, [0.33, 0.22, 0.63, 0.74]], [8, [0.26, 0.09, 0.73, 0.88]]]) {
    const b = blackLevel(path.join(out, `tv@${at}.draft.png`), box)
    t.diagnostic(`screen black at ${at} s: mean ${b.mean.toFixed(1)}, 99th percentile ${b.p99} of 255`)
    assert.ok(b.mean < 15 && b.p99 < 30, `at ${at} s the screen black is mean ${b.mean.toFixed(1)}, 99th percentile ${b.p99}: the glass sheen sits over the game`)
  }
})
