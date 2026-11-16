// The portrait (Shorts) look as the scenes and the checks read it: the phone safe box, the caption band and the look values,
// all from config shorts, so an owner's change to the vertical look is a config edit. Also what a portrait Card or Lines
// cannot hold yet. Pure.
import { rowsOf, stack } from './layout.mjs'

/** { safeBox, captionBand, look } of config.shorts: the props a portrait shot carries as `portrait`. */
export function portraitOf(config) {
  const s = config.shorts
  return { safeBox: s.safeBox, captionBand: s.captionBand, look: s.look }
}

/** Whether a frame ({ width, height }) is portrait (taller than wide). */
export const isPortrait = (f) => Boolean(f) && f.height > f.width

/**
 * Why a portrait Card or Lines cannot be drawn, as sentences: a heading or more than 3 words over all lines, or one of the 06
 * devices (a dot leader value, an F row, the owner's mark). Lint (roughcut short-lint.mjs) and the scene prop checks share it.
 */
export function portraitTextProblems(props, comp = 'Card') {
  const out = []
  const lines = Array.isArray(props.lines) ? props.lines : []
  const n = lines.reduce((a, l) => a + String(l?.text ?? '').split(/\s+/).filter(Boolean).length, 0)
  const heading = typeof props.heading === 'string' && props.heading.trim() !== ''
  if (heading || n > 3) out.push(`a portrait ${comp} holds 0 to 3 words and no heading (this one has ${n} words)`)
  if (props.ownerMark !== undefined || lines.some((l) => l?.value !== undefined || l?.fails !== undefined || l?.ownerMark !== undefined)) out.push('the 06 devices are not drawn in a portrait cut yet')
  return out
}

/**
 * Lines of text stacked at one size inside a box (design units): the largest size up to maxSize at which the whole stack
 * fits (lib/layout.mjs stack, then the smallest of its sizes for every line), vertically centred.
 * Returns { size, items: [{ y, h, rows }] } with y from the box top.
 */
export function uniformStack(texts, { w, h, ratio, maxSize, gap = 0.5, lh = 1.25 }) {
  if (!texts.length) return { size: 0, items: [] }
  const size = Math.min(...stack(texts, { w, h, margin: 0, grow: true, ratio, maxSize, gap, lh }).map((b) => b.size))
  const g = Math.round(size * gap)
  const rows = texts.map((t) => rowsOf(t, size, w, ratio))
  const heights = rows.map((r) => r * size * lh)
  const total = heights.reduce((a, b) => a + b, 0) + g * (texts.length - 1)
  let y = Math.round((h - total) / 2)
  const items = texts.map((_, i) => {
    const it = { y, h: heights[i], rows: rows[i] }
    y += heights[i] + g
    return it
  })
  return { size, items }
}
