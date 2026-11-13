// The look on HyperFrames: config look.motion checked and resolved once, then written out as CSS variables. A shot
// reads colours from these variables and never types a colour of its own. The look upgrade numbers (light direction,
// shadow layers, glow) live in DEPTH below; their colours are look.motion.light, glow and shadow in config.
import { backdropOf } from '../../lib/backdrop.mjs'
import { faceOf } from './fonts.mjs'

const HEX = /^#[0-9a-f]{6}$/i
const COLORS = ['bg', 'panel', 'line', 'ink', 'dim', 'match', 'fail', 'accent']
const HIGHLIGHTS = ['fail', 'point', 'pass', 'quote', 'number']
const SINGLES = ['light', 'glow', 'shadow']

/**
 * The look upgrade numbers, read only inside _shared/ (kit.mjs surfaceHtml). Depth is shading only, from one light.
 * Lengths are in hundredths of the frame height unless they say px (design-box px); strengths are 0 to 1 of a look colour.
 */
export const DEPTH = Object.freeze({
  /** where the light comes from, as a step toward it: above and a little to the left. Every shadow falls the other way. */
  light: Object.freeze({ x: -0.35, y: -0.94 }),
  /** the lit edge: a hairline of the light colour along the edges that face the light */
  rim: Object.freeze({ px: 1.5, alpha: 0.1 }),
  /** a hairline of the light colour all round, so a surface keeps its outline on the dark backdrop */
  edge: 0.05,
  /** level 1 to 3: how much light colour pools on the lit side, and how far the shadows reach (1 = the layers as given) */
  levels: Object.freeze([
    Object.freeze({ sheen: 0.035, lift: 0.75 }),
    Object.freeze({ sheen: 0.055, lift: 1 }),
    Object.freeze({ sheen: 0.075, lift: 1.25 }),
  ]),
  /** three soft shadow layers, near to far: how far down (the sideways part follows the light), blur, strength */
  layers: Object.freeze([
    Object.freeze({ dy: 0.3, blur: 0.6, alpha: 0.35 }),
    Object.freeze({ dy: 1.2, blur: 2.4, alpha: 0.3 }),
    Object.freeze({ dy: 3.2, blur: 6.4, alpha: 0.25 }),
  ]),
  /** a faint glow behind the one hero object: blur, spread and strength */
  glow: Object.freeze({ blur: 8, spread: 0.5, alpha: 0.1 }),
})

const isObj = v => v && typeof v === 'object' && !Array.isArray(v)

/** What the look gets wrong, as sentences (empty when it is fine). */
export function lookProblems(look) {
  const p = []
  const l = isObj(look) ? look : {}
  for (const k of COLORS) if (!isObj(l.colors) || l.colors[k] === undefined) p.push(`look.motion.colors.${k} is missing`)
  for (const k of HIGHLIGHTS) if (!isObj(l.highlight) || l.highlight[k] === undefined) p.push(`look.motion.highlight.${k} is missing`)
  for (const k of SINGLES) if (!HEX.test(String(l[k]))) p.push(`look.motion.${k} ${l[k] === undefined ? 'is missing' : `"${l[k]}"`}: a colour written #rrggbb`)
  for (const k of ['font', 'mono']) {
    try { faceOf(l[k], k) } catch (e) { p.push(e.message) }
  }
  return p
}

/** The look ready for a shot: the backdrop resolved, plus the faces its font and mono stacks draw with. Throws what lookProblems lists. */
export function lookOf(look) {
  const bad = lookProblems(look)
  if (bad.length) throw new Error(bad.join('; '))
  return { ...look, backdrop: backdropOf(look.backdrop), face: faceOf(look.font, 'font'), monoFace: faceOf(look.mono, 'mono') }
}

/** One :root rule: --c-<key> per colour, --h-<key> per highlight, --light, --glow, --shadow and --edge. */
export function cssVars(look) {
  const v = []
  for (const [k, x] of Object.entries(look.colors)) v.push(`--c-${k}:${x}`)
  for (const [k, x] of Object.entries(look.highlight)) v.push(`--h-${k}:${x}`)
  v.push(`--light:${look.light}`, `--glow:${look.glow}`, `--shadow:${look.shadow}`, `--edge:${look.backdrop.edge}`)
  return `:root{${v.join(';')}}`
}
