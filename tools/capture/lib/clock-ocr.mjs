// Reads a game's own clock (H:MM:SS) from a crop of the screen by digit templates. The clock's ink is picked by colour,
// the digits are split at the gaps between them (colons are left out), each one is scaled to the template size, and it
// is the template with the fewest different pixels. Port of the Python reader the Red Alert 2 capture used
// (clockocr.py), with no numpy, and with two fixes: the text is found by its gaps instead of fixed columns (a narrow
// "1" moved the centred text and the slash was read as a 7), and a 3x crop is read at its own size.
import { readFileSync } from 'node:fs'

/** The digit templates of a templates file: [{ digit, w, h, px: Uint8Array }]. */
export function loadTemplates(file) {
  const t = JSON.parse(readFileSync(file, 'utf8'))
  return t.glyphs.map((g) => ({ digit: g.digit, w: t.width, h: t.height, px: Uint8Array.from(g.rows.join(''), (c) => (c === '1' ? 1 : 0)) }))
}

/** An image scaled to w x h by averaging the source pixels under each new one (for a look at a crop at template size). */
export function scaleImage(img, w, h) {
  if (img.width === w && img.height === h) return img
  const { channels: ch } = img
  const out = new Uint8Array(w * h * ch)
  const sx = img.width / w
  const sy = img.height / h
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
      for (let c = 0; c < ch; c++) {
        let sum = 0
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += img.data[(yy * img.width + xx) * ch + c]
        out[(y * w + x) * ch + c] = Math.round(sum / ((y1 - y0) * (x1 - x0)))
      }
    }
  }
  return { width: w, height: h, channels: ch, data: out }
}

/** The ink of the clock's text band as rows of 0/1, in the crop's own pixels. */
function inkMask(img, rows, cols, ink) {
  const ch = img.channels
  const m = []
  for (let y = rows[0]; y < rows[1]; y++) {
    const row = []
    for (let x = cols[0]; x < cols[1]; x++) {
      const i = (y * img.width + x) * ch
      const r = img.data[i]
      const b = ch >= 3 ? img.data[i + 2] : r
      row.push(b > ink.blueMin && r > ink.redMin ? 1 : 0)
    }
    m.push(row)
  }
  return m
}

/** Column runs of ink, [from, to), where a column has at least `min` lit pixels. */
function columnRuns(m, min) {
  const width = m[0]?.length ?? 0
  const on = Array.from({ length: width }, (_, x) => m.reduce((a, r) => a + r[x], 0) >= min)
  const runs = []
  for (let x = 0; x < width;) {
    if (!on[x]) { x++; continue }
    const s = x
    while (x < width && on[x]) x++
    runs.push([s, x])
  }
  return runs
}

/** A run is a colon when the middle of its own ink is empty: its two dots sit above and below. */
function isColon(m, [s, e]) {
  const lit = m.map((r) => r.slice(s, e).some(Boolean))
  const top = lit.indexOf(true)
  const h = lit.lastIndexOf(true) - top + 1
  if (top < 0) return true
  for (let y = top + Math.floor(h * 0.4); y <= top + Math.ceil(h * 0.6) - 1; y++) if (lit[y]) return false
  return true
}

/** One run of ink cropped to its rows and scaled (nearest) to the template size. */
function glyph(m, [s, e], w, h) {
  const ys = m.map((r, y) => (r.slice(s, e).some(Boolean) ? y : -1)).filter((y) => y >= 0)
  const g = m.slice(ys[0], ys.at(-1) + 1).map((r) => r.slice(s, e))
  const gh = g.length
  const gw = e - s
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = g[Math.min(gh - 1, Math.floor(((y + 0.5) * gh) / h))][Math.min(gw - 1, Math.floor(((x + 0.5) * gw) / w))]
  return px
}

/**
 * The clock in a crop: { seconds, digits, worst } or null when it can't be read. `clock` is the game config's clock part:
 * { scaleTo: { width, height }, rows: [y0, y1], text: [x0, x1], gap, ink: { blueMin, redMin }, maxDiff }, all sizes in
 * the pixels of a crop at scaleTo (the size the templates were cut at). The text is split into groups at gaps of `gap` or
 * more: the first group is the elapsed time, the last one the total (a replay shows "0:03:28 / 0:13:58"). The digits are
 * found in the crop's own pixels, so a 3x crop keeps the gaps a smaller copy would lose. `part`: 'elapsed' or 'total'.
 */
export function readClock(img, templates, clock, part = 'elapsed') {
  const f = img.height / clock.scaleTo.height
  const fx = img.width / clock.scaleTo.width
  const rows = clock.rows.map((v) => Math.round(v * f))
  const cols = clock.text.map((v) => Math.round(v * fx))
  const m = inkMask(img, rows, cols, clock.ink)
  // a digit cut by a one-pixel gap is joined again, and what is left thinner than a colon is noise
  const runs = []
  for (const r of columnRuns(m, Math.max(1, Math.round(3 * f)))) {
    const last = runs.at(-1)
    if (last && r[0] - last[1] <= Math.floor(fx / 2)) last[1] = r[1]
    else runs.push([...r])
  }
  for (let i = runs.length - 1; i >= 0; i--) if (runs[i][1] - runs[i][0] < fx) runs.splice(i, 1)
  const groups = []
  for (const r of runs) {
    const last = groups.at(-1)
    if (last && r[0] - last.at(-1)[1] < (clock.gap ?? 5) * fx) last.push(r)
    else groups.push([r])
  }
  if (!groups.length) return null
  const group = part === 'total' ? (groups.length >= 3 ? groups.at(-1) : null) : groups[0]
  if (!group) return null
  const { w, h } = templates[0]
  const gs = []
  for (const [s, e] of group) {
    if (isColon(m, [s, e])) continue
    // two digits that touch make one wide run: cut it in the middle
    if (e - s >= 13 * fx) { const mid = (s + e) >> 1; gs.push(glyph(m, [s, mid], w, h), glyph(m, [mid, e], w, h)) } else gs.push(glyph(m, [s, e], w, h))
  }
  if (gs.length !== 5) return null
  let digits = ''
  let worst = 0
  for (const g of gs) {
    let best = null
    for (const t of templates) {
      let d = 0
      for (let i = 0; i < g.length; i++) d += g[i] !== t.px[i]
      if (!best || d < best.d) best = { d, digit: t.digit }
    }
    digits += best.digit
    worst = Math.max(worst, best.d)
  }
  if (worst > (clock.maxDiff ?? w * h)) return null
  const mm = Number(digits.slice(1, 3))
  const ss = Number(digits.slice(3, 5))
  if (mm > 59 || ss > 59) return null
  return { seconds: Number(digits[0]) * 3600 + mm * 60 + ss, digits, worst }
}
