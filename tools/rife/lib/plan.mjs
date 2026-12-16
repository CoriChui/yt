// The pure part of yt rife: which source frames each output frame comes from, where the picture jumps (a cut, a
// camera snap: never blend across it), which frames only repeat the one before, and the cache key of a smoothed clip.
// Nothing here runs a program; tools/rife/lib/run.mjs does that.
import crypto from 'node:crypto'

/** Below this blend weight an output frame is a plain copy of the nearer source frame. */
export const EDGE = 0.02

/** Defaults, overridable by video.json `rife` (config/defaults.json). */
export const DEFAULTS = { model: 'rife-v4.6', jumpDiff: 5, workers: 4, repeatLevel: 6, repeatPx: 3, maxGapFrames: 6 }

/** Output frame count of a slowed piece: durSec of source played at `speed`, at fps. */
export const outFrames = (durSec, speed, fps) => Math.max(1, Math.round((durSec / speed) * fps))

/**
 * One entry per output frame of a slowed piece. Output frame j shows source position j*speed (in source frames from
 * the piece's first frame). op 'copy' takes frame a as is; 'rife' asks the model for the frame alpha of the way from a
 * to a+1; 'hold' copies a because a+1 is across a jump. `last` is the last source frame there is.
 */
export function retimePlan({ durSec, speed, fps, last = Infinity, jumps = new Set() }) {
  const n = outFrames(durSec, speed, fps)
  const out = []
  for (let j = 0; j < n; j++) {
    const p = j * speed
    let a = Math.floor(p + 1e-9)
    let alpha = p - a
    if (a >= last) { a = last; alpha = 0 }
    if (alpha < EDGE) out.push({ j, op: 'copy', a })
    else if (alpha > 1 - EDGE) out.push({ j, op: 'copy', a: a + 1 })
    else if (jumps.has(a)) out.push({ j, op: 'hold', a })
    else out.push({ j, op: 'rife', a, b: a + 1, alpha: +alpha.toFixed(4) })
  }
  return out
}

/** Mean absolute difference of two gray frames of the same size (0..255). */
export function meanDiff(x, y) {
  let s = 0
  for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - y[i])
  return s / x.length
}

/** The frames a with a jump between a and a+1 (a cut or a snap the model would smear). */
export function jumpsFrom(grays, limit = DEFAULTS.jumpDiff) {
  const out = new Set()
  for (let a = 0; a + 1 < grays.length; a++) if (meanDiff(grays[a], grays[a + 1]) > limit) out.add(a)
  return out
}

/** True when y only repeats x: fewer than `px` pixels moved by more than `level`. */
export function repeats(x, y, { level = DEFAULTS.repeatLevel, px = DEFAULTS.repeatPx } = {}) {
  let moved = 0
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > level && ++moved >= px) return false
  return true
}

/** Per frame: does it repeat the one before? The first frame never does. */
export function repeatFlags(grays, opts) {
  return grays.map((g, i) => i > 0 && repeats(grays[i - 1], g, opts))
}

/** How many frames repeat the one before, and their share of all frames after the first. */
export function repeatCount(grays, opts) {
  const n = repeatFlags(grays, opts).filter(Boolean).length
  return { repeated: n, frames: grays.length, share: grays.length > 1 ? n / (grays.length - 1) : 0 }
}

/**
 * Fill a capture's repeated frames. times: each decoded frame's time (s); flags: repeatFlags of those frames;
 * jumps: indexes a where the picture jumps between key a and the next key. Output is constant rate at fps from the
 * first frame to the last. Each output frame copies a key that sits on it, or asks the model for the frame between
 * the keys around it, unless they are more than maxGap frames apart (a real pause: hold) or a jump lies between (hold).
 */
export function fillPlan({ times, flags, fps, jumps = new Set(), maxGap = DEFAULTS.maxGapFrames }) {
  const keys = times.map((t, i) => i).filter((i) => !flags[i])
  if (!keys.length) return []
  const t0 = times[0]
  const n = Math.max(1, Math.round((times[times.length - 1] - t0) * fps) + 1)
  const out = []
  let k = 0
  for (let j = 0; j < n; j++) {
    const T = t0 + j / fps
    while (k + 1 < keys.length && times[keys[k + 1]] <= T + 1e-6) k++
    const a = keys[k]
    const b = keys[k + 1]
    const ta = times[a]
    if (b === undefined || Math.abs(T - ta) < 0.5 / fps) { out.push({ j, op: 'copy', a }); continue }
    const tb = times[b]
    if (Math.abs(tb - T) < 0.5 / fps) { out.push({ j, op: 'copy', a: b }); continue }
    if ((tb - ta) * fps > maxGap + 1e-6 || jumps.has(a)) { out.push({ j, op: 'hold', a }); continue }
    out.push({ j, op: 'rife', a, b, alpha: +((T - ta) / (tb - ta)).toFixed(4) })
  }
  return out
}

/** Counts of a plan's ops. */
export function tally(plan) {
  const t = { frames: plan.length, copy: 0, rife: 0, hold: 0 }
  for (const p of plan) t[p.op]++
  return t
}

/**
 * The cache key of a smoothed piece: what the source is, where it starts, the speed, the rate, the model and the
 * program. Not the length: a piece is made a little longer than asked (see marginSec), and a beat that gets shorter
 * is cut from it. The output frames of a piece are the same at the start whatever its length.
 */
export function cacheKey({ source, inSec, speed, fps, model, binary }) {
  return crypto.createHash('sha1').update(JSON.stringify(['rife', 2, source, +inSec.toFixed(4), speed, fps, model, binary])).digest('hex').slice(0, 12)
}

/** Extra source seconds a cached piece is made with, so a beat that grows a little or shrinks still hits it. */
export const marginSec = (durSec) => Math.max(0.5, durSec * 0.25)
