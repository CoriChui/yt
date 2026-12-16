// The fast path for a plain Focus shot: footage on the backdrop with no designed overlay. HyperFrames draws such a shot by
// starting Chrome for every frame; this draws the same picture with ffmpeg: the backdrop (and the window's soft shadow) as
// one still, the clip scaled to its window with rounded corners laid over it, the clip's sound muxed under it as before.
// A shot with a camera move, a spotlight, a ring, a cover, a blur, a pane dim, a fade, a band, a drift, a pop card, a
// tracked ring, a reframe or a rules overlay stays on HyperFrames (fastFocusProblem says why).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { FF_THREADS } from '../../core/lib/ffthreads.mjs'
import { acquireRenderLock } from '../../core/lib/render-lock.mjs'
import { MotionError } from './errors.mjs'
import { focusDraw } from './focus-move.mjs'
import { gameSound, hfFrame, muxSound, wholeFrameSec } from './hf-shot.mjs'
import { lookOf } from '../hf/_shared/look.mjs'

const fail = m => { throw new MotionError(m) }

// props that put something over or on the footage, or move the camera, in any form
const DESIGNED = ['pop', 'follow', 'reframe', 'fade', 'topBand', 'drift', 'spot', 'kind', 'kindAt', 'spotAt', 'camFrom', 'camAt', 'camDur', 'bottom', 'top', 'rule']

/** Why a shot cannot take the fast path (a sentence), or null when it can. `t` is a render.mjs job ({ comp, props }). */
export function fastFocusProblem(t) {
  const props = t?.props
  if (t?.comp !== 'Focus' || !props) return `the scene is ${t?.comp}, not Focus`
  if (typeof props.video !== 'string' || !props.video) return 'no clip'
  if (props.rules === true) return 'a rules overlay is drawn on it'
  for (const k of DESIGNED) {
    const v = props[k]
    if (v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length)) return `it has ${k}`
  }
  if (!props.fit || !(props.fit.w > 0) || !(props.fit.h > 0)) return 'no fit'
  let look
  try { look = lookOf(props.theme) } catch (e) { return `the look is not usable (${e.message})` }
  if (look.backdrop.grid) return 'the backdrop has a grid'
  const fps = props.format?.fps
  const frames = Math.max(1, Math.round(props.seconds * fps))
  for (let f = 0; f < frames; f++) {
    const d = focusDraw({ ...props, seconds: props.seconds }, f / fps)
    if (d.blur.length || d.hide.length || d.lines.length || d.rings.length || d.pane) return 'it has a mark, cover, blur or pane dim on the footage'
    if (d.dz !== 1 || d.cam.s !== 1 || d.cam.tx !== 0 || d.cam.ty !== 0) return 'the camera moves or zooms'
  }
  return null
}

