// The type column of a Short: how big a line is and where it sits. Pure layout; the look (face, advance, line box) comes
// from the video's shorts.style, the geometry from config shorts.kit.
import { wordSlot } from './short-style.mjs'

/** The size that fills the column with `text` (the face's advance per character), capped at kit.sizeCap. */
export function fitSize(text, kit, style) {
  const width = kit.column.x1 - kit.column.x0
  const size = Math.min(kit.sizeCap, width / (text.length * style.face.advance))
  if (size < kit.minTextPx) throw new Error(`"${text}" is ${text.length} characters; at ${Math.round(size)} px it reads under ${kit.minTextPx} px. Shorten the key phrase (at most 3 words)`)
  return size
}

/** Lines stacked upward from the word slot's bottom, kit.lineGap apart: [{ text, size, x, y, w, h }], y the box top. */
export function typeLayout(lines, kit, style, { spine = false } = {}) {
  let bottom = wordSlot(kit, { spine }).y1
  const out = []
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    const size = l.size ?? fitSize(l.text, kit, style)
    if (size < kit.minTextPx) throw new Error(`"${l.text}" is set at ${size} px; nothing is read under ${kit.minTextPx} px`)
    const h = size * style.face.lineBox
    out.unshift({ text: l.text, size, x: kit.column.x0, y: bottom - h, w: kit.column.x1 - kit.column.x0, h })
    bottom -= h + kit.lineGap
  }
  return out
}
