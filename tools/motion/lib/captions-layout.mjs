// Where a Short's caption cue is drawn (Ruling 32): centred in the kit's word slot (under the spine when the Short has
// one; in the caption slot when it has a type column or counter), inside the type column, at the style's caption size and with its face's advance and line box. A cue that would
// not fit the slot is set smaller, never under the kit's smallest text. The caption scene draws from it and QA checks it. Pure.
import { captionSlot } from './short-style.mjs'

const textOf = (w) => (typeof w === 'string' ? w : w.text)

// the words on rows of at most `chars` characters, greedy
function wrap(words, chars) {
  const rows = []
  for (const w of words) {
    const last = rows.at(-1)
    if (last && `${last} ${w}`.length <= chars) rows[rows.length - 1] = `${last} ${w}`
    else rows.push(w)
  }
  return rows
}

// a panel plate's padding, as a share of the type size (kit mechanics; the style only says whether there is a plate)
const PAD_X = 0.4
const PAD_Y = 0.18
// captions are mixed case with ascenders and descenders, so a row never takes a caps face's tight line box (0.8): two rows would touch
const CAPTION_LINE_BOX = 1.05

/**
 * The boxes of one caption cue in 1080x1920 design pixels: the card first ({ x, y, w, h, size, plate }, size the font px),
 * then each text row ({ x, y, w, h, text }). style: the video's shorts.style; kit: config shorts.kit; opts { spine, typed }: typed puts the cue in the kit's caption slot, clear of the type column.
 * With plate "none" the card is just the rows' bounds.
 */
export function captionBoxes(cue, style, kit, { spine = false, typed = false } = {}) {
  const words = (cue.words ?? []).map(textOf)
  const slot = captionSlot(kit, { spine, typed })
  const { x0, x1 } = kit.column
  const cx = (x0 + x1) / 2
  const plate = style.captions.plate
  const ratio = style.face.advance
  const lineBox = Math.max(style.face.lineBox, CAPTION_LINE_BOX)
  const pads = (size) => (plate === 'panel' ? { x: Math.round(size * PAD_X), y: Math.round(size * PAD_Y) } : { x: 0, y: 0 })
  let size = style.captions.size
  let rows
  for (;;) {
    const pad = pads(size)
    const chars = Math.max(1, Math.floor((x1 - x0 - 2 * pad.x) / (ratio * size)))
    rows = wrap(words, chars)
    const fits = rows.every((r) => r.length <= chars) && rows.length * size * lineBox + 2 * pad.y <= slot.y1 - slot.y0
    if (fits || size <= kit.minTextPx) break
    size = Math.max(kit.minTextPx, Math.floor(size * 0.95))
  }
  const pad = pads(size)
  const lineH = size * lineBox
  const widths = rows.map((r) => r.length * ratio * size)
  const w = Math.max(0, ...widths) + 2 * pad.x
  const h = rows.length * lineH + 2 * pad.y
  const card = { x: cx - w / 2, y: (slot.y0 + slot.y1) / 2 - h / 2, w, h, size, plate }
  return [card, ...rows.map((text, k) => ({ x: cx - widths[k] / 2, y: card.y + pad.y + k * lineH, w: widths[k], h: lineH, text }))]
}
