// Real renders of the HyperFrames Focus through yt motion render: the footage is frame-exact (stills and the video, each
// frame closest to its own frame of the source as ffmpeg decodes it), a half-speed clip shows source frame floor(n / 2),
// the clip's sound is laid under the picture at the shot's length (none when muted), a blur box really blurs the video
// under it, and `sharp` keeps pixel-art edges hard. Skipped when ffmpeg or the HyperFrames engine is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkEngine } from '../lib/hf.mjs'
import { muxSound } from '../lib/hf-shot.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`
const LONG = { skip, timeout: 600000 }

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-focus-'))); made.push(d); return d }
const ff = args => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr) }

const FW = 640
const FH = 360
const FPS = 30

/** A bt709 tagged clip with its frame number burned in and a tone, `seconds` long at 30 fps. */
function counterClip(dir, seconds = 2, size = `${FW}x${FH}`) {
  const f = path.join(dir, 'counter.mp4')
  ff(['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${FPS}:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=440:d=${seconds}`,
    '-vf', "drawtext=text='%{frame_num}':x=20:y=20:fontsize=120:fontcolor=white:box=1:boxcolor=black,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:v', 'libx264', '-crf', '12', '-g', '15', '-c:a', 'aac', '-shortest', f])
  return f
}

/** A video folder at a 640x360 30 fps timeline with one Focus shot per entry. */
function videoOf(dir, shots) {
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') }, timeline: { fps: FPS, width: FW, height: FH } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots: shots.map(s => ({ composition: 'Focus', engine: 'hyperframes', ...s })) }))
  return list
}
const render = (list, args) => {
  const r = spawnSync(process.execPath, [RENDER, list, '--final', ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr || r.stdout)
}

const GW = 160
const GH = 90
/** Every frame of a video or picture as grey bytes at 160x90 (one Buffer per frame); `crop` keeps part of the picture first. */
function grey(file, crop = null) {
  const vf = [crop ? `crop=${crop}` : null, `scale=${GW}:${GH}:flags=area`, 'format=gray'].filter(Boolean).join(',')
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', vf, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 }).stdout
  return Array.from({ length: raw.length / (GW * GH) }, (_, i) => raw.subarray(i * GW * GH, (i + 1) * GW * GH))
}
const mad = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length }
/** The source frame closest to `pic`, with the distance to it and to the next best. */
function nearest(pic, src) {
  const d = src.map(s => mad(pic, s))
  const order = d.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0])
  return { frame: order[0][1], best: order[0][0], second: order[1][0] }
}

const still = { target: null, seen: false, cam: null, blur: [], hide: [] }
const plain = (clip, o = {}) => ({ seconds: 2, video: `file:${clip}`, fit: { x: 0, y: 0, w: FW, h: FH }, samples: [{ t: 0, ...still }], ...o })

test('the footage is frame-exact: stills at known frames and every frame of the video show their own source frame', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir)
  const list = videoOf(dir, [{ name: 'f', props: plain(clip) }])
  render(list, ['--still', '--at', '0,0.0333,0.5667,1.4667'])
  const src = grey(clip)
  for (const [at, n] of [['0', 0], ['0.0333', 1], ['0.5667', 17], ['1.4667', 44]]) {
    const got = nearest(grey(path.join(dir, 'out', `f@${at}.png`))[0], src)
    assert.equal(got.frame, n, `the still at ${at} s shows source frame ${got.frame}, not ${n}`)
    assert.ok(got.best < got.second / 2, `the still at ${at} s is clearly its own frame (${got.best} vs ${got.second})`)
  }
  render(list, [])
  const frames = grey(path.join(dir, 'out', 'f.mp4'))
  assert.equal(frames.length, 60)
  frames.forEach((f, n) => assert.equal(nearest(f, src).frame, n, `video frame ${n}`))
})

test('a half-speed clip shows source frame floor(n / 2), and its sound runs the shot length', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir)
  const list = videoOf(dir, [{ name: 'half', props: plain(clip, { rate: 0.5 }) }, { name: 'quiet', props: plain(clip, { mute: true }) }])
  render(list, [])
  const src = grey(clip)
  grey(path.join(dir, 'out', 'half.mp4')).forEach((f, n) => assert.equal(nearest(f, src).frame, Math.floor(n / 2), `frame ${n}`))
  const audio = file => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name,duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim()
  const [codec, dur] = audio(path.join(dir, 'out', 'half.mp4')).split(',')
  assert.equal(codec, 'aac')
  assert.ok(Math.abs(Number(dur) - 2) < 0.06, `sound ${dur} s for a 2 s shot`)
  assert.equal(audio(path.join(dir, 'out', 'quiet.mp4')), '', 'a muted shot has no sound')
})

