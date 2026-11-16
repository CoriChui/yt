// Where a Short's caption chunk is drawn: one flat card centred on the frame's middle, never past the phone safe box's right
// edge (so at most 2 * (safeBox.x1 - centre) wide), vertically centred in the caption band, its words wrapped on at most
// maxRows rows. The numbers come from config shorts (look.captions, safeBox, captionBand). The caption scene draws from it and
// QA checks it. Pure.
import { FONT_RATIO } from './layout.mjs'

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

/**
 * The boxes of one caption cue in frame pixels: the card first ({ x, y, w, h, size }, size the font px), then each text row
 * ({ x, y, w, h, text }). ratio: the face's glyph width per px of size (the scene passes the look's mono face ratio).
 * A chunk that would need more rows than look.maxRows, or a word wider than the card, is set smaller until it fits.
 */
export function captionBoxes(cue, look, safeBox, band, ratio = FONT_RATIO.mono, frameWidth = 1080) {
  const words = (cue.words ?? []).map(textOf)
  const cx = frameWidth / 2
  const inner = 2 * (safeBox.x1 - cx) - 2 * look.padX
  let size = look.fontPx
  let rows
  for (;;) {
    const chars = Math.floor(inner / (ratio * size))
    rows = wrap(words, Math.max(1, chars))
    if ((rows.length <= look.maxRows && rows.every((r) => r.length <= chars)) || size <= 8) break
    size = Math.floor(size * 0.95)
  }
  const lineH = size * look.lineHeight
  const widths = rows.map((r) => r.length * ratio * size)
  const w = Math.max(0, ...widths) + 2 * look.padX
  const h = rows.length * lineH + 2 * look.padY
  const card = { x: cx - w / 2, y: (band.y0 + band.y1) / 2 - h / 2, w, h, size }
  return [card, ...rows.map((text, k) => ({ x: cx - widths[k] / 2, y: card.y + look.padY + k * lineH, w: widths[k], h: lineH, text }))]
}
