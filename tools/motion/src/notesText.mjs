// The text of a paper sheet (Notes scene), as plain data so a test can check it: a line split into plain, lit and
// covered pieces, and how many rows a sheet holds. Private words are covered by a solid patch in the sheet's own
// colour, never blurred (a blur stays readable); the patch keeps the words' width so the line still looks like text.
import { rowsOf, RATIO } from './layout.mjs'

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A line as pieces: [{ text, lit, covered }]. A covered word is never lit. Matching ignores case. */
export function pieces(line, glow, cover = []) {
  const words = [glow, ...cover].filter(w => w && w.trim())
  if (!words.length) return [{ text: line, lit: false, covered: false }]
  const rx = new RegExp(`(${words.map(esc).join('|')})`, 'gi')
  const isCover = t => cover.some(c => c && c.trim() && t.toLowerCase().includes(c.toLowerCase()))
  return line
    .split(rx)
    .filter(x => x !== '')
    .map(text => ({ text, covered: isCover(text), lit: !isCover(text) && !!glow && text.toLowerCase() === glow.toLowerCase() }))
}

/** The sheet's size and type in design units: one sheet is wide, two sit side by side. Both fill the frame height (900 of 1080; with the second sheet 24 lower and the tilt, the pair spans about 88 percent). */
export function sheetSize(count) {
  return count === 1 ? { w: 1400, h: 900, font: 38, lh: 1.5, pad: 60 } : { w: 800, h: 900, font: 30, lh: 1.45, pad: 48 }
}

/** The rows a page's lines take on a sheet, wrapped, and the rows the sheet holds under its head. */
export function sheetRows(lines, count) {
  const s = sheetSize(count)
  const inner = s.w - 2 * s.pad
  const rows = lines.reduce((n, l) => n + Math.max(1, rowsOf(l, s.font, inner, RATIO.mono)), 0)
  const room = Math.floor((s.h - 2 * s.pad - s.font * 2) / (s.font * s.lh))
  return { rows, room }
}
