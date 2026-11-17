// The type column of a Short: how big a line is and where it sits. Pure layout; the look (face, advance, line box) comes
// from the video's shorts.style, the geometry from config shorts.kit.
import { wordSlot } from './short-style.mjs'

/**
 * The size that fills the column with `text` (the face's advance per character), capped at kit.sizeCap and at the word
 * slot's height (one line box fits the slot, so a line never rises past the safe box's top).
 */
export function fitSize(text, kit, style, { spine = false } = {}) {
  const width = kit.column.x1 - kit.column.x0
  const slot = wordSlot(kit, { spine })
  const size = Math.min(kit.sizeCap, (slot.y1 - slot.y0) / style.face.lineBox, width / (text.length * style.face.advance))
  if (size < kit.minTextPx) throw new Error(`"${text}" is ${text.length} characters; at ${Math.round(size)} px it reads under ${kit.minTextPx} px. Shorten the key phrase (at most 3 words)`)
  return size
}

/** Lines stacked upward from the word slot's bottom, kit.lineGap apart: [{ text, size, x, y, w, h }], y the box top. */
export function typeLayout(lines, kit, style, { spine = false } = {}) {
  let bottom = wordSlot(kit, { spine }).y1
  const out = []
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    const size = l.size ?? fitSize(l.text, kit, style, { spine })
    if (size < kit.minTextPx) throw new Error(`"${l.text}" is set at ${size} px; nothing is read under ${kit.minTextPx} px`)
    const h = size * style.face.lineBox
    out.unshift({ text: l.text, size, x: kit.column.x0, y: bottom - h, w: kit.column.x1 - kit.column.x0, h })
    bottom -= h + kit.lineGap
  }
  return out
}
