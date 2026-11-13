// Easing by kind of move, and the small helpers every move uses. Pure functions of time, so a render is deterministic.
// Numbers: skills/motion-craft/numbers.md (measured on reference videos, not on this channel).
import { Easing, interpolate } from 'remotion'

export const clamp01 = v => Math.min(1, Math.max(0, v))

/** a linear ramp 0 to 1 between a and b */
export const ramp = (t, a, b) => clamp01((t - a) / Math.max(1e-6, b - a))

/** a clamped linear map of t from [a, b] to [from, to] */
export const lerp = (t, a, b, from, to) => interpolate(t, [a, b], [from, to], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })

/** one curve per kind of move. Opacity is never eased with a spring: use `ramp`. */
export const EASE = {
  inOut: Easing.inOut(Easing.cubic), // morph, resize, card to chip
  out: Easing.out(Easing.cubic), // collapse, close a gap, label arrival
  wipe: Easing.in(Easing.poly(2.2)), // wipe, disc grow: ease-in, no ease-out
  slide: Easing.bezier(0.15, 0, 0.25, 1), // pan or slide: starts at full speed
  draw: Easing.bezier(0.3, 0.3, 0.2, 1), // line draw: near linear, short brake
  fan: Easing.bezier(0.35, 0.5, 0.55, 1), // layout reshuffle: hard start, long ease-out (fitted to the measured fan, the reference kit's 0.2, 0.6, 0.3, 1 is too fast)
  dolly: Easing.bezier(0.25, 0.5, 0.35, 1), // big card drifting in: near linear, short tail
  linear: x => x,
}

/** eased progress of a move that starts at `at` and takes `dur` seconds */
export const mv = (t, at, dur, ease = 'out') => EASE[ease](ramp(t, at, at + dur))
