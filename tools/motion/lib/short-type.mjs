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

/**
 * Where each type line of a beat is on screen, and when: [{ i, text, from, to, box }] (seconds as the lines' `at`, box the
 * ink: x, y, w, h). Mirrors hf/_shorts/type.mjs. Exit "cut": the line shows from its `at` to the next line's. Exit "climb":
 * the same, then it stays up, dim, stepped up by each later line's height on the style's clock, until it would leave the
 * safe box (or the end). `until` is the second everything is gone; `safe` the safe box.
 */
export function typeShows(lines, kit, style, { spine = false, safe, fps = 30, until }) {
  const m = style.motion
  const boxes = lines.map((l) => typeLayout([l], kit, style, { spine })[0])
  const ink = (b, text, y = 0) => ({ x: b.x, y: b.y + y, w: Math.min(b.w, text.length * style.face.advance * b.size), h: b.h })
  const f = (t) => Math.round(t * fps)
  const secs = (k) => k / fps
  const climbSteps = Math.max(1, Math.round(m.exitSec * m.clockFps))
  const out = []
  lines.forEach((l, i) => {
    const a = f(l.at ?? 0)
    const next = i + 1 < lines.length ? f(lines[i + 1].at ?? 0) : f(until)
    if (style.exit !== 'climb' || i + 1 >= lines.length) { out.push({ i, text: l.text, from: secs(a), to: secs(next), box: ink(boxes[i], l.text) }); return }
    const marks = [[a, 0]]
    let gone = f(until)
    let off = 0
    outer: for (let j = i + 1; j < lines.length; j++) {
      const rise = boxes[j].h + kit.lineGap
      const at = Array.from({ length: climbSteps }, (_, s) => f(lines[j].at ?? 0) + Math.round((s * fps) / m.clockFps))
      for (let s = 0; s < at.length; s++) {
        const y = off - (rise * (s + 1)) / climbSteps
        if (boxes[i].y + y < safe.y0) { gone = Math.min(gone, at[s]); break outer }
        marks.push([at[s], y])
      }
      off -= rise
    }
    marks.forEach(([k, y], n) => {
      const to = Math.min(marks[n + 1]?.[0] ?? gone, gone)
      if (to > k) out.push({ i, text: l.text, from: secs(k), to: secs(to), box: ink(boxes[i], l.text, y) })
    })
  })
  return out
}

/**
 * The counter value's drawn boxes: [{ from, to, box }]. It sits at the column's left, bottom-aligned to the word slot, from
 * `at` to `until`; after the count lands (`at` + `sec`) the whole counter punches up to the style's largest punch scale from
 * its bottom-left corner. The box is the widest value's text (the final one), a safe bound while it counts.
 */
export function counterShows({ to, from = 0, at = 0, sec, until }, kit, style, { spine = false } = {}) {
  const text = String(Math.max(Math.abs(to), Math.abs(from)))
  const size = fitSize(text, kit, style, { spine })
  const slot = wordSlot(kit, { spine })
  const w = Math.min(kit.column.x1 - kit.column.x0, text.length * style.face.advance * size)
  const h = size * style.face.lineBox
  const land = at + (sec ?? style.motion.counterSec)
  const big = Math.max(1, ...style.motion.punch)
  const at1 = (s) => ({ x: kit.column.x0, y: slot.y1 - h * s, w: w * s, h: h * s })
  return [{ from: at, to: Math.min(land, until), box: at1(1) }, { from: land, to: until, box: at1(big) }].filter((s) => s.to > s.from)
}
