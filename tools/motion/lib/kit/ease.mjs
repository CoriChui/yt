// Easing by kind of move, and the small helpers every move uses. Pure functions of time, so a render is deterministic.
// No imports: both motion engines use this file.
// Numbers: skills/motion-craft/numbers.md (measured on reference videos, not on this channel).

export const clamp01 = v => Math.min(1, Math.max(0, v))

/** a linear ramp 0 to 1 between a and b */
export const ramp = (t, a, b) => clamp01((t - a) / Math.max(1e-6, b - a))

/** a clamped linear map of t from [a, b] to [from, to] */
export const lerp = (t, a, b, from, to) => {
  const k = t <= a ? 0 : t >= b ? 1 : (t - a) / (b - a)
  return from + (to - from) * k
}

// polynomial curves as plain maths
const poly = n => x => Math.pow(x, n)
const easeOut = f => x => 1 - f(1 - x)
const easeInOut = f => x => (x < 0.5 ? f(2 * x) / 2 : 1 - f(2 * (1 - x)) / 2)

const SAMPLES = 11
const STEP = 1 / (SAMPLES - 1)

/**
 * A CSS-style cubic bezier easing (x1, y1, x2, y2): the y of the curve at a given x. Solves x(s) = x for the curve
 * parameter s by a sample table, Newton-Raphson steps, and binary subdivision when the slope is too flat.
 */
export function cubicBezier(x1, y1, x2, y2) {
  if (x1 === y1 && x2 === y2) return x => x
  const A = (a, b) => 1 - 3 * b + 3 * a
  const B = (a, b) => 3 * b - 6 * a
  const C = a => 3 * a
  const at = (s, a, b) => ((A(a, b) * s + B(a, b)) * s + C(a)) * s
  const slope = (s, a, b) => 3 * A(a, b) * s * s + 2 * B(a, b) * s + C(a)
  const table = Array.from({ length: SAMPLES }, (_, i) => at(i * STEP, x1, x2))

  const subdivide = (x, lo, hi) => {
    let s, d, i = 0
    do {
      s = lo + (hi - lo) / 2
      d = at(s, x1, x2) - x
      if (d > 0) hi = s
      else lo = s
    } while (Math.abs(d) > 1e-10 && ++i < 20)
    return s
  }
  const newton = (x, guess) => {
    for (let i = 0; i < 4; i++) {
      const m = slope(guess, x1, x2)
      if (m === 0) return guess
      guess -= (at(guess, x1, x2) - x) / m
    }
    return guess
  }
  const paramFor = x => {
    let start = 0
    let i = 1
    for (; i < SAMPLES - 1 && table[i] <= x; i++) start += STEP
    i--
    const guess = start + ((x - table[i]) / (table[i + 1] - table[i])) * STEP
    const m = slope(guess, x1, x2)
    if (m >= 0.001) return newton(x, guess)
    if (m === 0) return guess
    return subdivide(x, start, start + STEP)
  }
  return x => (x <= 0 ? 0 : x >= 1 ? 1 : at(paramFor(x), y1, y2))
}

const cubic = poly(3)
// 0 before the move and 1 after it, like cubicBezier
const held = f => x => (x <= 0 ? 0 : x >= 1 ? 1 : f(x))

/** one curve per kind of move, each 0 before 0 and 1 after 1. Opacity is never eased with a spring: use `ramp`. */
export const EASE = {
  inOut: held(easeInOut(cubic)), // morph, resize, card to chip
  out: held(easeOut(cubic)), // collapse, close a gap, label arrival
  expo: held(x => 1 - Math.pow(2, -10 * x)), // camera push, label arrival: fast start, long settle
  wipe: held(poly(2.2)), // wipe, disc grow: ease-in, no ease-out
  slide: cubicBezier(0.15, 0, 0.25, 1), // pan or slide: starts at full speed
  draw: cubicBezier(0.3, 0.3, 0.2, 1), // line draw: near linear, short brake
  fan: cubicBezier(0.35, 0.5, 0.55, 1), // layout reshuffle: hard start, long ease-out (fitted to the measured fan, the reference kit's 0.2, 0.6, 0.3, 1 is too fast)
  dolly: cubicBezier(0.25, 0.5, 0.35, 1), // big card drifting in: near linear, short tail
  linear: held(x => x),
}

/** eased progress of a move that starts at `at` and takes `dur` seconds */
export const mv = (t, at, dur, ease = 'out') => EASE[ease](ramp(t, at, at + dur))
