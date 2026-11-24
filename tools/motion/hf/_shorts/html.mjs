// The HTML helpers every Shorts kit piece is written with. A piece is absolutely placed divs on the 1080x1920 page, each
// change a [frame, props] step in data-frames (the shared kit runtime sets them, half a frame early). Colours are always
// style roles (var(--s-<role>)), never literals.
import { rng, steps } from '../../lib/short-time.mjs'

export const W = 1080
export const H = 1920
export const r2 = (v) => Math.round(v * 100) / 100
const attr = (v) => JSON.stringify(v).replace(/"/g, '&quot;')

/** The data-frames attribute of a [frame, props] list. */
export const fr = (list) => ` data-frames="${attr(list)}"`

/** Absolute position (and size) in page pixels. */
export const pos = (x, y, w = null, h = null) => `position:absolute;left:${r2(x)}px;top:${r2(y)}px${w !== null ? `;width:${r2(w)}px` : ''}${h !== null ? `;height:${r2(h)}px` : ''}`

/** Shown only from frame a to frame b (b not included): a hard cut at both ends. */
export const between = (a, b) => (a <= 0 ? [[0, { display: 'block' }], [b, { display: 'none' }]] : [[0, { display: 'none' }], [a, { display: 'block' }], [b, { display: 'none' }]])

const ROLES = ['stage', 'ink', 'dim', 'accent', 'panel', 'line', 'pass', 'fail']
/** var(--s-<role>) for a palette role; any other name is refused. */
export function role(name) {
  if (!ROLES.includes(name)) throw new Error(`role "${name}" is not a palette role (${ROLES.join(', ')})`)
  return `var(--s-${name})`
}

/** The style's face at `px` in a palette role, one line, no wrap. */
export const typeStyle = (px, roleName) => `font-family:var(--s-face);font-weight:var(--s-weight);font-stretch:var(--s-stretch,100%);font-size:${r2(px)}px;line-height:1;color:${role(roleName)};white-space:pre;letter-spacing:0`

// the stage colour of a style as its channels, so a tail of CSS can carry it with an alpha and no colour is written here
const stageRgb = (style) => [1, 3, 5].map((k) => parseInt(style.palette.stage.slice(k, k + 2), 16))

/** The style's optional soft shadow under type (typeShadow: blur, dy, opacity), as a CSS tail; empty when the style has none. */
export const shadowCss = (style) => {
  const t = style.typeShadow
  if (!t) return ''
  // the shade is the style's own stage colour, so no colour is written here
  const [r, g, b] = stageRgb(style)
  return `;text-shadow:0 ${r2(t.dy)}px ${r2(t.blur)}px rgba(${r}, ${g}, ${b}, ${r2(t.opacity)})`
}

/**
 * The style's optional plate behind a type line (typePlate: opacity, padX, padY, radius), as a CSS tail for the line's own
 * div; empty when the style has none. The plate is the line's own background: the div shrinks to its text (the browser
 * measures it, so the plate hugs the real ink, and the captions' plate does the same job with the face's advance), grows by
 * the padding, and a negative margin of the same size keeps the text exactly where it was. Because it is the same element,
 * the plate enters, rises, fades and leaves on the line's own frames. Digits are tabular so a counting number keeps its width.
 */
export const plateCss = (style) => {
  const t = style.typePlate
  if (!t) return ''
  const [r, g, b] = stageRgb(style)
  return `;width:max-content;padding:${r2(t.padY)}px ${r2(t.padX)}px;margin:${r2(-t.padY)}px ${r2(-t.padX)}px;background:rgba(${r}, ${g}, ${b}, ${r2(t.opacity)});border-radius:${r2(t.radius)}px;font-variant-numeric:tabular-nums`
}

/**
 * The box a slam's blocks cover for a line: the ink box with a margin, and the whole plate when the style has one. With a
 * plate the width is the line's estimate (characters x advance x size, an upper bound), so blocks do not spill across the
 * empty column beside a plate that hugs its text.
 */
export const coverBox = (style, box, top, text, advance) => {
  const t = style.typePlate
  const w = t ? Math.min(box.w, text.length * advance * box.size) : box.w
  const x0 = box.x - Math.max(6, t?.padX ?? 0)
  const x1 = box.x + w + Math.max(6, t?.padX ?? 0)
  const y0 = Math.min(box.y - 4, t ? top - t.padY : Infinity)
  const y1 = Math.max(box.y + box.h + 4, t ? top + box.size + t.padY : -Infinity)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Blocks in the stage colour over a box, removed in a seeded order in `n` steps of the stepped clock from second `t`.
 * `pre` is the share already open on the start frame. Blocks show from frame `from` (0: from the start of the shot).
 */
export function coverHtml({ x, y, w, h }, t, { block, n, seed, pre = 0, from = 0, fps = 30, clockFps }) {
  const cols = Math.ceil(w / block)
  const rows = Math.ceil(h / block)
  const r = rng(seed)
  const order = Array.from({ length: cols * rows }, (_, i) => [r(), i]).sort((a, b) => a[0] - b[0]).map((p) => p[1])
  const at = steps(t, n, { fps, clockFps })
  let html = ''
  order.forEach((cell, rank) => {
    const share = rank / order.length
    if (share < pre) return
    const k = at[Math.min(n - 1, Math.floor(((share - pre) / (1 - pre)) * n))]
    if (k <= from) return
    const cx = (cell % cols) * block
    const cy = Math.floor(cell / cols) * block
    const list = from > 0 ? [[0, { display: 'none' }], [from, { display: 'block' }], [k, { display: 'none' }]] : [[0, { display: 'block' }], [k, { display: 'none' }]]
    html += `<div style="${pos(x + cx, y + cy, block + 0.5, block + 0.5)};background:var(--s-stage)"${fr(list)}></div>`
  })
  return html
}
