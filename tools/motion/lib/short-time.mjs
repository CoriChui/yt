// Frame maths for the Shorts kit. Every kit piece is a list of [frame, props] steps (data-frames), so a seek to any frame
// is exact and a hold is still. A piece that steps runs on the style's stepped clock (shorts.style motion.clockFps).
const clamp = (x) => Math.min(1, Math.max(0, x))

/** The easings a style may name (schema video.schema.json, shortStyle motion.easeIn and easeOut). Each clamps to 0..1. */
export const EASES = Object.freeze({
  linear: (x) => clamp(x),
  cubicIn: (x) => clamp(x) ** 3,
  cubicOut: (x) => 1 - (1 - clamp(x)) ** 3,
  cubicInOut: (x) => { x = clamp(x); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2 },
  expoIn: (x) => { x = clamp(x); return x <= 0 ? 0 : 2 ** (10 * x - 10) - (1 - x) * 2 ** -10 },
  expoOut: (x) => { x = clamp(x); return x >= 1 ? 1 : 1 - 2 ** (-10 * x) + x * 2 ** -10 },
  quartOut: (x) => 1 - (1 - clamp(x)) ** 4,
})

/** An easing by its style name. */
export function ease(name) {
  if (!Object.hasOwn(EASES, name)) throw new Error(`ease "${name}" is not one of ${Object.keys(EASES).join(', ')}`)
  return EASES[name]
}

/** The shot frame of second `t`. */
export const frameOf = (t, fps = 30) => Math.round(t * fps)

/** `n` frames of the stepped clock (clockFps) from second `t`, on whole shot frames. */
export const steps = (t, n, { fps = 30, clockFps }) => Array.from({ length: n }, (_, i) => frameOf(t, fps) + Math.round((i * fps) / clockFps))

/** One [frame, props] entry a frame from t0 to t1: fn(eased u), the last one at u = 1. */
export function anim(t0, t1, fn, easeFn = EASES.linear, fps = 30) {
  const a = frameOf(t0, fps)
  const b = frameOf(t1, fps)
  const out = []
  for (let k = a; k <= b; k++) out.push([k, fn(easeFn((k - a) / Math.max(1, b - a)))])
  return out
}

/** A seeded random source (mulberry32): numbers in 0..1, the same for the same seed. */
export function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
