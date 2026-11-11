// Text fitting for the scenes that set longer text (Quote, Lines): plain numbers so a test can check that nothing
// runs past its box. Everything is in design units (the 1920 x 1080 box of parts.tsx). Widths are estimates:
// an average character is `ratio` of the font size wide (0.56 for a sans face, 0.62 for a mono one), and a
// little slack is kept so a wider word never pushes a row past the box.

export const RATIO = { sans: 0.56, mono: 0.62 }
const SLACK = 1.1

/** How many rows `text` takes at font size `size` in a box `w` wide. */
export function rowsOf(text, size, w, ratio = RATIO.sans) {
  const perRow = Math.max(1, Math.floor(w / (size * ratio * SLACK)))
  let rows = 1
  let used = 0
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const n = word.length
    if (used === 0) used = n
    else if (used + 1 + n <= perRow) used += 1 + n
    else { rows++; used = n }
    while (used > perRow) { rows++; used -= perRow } // a word longer than a row breaks
  }
  return rows
}

/** The largest font size from `max` down to `min` at which `text` fits a box w x h (line height `lh`); `min` if none does. */
export function fitSize(text, { w, h, max = 96, min = 36, lh = 1.3, ratio = RATIO.sans }) {
  for (let s = max; s > min; s -= 2) if (rowsOf(text, s, w, ratio) * s * lh <= h) return s
  return min
}

/**
 * Lines stacked top to bottom: [{ size, rows, y, h }] in design units, centred in a box `h` high (or from `top`).
 * The base size follows the number of lines; a long line shrinks to fit two rows; if the stack is still too tall
 * every size shrinks together.
 */
export function stack(lines, { w = 1560, h = 1080, margin = 140, top, gap = 0.5, lh = 1.25, ratio = RATIO.sans } = {}) {
  const base = lines.length <= 2 ? 92 : lines.length <= 3 ? 80 : lines.length <= 5 ? 64 : 52
  let sizes = lines.map(l => fitSize(l, { w, h: base * lh * 2, max: base, min: 30, lh, ratio }))
  const gapOf = ss => Math.round(Math.max(...ss) * gap)
  const tall = ss => lines.reduce((sum, l, i) => sum + rowsOf(l, ss[i], w, ratio) * ss[i] * lh, 0) + gapOf(ss) * (lines.length - 1)
  for (let n = 0; n < 20 && tall(sizes) > h - 2 * margin; n++) sizes = sizes.map(s => Math.max(26, Math.round(s * 0.95)))
  const g = gapOf(sizes)
  const heights = lines.map((l, i) => rowsOf(l, sizes[i], w, ratio) * sizes[i] * lh)
  const all = heights.reduce((a, b) => a + b, 0) + g * (lines.length - 1)
  let y = top ?? Math.round((h - all) / 2)
  return lines.map((l, i) => {
    const out = { size: sizes[i], rows: rowsOf(l, sizes[i], w, ratio), y, h: heights[i] }
    y += heights[i] + g
    return out
  })
}
