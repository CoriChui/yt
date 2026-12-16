// The ffmpeg fast path for plain Focus shots: which shots take it, that it draws the same picture as HyperFrames
// (first and last frame, the clip's sound, the key and the layout list), and that one failing shot does not stop the rest.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkEngine } from '../lib/hf.mjs'
import { backdropRgb, fastFocusProblem, roundedMask } from '../lib/focus-fast.mjs'
import { backdropOf } from '../lib/backdrop.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`
const LONG = { skip, timeout: 600000 }

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-focus-fast-'))); made.push(d); return d }
const ff = args => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr) }

const FW = 640
const FH = 360
const FPS = 30

function counterClip(dir, seconds = 2) {
  const f = path.join(dir, 'counter.mp4')
  ff(['-f', 'lavfi', '-i', `testsrc2=s=${FW}x${FH}:r=${FPS}:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=440:d=${seconds}`,
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:v', 'libx264', '-crf', '12', '-g', '15', '-c:a', 'aac', '-shortest', f])
  return f
}
function videoOf(dir, shots) {
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') }, timeline: { fps: FPS, width: FW, height: FH } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots: shots.map(s => ({ composition: 'Focus', engine: 'hyperframes', ...s })) }))
  return list
}
const render = (list, args, ok = true) => {
  const r = spawnSync(process.execPath, [RENDER, list, '--final', ...args], { encoding: 'utf8' })
  if (ok) assert.equal(r.status, 0, r.stderr || r.stdout)
  return r
}
const still = { target: null, seen: false, cam: null, blur: [], hide: [] }
const plain = (clip, o = {}) => ({ seconds: 2, video: `file:${clip}`, fit: { x: 0, y: 0, w: FW, h: FH }, samples: [{ t: 0, ...still }], ...o })
const rgbFrames = (file, at) => spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select='eq(n\\,${at})'`, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 }).stdout
const mad = (a, b) => { assert.equal(a.length, b.length); let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length }

// ---- eligibility (no render) ----
const job = (props, comp = 'Focus') => ({ comp, props: { video: '_assets/c.mp4', fit: { x: 0, y: 0, w: 640, h: 360 }, seconds: 1, format: { width: 640, height: 360, fps: 30 }, samples: [{ t: 0, ...still }], theme: LOOK, ...props } })
const LOOK = {
  colors: { bg: '#101010', panel: '#1a1a1a', line: '#333333', ink: '#eeeeee', dim: '#888888', match: '#00ff88', fail: '#ff4455', accent: '#4488ff' },
  highlight: { fail: '#ff4455', point: '#ffcc00', pass: '#00ff88', quote: '#88aaff', number: '#ffffff' },
  light: null, glow: null, shadow: '#000000', font: 'Inter, sans-serif', mono: 'JetBrains Mono, monospace',
}

test('a plain Focus shot is fast; each designed overlay or camera move keeps it on HyperFrames', () => {
  const t = job({})
  assert.equal(fastFocusProblem(t), null)
  assert.equal(fastFocusProblem(job({ stage: true, rate: 0.5, sharp: true, mute: true })), null)
  for (const [label, extra] of [
    ['pop', { pop: { image: 'p.png', at: 0.3, hold: 1, x: 0.7, y: 0.4, h: 0.4, tilt: -4 } }],
    ['follow', { follow: [{ file: 'x' }] }],
    ['fade', { fade: { h: 40, color: '#000' } }],
    ['topBand', { topBand: { h: 20, color: '#000' } }],
    ['drift', { drift: 0.05 }],
    ['a spotlight', { spot: 'ink', kind: 'fail', samples: [{ t: 0, ...still }] }],
    ['a reframe', { reframe: { windows: [] } }],
    ['a rules overlay', { rules: true }],
    ['a blur', { samples: [{ t: 0, ...still, blur: [{ x: 0, y: 0, w: 10, h: 10 }] }] }],
    ['a cover', { samples: [{ t: 0, ...still, hide: [{ x: 0, y: 0, w: 10, h: 10 }] }] }],
    ['a pane dim', { samples: [{ t: 0, ...still, cam: { s: 1, tx: 0, ty: 0 }, frame: { x: 0, y: 0, w: 100, h: 100 } }] }],
    ['a push-in', { samples: [{ t: 0, ...still, target: { x: 300, y: 200, w: 100, h: 20 }, seen: true, cam: { s: 1.6, tx: -300, ty: -200 } }] }],
    ['a camera glide', { camFrom: { s: 1.2, tx: -50, ty: -40 }, camAt: 0.1, camDur: 0.5 }],
  ]) assert.ok(fastFocusProblem(job(extra)), `${label} stays on HyperFrames`)
  assert.match(fastFocusProblem(job({}, 'Card')), /not Focus/)
  assert.match(fastFocusProblem(job({ video: '' })), /no clip/)
})

test('the backdrop buffer is the look from centre to edge, and the corner mask is rounded and soft at the edge', () => {
  const b = backdropOf({ centre: '#404040', edge: '#101010', cy: 0.5, vignette: 1 })
  const px = (buf, W, x, y) => [...buf.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)]
  const buf = backdropRgb(b, 200, 100)
  assert.deepEqual(px(buf, 200, 100, 50), [64, 64, 64], 'the centre')
  assert.deepEqual(px(buf, 200, 0, 0), [16, 16, 16], 'a corner is the edge colour')
  const m = roundedMask(40, 20, { x: 0, y: 0, w: 40, h: 20 }, 8)
  assert.equal(m[10 * 40 + 20], 255)
  assert.equal(m[0], 0, 'the corner pixel is cut away')
  assert.equal(m[10 * 40 + 0], 255, 'the middle of the side is whole')
})

// ---- renders ----
test('the fast path draws the first and last frame as HyperFrames does (stage: window, corners, shadow), with sound, key and layout', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir)
  const props = plain(clip, { stage: true, fit: { x: 64, y: 36, w: 512, h: 288 }, theme: { shadow: '#000000' } })
  const list = videoOf(dir, [{ name: 'fast', props }])
  const t0 = Date.now()
  render(list, [])
  const fastSec = (Date.now() - t0) / 1000
  const out = path.join(dir, 'out')
  fs.renameSync(path.join(out, 'fast.mp4'), path.join(out, 'fast-path.mp4'))
  fs.rmSync(path.join(out, 'fast.mp4.key'), { force: true })
  for (const f of fs.readdirSync(out)) if (f.startsWith('fast.mp4.')) fs.rmSync(path.join(out, f), { force: true })
  render(list, ['--no-fast'])
  const hf = path.join(out, 'fast.mp4')
  const fp = path.join(out, 'fast-path.mp4')
  const probe = f => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames,pix_fmt', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim().split('\n').sort().join('|')
  assert.equal(probe(fp), probe(hf), 'same codec, size, frame count')
  for (const n of [0, 59]) {
    const d = mad(rgbFrames(fp, n), rgbFrames(hf, n))
    assert.ok(d < 4, `frame ${n} is close to the HyperFrames frame (mean difference ${d.toFixed(2)} of 255)`)
  }
  const audio = f => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim()
  assert.equal(audio(fp), 'aac')
  assert.ok(fs.existsSync(`${hf}.layout.json`))
  console.log(`  fast path wall time ${fastSec.toFixed(1)} s`)
})

test('the fast path leaves its key, layout list and kept render, and a second run keeps it', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir)
  const list = videoOf(dir, [{ name: 'k', props: plain(clip, { stage: true, fit: { x: 64, y: 36, w: 512, h: 288 } }) }])
  render(list, [])
  const f = path.join(dir, 'out', 'k.mp4')
  for (const ext of ['.key', '.layout.json', '.parts.json']) assert.ok(fs.readdirSync(path.join(dir, 'out')).some(n => n.startsWith('k.mp4') && n.endsWith(ext)) || ext === '.parts.json', `k.mp4${ext}`)
  assert.ok(JSON.parse(fs.readFileSync(`${f}.layout.json`, 'utf8')).samples instanceof Array)
  const again = render(list, [])
  assert.match(again.stdout, /current, kept/)
})

test('one shot that fails does not stop the others: they render, the failure is listed, the exit is nonzero', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir, 1)
  fs.writeFileSync(path.join(dir, 'broken.mp4'), 'not a video')
  const list = videoOf(dir, [
    { name: 'a', props: plain(clip, { seconds: 1 }) },
    { name: 'bad', props: plain(path.join(dir, 'broken.mp4'), { seconds: 1 }) },
    { name: 'c', props: plain(clip, { seconds: 1 }) },
  ])
  const r = render(list, [], false)
  assert.notEqual(r.status, 0)
  assert.ok(fs.existsSync(path.join(dir, 'out', 'a.mp4')), 'the shot before the failure')
  assert.ok(fs.existsSync(path.join(dir, 'out', 'c.mp4')), 'the shot after the failure')
  assert.match(r.stderr, /1 of \d+ shot\(s\) failed/)
  assert.match(r.stderr, /bad/)
})
