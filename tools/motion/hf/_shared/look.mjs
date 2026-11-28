// The look on HyperFrames: config look.motion checked and resolved once, then written out as CSS variables. A shot
// reads colours from these variables and never types a colour of its own. The look upgrade numbers (light direction,
// shadow layers, glow) live in DEPTH below; their colours are look.motion.light, glow and shadow in config.
import { backdropOf } from '../../lib/backdrop.mjs'
import { FONT_RATIO } from '../../lib/layout.mjs'
import { faceOf } from './fonts.mjs'

const HEX = /^#[0-9a-f]{6}$/i
const COLORS = ['bg', 'panel', 'line', 'ink', 'dim', 'match', 'fail', 'accent']
const HIGHLIGHTS = ['fail', 'point', 'pass', 'quote', 'number']
// light, glow and shadow: a colour, or null for off (the 06 stage is flat). Missing is still a mistake.
const SINGLES = ['light', 'glow', 'shadow']
// each optional, a colour written #rrggbb: the 06 stage's words straight on the stage, numbers, the owner's mark, a card's bottom
const OPTIONAL = ['onStage', 'number', 'owner', 'panelFade']
// optional keys of colors: labels and units, the second surface layer, and the river mud on Dot (--c-mud, only when given)
const OPTIONAL_COLORS = ['muted', 'panelHi', 'mud']
const PAPER = ['sheet', 'ink', 'graphite', 'rule']

/**
 * The look upgrade numbers, read only inside _shared/ (kit.mjs surfaceHtml). Depth is shading only, from one light.
 * Lengths are in hundredths of the frame height unless they say px (design-box px); strengths are 0 to 1 of a look colour.
 */
export const DEPTH = Object.freeze({
  /** where the light comes from, as a step toward it: above and a little to the left. Every shadow falls the other way. */
  light: Object.freeze({ x: -0.35, y: -0.94 }),
  /** the lit edge: a hairline of the light colour along the edges that face the light */
  rim: Object.freeze({ px: 2, alpha: 0.24 }),
  /** a hairline of the light colour all round, so a surface keeps its outline on the dark backdrop */
  edge: 0.07,
  /** level 1 to 3: how much light colour pools on the lit side, and how far the shadows reach (1 = the layers as given) */
  levels: Object.freeze([
    Object.freeze({ sheen: 0.07, lift: 0.75 }),
    Object.freeze({ sheen: 0.11, lift: 1 }),
    Object.freeze({ sheen: 0.15, lift: 1.25 }),
  ]),
  /** three soft shadow layers, near to far: how far down (the sideways part follows the light), blur, strength */
  layers: Object.freeze([
    Object.freeze({ dy: 0.3, blur: 1, alpha: 0.6 }),
    Object.freeze({ dy: 1.6, blur: 3.6, alpha: 0.45 }),
    Object.freeze({ dy: 4.4, blur: 10, alpha: 0.35 }),
  ]),
  /** a faint glow behind the one hero object: blur, spread and strength */
  glow: Object.freeze({ blur: 12, spread: 1.5, alpha: 0.16 }),
})

const isObj = v => v && typeof v === 'object' && !Array.isArray(v)

/** What the look gets wrong, as sentences (empty when it is fine). */
export function lookProblems(look) {
  const p = []
  const l = isObj(look) ? look : {}
  for (const k of COLORS) if (!isObj(l.colors) || l.colors[k] === undefined) p.push(`look.motion.colors.${k} is missing`)
  for (const k of HIGHLIGHTS) if (!isObj(l.highlight) || l.highlight[k] === undefined) p.push(`look.motion.highlight.${k} is missing`)
  for (const k of SINGLES) if (l[k] !== null && !HEX.test(String(l[k]))) p.push(`look.motion.${k} ${l[k] === undefined ? 'is missing' : `"${l[k]}"`}: a colour written #rrggbb, or null for off`)
  // the 06 stage keys (look.motion.hf), each optional
  for (const k of OPTIONAL) if (l[k] !== undefined && !HEX.test(String(l[k]))) p.push(`look.motion.${k} "${l[k]}": a colour written #rrggbb`)
  for (const k of OPTIONAL_COLORS) if (isObj(l.colors) && l.colors[k] !== undefined && !HEX.test(String(l.colors[k]))) p.push(`look.motion.colors.${k} "${l.colors[k]}": a colour written #rrggbb`)
  for (const k of ['font', 'mono']) {
    try { faceOf(l[k], k) } catch (e) { p.push(e.message) }
  }
  // the sheets of paper of the Notes shot: four colours, all #rrggbb, when given
  if (l.paper !== undefined) for (const k of PAPER) if (!isObj(l.paper) || !HEX.test(String(l.paper[k]))) p.push(`look.motion.paper.${k} "${isObj(l.paper) ? l.paper[k] : l.paper}": a colour written #rrggbb`)
  // an optional accent face, always italic (the 06 stage has none: its accent is a colour)
  if (l.serif !== undefined) {
    try { faceOf(l.serif, 'serif', 'italic') } catch (e) { p.push(e.message) }
  }
  return p
}

/**
 * The width of an average character as a share of the font size, for the face the look draws `key` ('font' or 'mono') with:
 * the ratio measured for that face (fonts.json; Martian Mono at its width 112.5%). A look with no such embedded face gets the
 * Inter or JetBrains Mono number of FONT_RATIO, and the check that names the face stops the shot.
 */
export function ratioOf(look, key) {
  try { return faceOf(look?.[key], key).ratio } catch { return FONT_RATIO[key === 'mono' ? 'mono' : 'sans'] }
}

/** The look ready for a shot: the backdrop resolved, plus the faces its font and mono stacks draw with. Throws what lookProblems lists. */
export function lookOf(look) {
  const bad = lookProblems(look)
  if (bad.length) throw new Error(bad.join('; '))
  const serifFace = look.serif === undefined ? undefined : faceOf(look.serif, 'serif', 'italic')
  return { ...look, backdrop: backdropOf(look.backdrop), face: faceOf(look.font, 'font'), monoFace: faceOf(look.mono, 'mono'), serifFace }
}

/**
 * One :root rule: --c-<key> per colour, --h-<key> per highlight, --edge, and --light, --glow and --shadow for each of those
 * the look has on (a null is off, so the variable is not written). Also the 06 stage's --on-stage (words straight on the
 * stage), --num (numbers), --owner (the owner's mark), --panel-fade (a card's bottom), --c-muted (labels and units) and
 * --c-panel-hi (the second layer), which fall back to ink, the number highlight, ink, the panel, dim and the panel.
 */
export function cssVars(look) {
  const v = []
  const colors = { ...look.colors, muted: look.colors.muted ?? look.colors.dim, panelHi: look.colors.panelHi ?? look.colors.panel }
  const kebab = k => k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)
  for (const [k, x] of Object.entries(colors)) v.push(`--c-${kebab(k)}:${x}`)
  for (const [k, x] of Object.entries(look.highlight)) v.push(`--h-${k}:${x}`)
  for (const k of SINGLES) if (look[k]) v.push(`--${k}:${look[k]}`)
  v.push(`--edge:${look.backdrop.edge}`)
  v.push(`--on-stage:${look.onStage ?? look.colors.ink}`, `--num:${look.number ?? look.highlight.number}`, `--owner:${look.owner ?? look.colors.ink}`, `--panel-fade:${look.panelFade ?? look.colors.panel}`)
  if (look.paper) for (const k of PAPER) v.push(`--paper-${k}:${look.paper[k]}`)
  if (look.serifFace) v.push(`--serif:'${look.serifFace.family}'`)
  return `:root{${v.join(';')}}`
}
