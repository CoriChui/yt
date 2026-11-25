// A video's Shorts look (video.json shorts.style) and the kit's geometry (config shorts.kit). The kit holds mechanics
// only: every face, colour, entrance, exit, easing and caption treatment comes from the style, and with no style a
// Short refuses to build (spec section 4). A style comes from the video's own bakeoff, picked by the owner.
import { validatePart } from '../../core/lib/validate.mjs'
import { faceOf } from '../hf/_shared/fonts.mjs'
import { TEXT_DEFAULTS } from './short-block.mjs'

export const NO_STYLE = 'this video has no shorts.style; a Short takes its look from the video\'s own style. Run the style bakeoff (skills/shorts/SKILL.md, step 2) and put the owner\'s pick in video.json shorts.style'

/** Every problem of a style: its schema, then a face that is not embedded or lacks the weight or stretch. */
export function styleProblems(style) {
  const out = validatePart('video', 'shortStyle', ['shorts', 'style'], style)
  if (out.length) return out
  const { family, weight, stretch } = style.face
  let face
  try {
    face = faceOf(family, 'face.family')
  } catch (e) {
    return [e.message.replace('look.motion.face.family', 'shorts.style.face.family')]
  }
  if (weight < face.weight[0] || weight > face.weight[1]) out.push(`shorts.style.face.weight is ${weight}; ${face.family} runs ${face.weight[0]} to ${face.weight[1]}`)
  if (stretch !== undefined) {
    if (!face.stretch) out.push(`shorts.style.face.stretch is ${stretch}; ${face.family} has no width axis`)
    else if (stretch < face.stretch[0] || stretch > face.stretch[1]) out.push(`shorts.style.face.stretch is ${stretch}; ${face.family} runs ${face.stretch[0]} to ${face.stretch[1]}`)
  }
  if (style.text?.mode === 'block') out.push(...textFaceProblems(style.text))
  return out
}

// the text block's face, weight and width, against the embedded face (defaults from lib/short-block.mjs TEXT_DEFAULTS)
function textFaceProblems(t) {
  const family = t.face ?? TEXT_DEFAULTS.face
  const weight = t.weight ?? TEXT_DEFAULTS.weight
  const stretch = t.stretch ?? TEXT_DEFAULTS.stretch
  let face
  try {
    face = faceOf(family, 'text.face')
  } catch (e) {
    return [e.message.replace('look.motion.text.face', 'shorts.style.text.face')]
  }
  const out = []
  if (weight < face.weight[0] || weight > face.weight[1]) out.push(`shorts.style.text.weight is ${weight}; ${face.family} runs ${face.weight[0]} to ${face.weight[1]}`)
  if (face.stretch && (stretch < face.stretch[0] || stretch > face.stretch[1])) out.push(`shorts.style.text.stretch is ${stretch}; ${face.family} runs ${face.stretch[0]} to ${face.stretch[1]}`)
  if (!face.stretch && t.stretch !== undefined) out.push(`shorts.style.text.stretch is ${stretch}; ${face.family} has no width axis`)
  return out
}

/** The video's style, checked. Throws NO_STYLE when there is none, and the problems when it is wrong. */
export function styleOf(config) {
  const style = config?.shorts?.style
  if (style === undefined || style === null) throw new Error(NO_STYLE)
  const p = styleProblems(style)
  if (p.length) throw new Error(p.join('\n'))
  return style
}

/** The kit geometry and limits (config shorts.kit). */
export const kitOf = (config) => config.shorts.kit

/** The word slot: under the spine when the Short has one (16 px below its cells). */
export function wordSlot(kit, { spine = false } = {}) {
  const s = kit.wordSlot
  return spine ? { y0: Math.max(s.y0, kit.spine.y + kit.spine.h + 16), y1: s.y1 } : { ...s }
}

/**
 * Whether a Short shot draws a type column or a counter: the kit pieces that sit in the word slot. Only then do captions
 * move to their own slot (captionSlot).
 */
export function hasWordSlotPieces(short) {
  return Object.values(short?.props?.beats ?? {}).some((b) => (b?.type?.length ?? 0) > 0 || !!b?.counter)
}

/**
 * Where a caption cue sits. A Short with a type column or a counter (opts.typed) puts captions in the kit's own caption
 * slot, a band under the hero panel's text and above the platform buttons, so they never share space with the type. A
 * Short without one, or a kit with no caption slot, keeps the word slot exactly as before.
 */
export function captionSlot(kit, { spine = false, typed = false } = {}) {
  return typed && kit.captionSlot ? { ...kit.captionSlot } : wordSlot(kit, { spine })
}

/** The style as CSS variables on :root: --s-<role> per palette role, the backdrop, the face, weight and stretch. */
export function styleCss(style) {
  const v = Object.entries(style.palette).map(([k, c]) => `--s-${k}:${c}`)
  v.push(`--s-backdrop-centre:${style.backdrop.centre}`, `--s-backdrop-edge:${style.backdrop.edge}`)
  v.push(`--s-face:'${style.face.family}'`, `--s-weight:${style.face.weight}`)
  if (style.face.stretch !== undefined) v.push(`--s-stretch:${style.face.stretch}%`)
  return `:root{${v.join(';')}}`
}
