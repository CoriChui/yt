// The motion token table: the look in numbers. Durations in seconds, shares as 0 to 1, springs as Remotion configs.
// A channel overrides single numbers in config motion.tokens (mergeTokens). No colours here: colours come from the theme.
// Provisional, like every look number: measured on reference videos and one reference kit, not on this channel yet.
import { clamp01 } from './ease.mjs'

export const TOKENS = {
  /** seconds by kind of move; a bigger move takes longer */
  dur: { tile: 0.2, label: 0.35, strip: 0.42, gap: 0.43, draw: 0.48, card: 0.57, dolly: 0.67, layout: 0.88, dim: 0.3, wipe: 0.34, push: 0.5, carry: 0.57 },
  /** opacity ramp seconds by kind (linear, never a spring) */
  fade: { tile: 0.1, label: 0.3, card: 0.27, big: 0.27, strip: 0.2, layout: 0.36 },
  /** start blur in px at a 1920 design box, by kind */
  soft: { tile: 3, label: 7, card: 7, big: 5, strip: 4, layout: 9 },
  spring: {
    tile: { mass: 1, stiffness: 300, damping: 22 }, // 6 to 7 percent overshoot: small tiles only
    calm: { mass: 1, stiffness: 170, damping: 28 }, // over-damped: lands flat
  },
  stagger: { letter: 1 / 60, sibling: 0.33, crowdTotal: 1, follow: 0.1, voiceLead: 0.15 },
  text: { blur: 7, trackEm: 0.09, rise: 7, opacitySec: 0.3, blurSec: 0.35, trackSec: 0.25 },
  /** blur px per px/s of speed (design box), and its cap */
  motionBlur: { k: 0.01, max: 8 },
  /** share of the frame width a held thing creeps in 0.64 s while it holds (the measured carousel hold is 1.5 percent) */
  creep: 0.015,
  /** drift: scale growth per second. `rate` on any designed hold, `peak` on a story peak. Nothing may ask for more. */
  drift: { rate: 0.005, peak: 0.02 },
  /** old things drop to this level while the new one is marked (designed text holds only, never footage) */
  dim: 0.3,
  grain: 0.02,
  /** a designed hold may sit near-still this long; after it something drifts, builds or pulses */
  deadSec: 4,
  transitions: { budget: 3 },
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v)
const merge = (a, b) => {
  const out = { ...a }
  for (const [k, v] of Object.entries(b ?? {})) out[k] = isObj(v) && isObj(a?.[k]) ? merge(a[k], v) : v
  return out
}

/** the default table with a channel's overrides (config motion.tokens) on top. The default is never changed. */
export const mergeTokens = (over, base = TOKENS) => merge(base, isObj(over) ? over : {})

/** seconds of a move that covers `frac` of the frame: about 200 ms for 5 percent, 450 ms for 30 percent, 900 ms for a layout change */
export const durFor = frac => 0.2 + 0.85 * clamp01(frac)

/**
 * The drift rate (scale per second) for a hold. A scene may ask for a rate (`rate`), or a story peak (`peak`); the asked rate is held
 * to the config cap: `drift.rate` on a plain hold, `drift.peak` on a peak. No ask means the cap's own value. Negative is 0.
 */
export function driftRate(tok = TOKENS, o = {}) {
  const cap = o.peak ? tok.drift.peak : tok.drift.rate
  if (o.rate === undefined || o.rate === null) return cap
  return Math.max(0, Math.min(cap, o.rate))
}

/** what a token table gets wrong against the spec (the list is empty when it is fine) */
export function tokenProblems(tok) {
  const p = []
  if (!(tok.dim >= 0.2 && tok.dim <= 0.4)) p.push(`dim ${tok.dim}: keep it between 0.2 and 0.4 (the measured level is 0.25 to 0.3)`)
  if (!(tok.drift.rate >= 0 && tok.drift.rate <= 0.01)) p.push(`drift.rate ${tok.drift.rate}: a plain hold drifts at most 0.01 a second`)
  if (!(tok.drift.peak >= tok.drift.rate && tok.drift.peak <= 0.03)) p.push(`drift.peak ${tok.drift.peak}: a story peak drifts at most 0.03 a second and never less than the plain rate`)
  for (const [k, v] of Object.entries(tok.dur)) if (!(v >= 0.1 && v <= 1.5)) p.push(`dur.${k} ${v}: keep a move between 0.1 and 1.5 s`)
  if (!(tok.grain >= 0 && tok.grain <= 0.05)) p.push(`grain ${tok.grain}: keep it between 0 and 0.05`)
  if (!(tok.transitions.budget >= 0)) p.push('transitions.budget: a number from 0')
  return p
}

/**
 * The token table from config `motion`: the flat keys (drift, peakDrift, grain, deadSec, transitions.budget) first, then
 * `motion.tokens` on top (a channel's own overrides). The renderer passes the result to a scene as its `tokens` prop.
 */
export function tokensFromConfig(motion) {
  const m = motion ?? {}
  const flat = {}
  if (m.drift !== undefined || m.peakDrift !== undefined) flat.drift = { ...(m.drift !== undefined ? { rate: m.drift } : {}), ...(m.peakDrift !== undefined ? { peak: m.peakDrift } : {}) }
  if (m.grain !== undefined) flat.grain = m.grain
  if (m.deadSec !== undefined) flat.deadSec = m.deadSec
  if (m.transitions?.budget !== undefined) flat.transitions = { budget: m.transitions.budget }
  return mergeTokens(m.tokens, mergeTokens(flat))
}