test('a blur box makes the footage under it unreadable and leaves the rest as it was', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir, 1)
  const box = { x: 0, y: 0, w: 320, h: 180 }
  const list = videoOf(dir, [{ name: 'b', props: plain(clip, { seconds: 1, samples: [{ t: 0, ...still, blur: [box] }] }) }])
  render(list, ['--still', '--at', '0.5'])
  const out = path.join(dir, 'out', 'b@0.5.png')
  const n = 15
  const srcIn = grey(clip, '320:180:0:0')[n]
  const srcOut = grey(clip, '320:180:320:180')[n]
  const inside = mad(grey(out, '320:180:0:0')[0], srcIn)
  const outside = mad(grey(out, '320:180:320:180')[0], srcOut)
  assert.ok(outside < 3, `the unblurred part stays the source (${outside})`)
  assert.ok(inside > 12, `the blurred part is far from the source (${inside})`)
})

test('a cover paints its box in its own colour, and one with no colour in the stage colour', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir, 1)
  const hide = [{ x: 0, y: 0, w: 320, h: 180, color: '#223344' }, { x: 320, y: 180, w: 320, h: 180 }]
  const list = videoOf(dir, [{ name: 'h', props: plain(clip, { seconds: 1, samples: [{ t: 0, ...still, hide }] }) }])
  render(list, ['--still', '--at', '0.5'])
  const px = (x, y) => spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(dir, 'out', 'h@0.5.png'), '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 }).stdout.toString('hex')
  assert.equal(px(100, 100), '223344')
  assert.equal(px(500, 300), '101010', 'the 06 stage colour')
})

test('the pane dim covers everything outside the target pane in the stage colour and leaves the pane as it was', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir, 1)
  const list = videoOf(dir, [{ name: 'p', props: plain(clip, { seconds: 1, samples: [{ t: 0, ...still, cam: { s: 1, tx: 0, ty: 0 }, frame: { x: 320, y: 0, w: 320, h: 360 } }] }) }])
  render(list, ['--still', '--at', '0.5'])
  const out = path.join(dir, 'out', 'p@0.5.png')
  const px = (x, y) => spawnSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 }).stdout.toString('hex')
  assert.equal(px(100, 300), '101010', 'outside the pane')
  assert.ok(mad(grey(out, '300:340:330:10')[0], grey(clip, '300:340:330:10')[15]) < 3, 'inside the pane the footage shows')
})

test('the camera moves the footage: a 2x push-in on the centre shows the centre of the source frame', LONG, () => {
  const dir = tmp()
  const clip = counterClip(dir, 1)
  const list = videoOf(dir, [{ name: 'c', props: plain(clip, { seconds: 1, samples: [{ t: 0, ...still, cam: { s: 2, tx: -320, ty: -180 } }] }) }])
  render(list, ['--still', '--at', '0.5'])
  const got = grey(path.join(dir, 'out', 'c@0.5.png'))[0]
  const want = grey(clip, '320:180:160:90')
  const n = nearest(got, want)
  assert.equal(n.frame, 15)
  assert.ok(n.best < 4, `the pushed-in picture is the centre of the source (${n.best})`)
  assert.ok(mad(got, grey(clip)[15]) > 4 * n.best, 'and not the whole frame')
})

test('sharp keeps the edges of upscaled pixel art hard', LONG, () => {
  const dir = tmp()
  const clip = path.join(dir, 'checker.mp4')
  // an 8 px checker at 64x36, upscaled ten times
  ff(['-f', 'lavfi', '-i', 'color=c=white:s=64x36:r=30:d=1', '-vf', "geq=lum='if(mod(floor(X/8)+floor(Y/8),2),235,16)':cb=128:cr=128,format=yuv444p", '-c:v', 'libx264', '-qp', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', clip])
  const list = videoOf(dir, [{ name: 'hard', props: plain(clip, { seconds: 1, sharp: true }) }, { name: 'soft', props: plain(clip, { seconds: 1 }) }])
  render(list, ['--still', '--at', '0.5'])
  const mid = file => {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }).stdout
    let n = 0
    for (const v of raw) if (v > 60 && v < 190) n++
    return n / raw.length
  }
  const hard = mid(path.join(dir, 'out', 'hard@0.5.png'))
  const soft = mid(path.join(dir, 'out', 'soft@0.5.png'))
  assert.ok(hard < 0.01, `sharp: ${hard} of the pixels are between the two greys`)
  assert.ok(soft > hard * 3, `without sharp the edges blur (${soft} vs ${hard})`)
})

test('muxSound lays the sound under the picture only when the media has sound', { skip: haveFfmpeg ? false : 'ffmpeg is not installed' }, () => {
  const dir = tmp()
  const pic = path.join(dir, 'pic.mp4')
  ff(['-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=1', '-c:v', 'libx264', pic])
  const silent = path.join(dir, 'silent.mp4')
  ff(['-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=1', '-c:v', 'libx264', silent])
  assert.equal(muxSound({ video: pic, media: silent, seconds: 1, out: path.join(dir, 'a.mp4') }), false)
  assert.equal(fs.existsSync(path.join(dir, 'a.mp4')), false)
})
