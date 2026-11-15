// Small colour helpers for surfaces: every shade comes from a theme colour, never from a literal in the kit.

/** '#rgb' or '#rrggbb' to [r, g, b] (0 to 255). Anything else gives mid grey. */
export const rgb = hex => {
  let h = String(hex ?? '').trim().replace(/^#/, '')
  if (h.length === 3) h = [...h].map(c => c + c).join('')
  if (!/^[0-9a-f]{6}$/i.test(h)) return [128, 128, 128]
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
}

/** a colour moved `amt` (0 to 1) toward white (positive) or black (negative), as '#rrggbb' */
export const shade = (hex, amt) => {
  const target = amt >= 0 ? 255 : 0
  const k = Math.min(1, Math.abs(amt))
  return '#' + rgb(hex).map(v => Math.round(v + (target - v) * k).toString(16).padStart(2, '0')).join('')
}

/** a colour with alpha 0 to 1, as 'rgba(r, g, b, a)' */
export const alpha = (hex, a) => {
  const [r, g, b] = rgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, a)).toFixed(3)})`
}