const hex = c => `0x${c.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** The backdrop of lib/backdrop.mjs backdropCss as a W x H rgb24 buffer (an ellipse of 46.9% x 75% of the frame at cy, stops on a power curve). */
export function backdropRgb(b, W, H) {
  const stops = Array.from({ length: 11 }, (_, i) => {
    const k = (i / 10) ** b.vignette
    return b.centreRgb.map((v, j) => Math.round(v + (b.edgeRgb[j] - v) * k))
  })
  const rx = 0.469 * W
  const ry = 0.75 * H
  const cx = W / 2
  const cy = b.cy * H
  const out = Buffer.alloc(W * H * 3)
  // the colour depends on the distance only: a table of 4096 steps
  const N = 4096
  const table = new Uint8Array((N + 1) * 3)
  for (let n = 0; n <= N; n++) {
    const pos = (n / N) * 10
    const i = Math.min(9, Math.floor(pos))
    const u = pos - i
    for (let j = 0; j < 3; j++) table[n * 3 + j] = Math.round(stops[i][j] + (stops[i + 1][j] - stops[i][j]) * u)
  }
  let o = 0
  for (let y = 0; y < H; y++) {
    const dy = (y + 0.5 - cy) / ry
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / rx
      const n = Math.round(Math.min(1, Math.sqrt(dx * dx + dy * dy)) * N)
      out[o++] = table[n * 3]
      out[o++] = table[n * 3 + 1]
      out[o++] = table[n * 3 + 2]
    }
  }
  return out
}

/** A gray8 coverage buffer of width x height with the rounded rectangle `r` ({ x, y, w, h }, any real numbers) filled, edges antialiased. */
export function roundedMask(width, height, r, radius) {
  const out = Buffer.alloc(width * height)
  const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2))
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const hx = r.w / 2 - rad
  const hy = r.h / 2 - rad
  const x0 = Math.max(0, Math.floor(r.x) - 1)
  const x1 = Math.min(width, Math.ceil(r.x + r.w) + 1)
  const y0 = Math.max(0, Math.floor(r.y) - 1)
  const y1 = Math.min(height, Math.ceil(r.y + r.h) + 1)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const qx = Math.abs(x + 0.5 - cx) - hx
      const qy = Math.abs(y + 0.5 - cy) - hy
      // signed distance to the rounded rectangle: negative inside
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad
      out[y * width + x] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - d)))
    }
  }
  return out
}

const pnm = (kind, width, height, data) => Buffer.concat([Buffer.from(`${kind}\n${width} ${height}\n255\n`), data])

function ff(run, args, what) {
  const r = run('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  if (r.error || r.status !== 0) fail(`${what}: ${String(r.stderr || r.error?.message || '').trim().split('\n').slice(0, 4).join('\n')}`)
}

function clipMatrix(file, run) {
  const r = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_space', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const s = String(r.stdout ?? '').trim()
  // an untagged clip is read as bt709 (what a browser does for a clip of this size), a tagged one as it says
  return !s || s === 'unknown' || s === 'bt709' ? 'bt709' : 'auto'
}

/** The ffmpeg arguments of the encode, for tests: the plate (a looped still), the clip, the optional corner mask. */
export function encodeArgs({ plate, clip, mask, out, win, frame, fps, frames, rate, sharp, crf, preset, matrix }) {
  const flags = sharp ? 'neighbor' : 'bicubic'
  const chain = [
    `[1:v]setpts=PTS/${rate}`,
    `fps=${fps}:round=down`,
    `scale=${win.w}:${win.h}:flags=${flags}:in_color_matrix=${matrix}:out_range=full`,
    'format=rgba',
    `tpad=stop_mode=clone:stop=${frames}`,
  ].join(',')
  const lines = [`${chain}[v]`]
  let top = '[v]'
  if (mask) {
    lines.push('[2:v]format=gray[m]', '[v][m]alphamerge[vr]')
    top = '[vr]'
  }
  lines.push(`[0:v]${top}overlay=${win.x}:${win.y}:format=auto:shortest=0,scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuv420p[o]`)
  return [
    '-loop', '1', '-framerate', String(fps), '-i', plate,
    '-i', clip,
    ...(mask ? ['-loop', '1', '-framerate', String(fps), '-i', mask] : []),
    '-filter_complex', lines.join(';'),
    '-map', '[o]', '-frames:v', String(frames), '-r', String(fps),
    '-c:v', 'libx264', '-crf', String(crf), '-preset', preset, '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-threads', String(FF_THREADS), '-movflags', '+faststart', out,
  ]
}

/**
 * Renders a plain Focus job to t.file with ffmpeg: the same file, key and layout list the HyperFrames render writes.
 * `t` is a render.mjs job; `profile` its profile. Throws a MotionError that starts with the shot's name.
 */
export function renderFastFocus({ t, profile, publicDir, run = spawnSync }) {
  // the shared render lock, as a HyperFrames render holds it: one heavy render at a time
  const release = acquireRenderLock(`a render of ${t.file}`)
  try {
    drawFastFocus({ t, profile, publicDir, run })
  } finally {
    release()
  }
}

function drawFastFocus({ t, profile, publicDir, run }) {
  const { props } = t
  const fps = props.format.fps
  const frame = { ...hfFrame(props.format, profile), fps }
  const seconds = wholeFrameSec(props.seconds, fps)
  const frames = Math.max(1, Math.round(seconds * fps))
  const look = lookOf(props.theme)
  const b = look.backdrop
  const W = frame.width
  const H = frame.height
  // the page is laid out at the cut's size and scaled to the frame; k is the 1080p scale the look's sizes use
  const s = W / props.format.width
  const k = props.format.height / 1080
  const stage = props.stage === true
  const win = { x: Math.round(props.fit.x * s), y: Math.round(props.fit.y * s), w: Math.max(2, Math.round(props.fit.w * s)), h: Math.max(2, Math.round(props.fit.h * s)) }
  const radius = stage ? b.radius * k * s : 0
  const clip = path.join(publicDir, props.video)
  if (!fs.existsSync(clip)) fail(`${t.shot.name}: the clip ${clip} is not there`)
  const rate = props.videoRate ?? props.rate ?? 1
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-focus-fast-'))
  const part = `${t.file}.part${path.extname(t.file)}`
  try {
    fs.mkdirSync(path.dirname(t.file), { recursive: true })
    // the plate: backdrop, and the window's soft shadow when the look has one
    fs.writeFileSync(path.join(tmp, 'bg.ppm'), pnm('P6', W, H, backdropRgb(b, W, H)))
    const plate = path.join(tmp, 'plate.png')
    if (stage && look.shadow) {
      const dy = b.shadow.dy * k * s
      fs.writeFileSync(path.join(tmp, 'shadow.pgm'), pnm('P5', W, H, roundedMask(W, H, { x: win.x, y: win.y + dy, w: win.w, h: win.h }, radius)))
      const sigma = Math.max(0.1, b.shadow.blur * k * s)
      const hexColor = hex(look.shadow.slice(1).match(/../g).map(v => parseInt(v, 16)))
      ff(run, ['-i', path.join(tmp, 'bg.ppm'), '-i', path.join(tmp, 'shadow.pgm'), '-filter_complex',
        `[1:v]format=gray,gblur=sigma=${sigma},lut=y=val*${b.shadow.alpha}[a];color=c=${hexColor}:s=${W}x${H},format=rgba[c];[c][a]alphamerge[sh];[0:v]format=rgba[bg];[bg][sh]overlay=format=auto,format=rgb24`,
        '-frames:v', '1', plate], `${t.shot.name}: the backdrop could not be drawn`)
    } else {
      ff(run, ['-i', path.join(tmp, 'bg.ppm'), '-frames:v', '1', plate], `${t.shot.name}: the backdrop could not be drawn`)
    }
    let mask = null
    if (radius > 0) {
      mask = path.join(tmp, 'win.pgm')
      fs.writeFileSync(mask, pnm('P5', win.w, win.h, roundedMask(win.w, win.h, { x: 0, y: 0, w: win.w, h: win.h }, radius)))
    }
    ff(run, encodeArgs({ plate, clip, mask, out: part, win, frame, fps, frames, rate, sharp: props.sharp === true, crf: profile.crf, preset: profile.preset, matrix: clipMatrix(clip, run) }), `${t.shot.name}: ffmpeg could not draw the shot`)
    // the clip's sound goes under the picture as the HyperFrames render does it
    const sound = props.mute === true ? null : gameSound({ ...props, rate: rate })
    if (sound) {
      const withSound = `${t.file}.sound${path.extname(t.file)}`
      try {
        if (muxSound({ video: part, media: path.join(publicDir, sound.media), rate: sound.rate ?? 1, from: sound.from ?? 0, seconds, out: withSound, run })) fs.renameSync(withSound, part)
      } finally {
        fs.rmSync(withSound, { force: true })
      }
    }
    fs.renameSync(part, t.file)
    // a plain Focus page has no text and no box to measure: the layout list is empty
    const { size, mtimeMs } = fs.statSync(t.file)
    fs.writeFileSync(`${t.file}.layout.json`, JSON.stringify({ samples: [], source: { size, mtimeMs } }))
  } finally {
    fs.rmSync(part, { force: true })
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
