// Track files (yt motion track): reading one, the box at a time, and the rect a scene draws for it.
// The format is in docs/how-to/track-an-object.md. frames: [t, x, y, w, h, score], t in seconds from the range start,
// the box in the media's own pixels (x, y top left). Pure functions, so a scene and a test use the same maths.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The venv Python of the tracker (opencv-contrib-python-headless). YT_TRACK_PYTHON overrides it. */
export const TRACK_PYTHON = (env = process.env, home = os.homedir()) => env.YT_TRACK_PYTHON || path.join(home, 'Library', 'Caches', 'yt', 'motion', 'track', 'bin', 'python')
// Here and not in doctor/lib/checks.mjs: a scene imports this file, and the scene's code key follows every import, so
// pulling the doctor in made the Focus key cover most of the repo (every unrelated edit redrew every focus shot).
export const TRACK_FIX = 'uv venv ~/Library/Caches/yt/motion/track --python 3.11 && VIRTUAL_ENV=~/Library/Caches/yt/motion/track uv pip install "opencv-contrib-python-headless==5.1.0.95" numpy'

/** "x,y,w,h" as four numbers, or an error that says what to give. */
export function parseSeed({ seed, point, size }) {
  const nums = (s, n, what) => {
    const v = String(s).split(',').map(Number)
    if (v.length !== n || v.some((x) => !Number.isFinite(x))) throw new Error(`${what} needs ${n} numbers separated by commas`)
    return v
  }
  if (seed !== undefined) {
    const b = nums(seed, 4, '--seed (x,y,w,h)')
    if (b[2] <= 0 || b[3] <= 0) throw new Error('--seed has no size: w and h must be above 0')
    return b
  }
  if (point !== undefined && size !== undefined) {
    const [px, py] = nums(point, 2, '--point (x,y)')
    const [w, h] = nums(size, 2, '--size (w,h)')
    if (w <= 0 || h <= 0) throw new Error('--size has no size: w and h must be above 0')
    return [px - w / 2, py - h / 2, w, h]
  }
  throw new Error('give the object: --seed x,y,w,h (its box), or --point x,y with --size w,h (its centre and size), in the media\'s pixels')
}

/** Reads and checks a track file. Throws a plain sentence when it is not one. */
export function readTrack(file) {
  let t
  try { t = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { throw new Error(`${file} is not a readable track file (${e.message})`) }
  if (t?.version !== 1 || !Array.isArray(t.frames) || !t.frames.length) throw new Error(`${file} is not a track file (version 1 with frames)`)
  for (const f of t.frames) if (!Array.isArray(f) || f.length < 5 || f.slice(0, 5).some((v) => !Number.isFinite(v))) throw new Error(`${file} has a bad frame row: ${JSON.stringify(f)}`)
  return t
}

/** The box at time t (seconds from the range start): { x, y, w, h }, blended between frames. Before the first frame it holds the first, after the last the last. */
export function boxAt(track, t) {
  const F = track.frames
  if (t <= F[0][0]) return { x: F[0][1], y: F[0][2], w: F[0][3], h: F[0][4] }
  const last = F[F.length - 1]
  if (t >= last[0]) return { x: last[1], y: last[2], w: last[3], h: last[4] }
  let lo = 0, hi = F.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m][0] <= t) lo = m; else hi = m }
  const k = (t - F[lo][0]) / (F[hi][0] - F[lo][0])
  const mix = (i) => F[lo][i] + (F[hi][i] - F[lo][i]) * k
  return { x: mix(1), y: mix(2), w: mix(3), h: mix(4) }
}

/**
 * The rect a scene draws at time t. A track is in the media's pixels; a scene draws in its frame. `fit` is where the media sits
 * in the frame ({ x, y, w, h }, as the Focus scene's `fit`), `cam` the shot's camera at that time ({ s, tx, ty }: translate, then
 * scale from the top left, as focusAt gives it). With cam the rect is where the object is on screen after the camera; leave cam
 * out when the rect is drawn inside the camera's own layer (the Focus scene does). `pad` grows the box by that many frame px.
 * Returns null when the track was lost before t.
 */
export function rectAt(track, t, { fit, cam = null, pad = 0, media = { width: track.width, height: track.height } }) {
  if (track.lost && t > track.frames[track.frames.length - 1][0] + 1e-6) return null
  const b = boxAt(track, t)
  const kx = fit.w / media.width, ky = fit.h / media.height
  let r = { x: fit.x + b.x * kx, y: fit.y + b.y * ky, w: b.w * kx, h: b.h * ky }
  if (cam) r = { x: r.x * cam.s + cam.tx, y: r.y * cam.s + cam.ty, w: r.w * cam.s, h: r.h * cam.s }
  return { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad }
}

/**
 * A shot's props with each `follow` entry's `file` (a track file, relative to the motion list) read into `track`, so the render's
 * cache key and the scene see the track itself. Entries that already carry a `track` are kept. Throws when a file is not a track.
 */
export function inlineFollow(props, resolve) {
  if (!Array.isArray(props?.follow)) return props
  const follow = props.follow.map((f) => {
    if (!f || f.track || !f.file) return f
    const { file, ...rest } = f
    const t = readTrack(resolve(file))
    return { ...rest, track: { version: 1, id: t.id, width: t.width, height: t.height, ok: t.ok, lost: t.lost, frames: t.frames } }
  })
  return { ...props, follow }
}

/** What Focus follow entries must be, as sentences (empty when fine). */
export function followProblems(follow) {
  if (follow === undefined) return []
  if (!Array.isArray(follow)) return ['follow is a list of { file | track, offset?, pad?, spot? }']
  const out = []
  follow.forEach((f, i) => {
    if (!f || typeof f !== 'object') return out.push(`follow[${i}] is { file | track, offset?, pad?, spot? }`)
    if (!f.track && typeof f.file !== 'string') out.push(`follow[${i}] needs file (a track file from yt motion track)`)
    if (f.track && !(f.track.version === 1 && Array.isArray(f.track.frames) && f.track.frames.length && Number.isFinite(f.track.width) && Number.isFinite(f.track.height))) out.push(`follow[${i}].track is not a track (version 1 with frames, width and height)`)
    for (const k of ['offset', 'pad', 'at']) if (f[k] !== undefined && !Number.isFinite(f[k])) out.push(`follow[${i}].${k} is a number`)
  })
  return out
}
