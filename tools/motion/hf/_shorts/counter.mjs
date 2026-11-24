// A number that counts up, with a fill that grows on the same eased clock (ported from the ep1 counter and trace). The
// value sits in the word slot; the fill draws in its box. When the count lands, the whole counter punches through the
// style's motion.punch scales on the stepped clock.
import { ease, frameOf, steps } from '../../lib/short-time.mjs'
import { fitSize } from '../../lib/short-type.mjs'
import { heroBox } from '../../lib/short-hero.mjs'
import { wordSlot } from '../../lib/short-style.mjs'
import { between, fr, plateCss, pos, r2, shadowCss, typeStyle } from './html.mjs'

const FILLS = ['trace', 'bar', 'grid', 'checks']
const MAX_CELLS = 400

/**
 * { to, from = 0, at, sec = motion.counterSec, until, fill, data, box }. data: for a trace, the values it draws (ending at
 * `to`); for checks, one true or false a cell. box: where the fill draws (the under-hero panel; a bar 24 px high there).
 */
export function counterHtml({ to, from = 0, at, sec, until, fill, data, box }, ctx) {
  const { style, kit, safe, fps = 30, spine = false } = ctx
  const m = style.motion
  if (fill !== undefined && !FILLS.includes(fill)) throw new Error(`fill "${fill}" is not one of ${FILLS.join(', ')}`)
  if (fill === 'trace' && (!Array.isArray(data) || data.at(-1) !== to)) throw new Error(`the counter's data ends at ${Array.isArray(data) ? data.at(-1) : 'nothing'}, not ${to}`)
  if ((fill === 'grid' || fill === 'checks') && to > MAX_CELLS) throw new Error(`a ${fill} draws at most ${MAX_CELLS} cells; ${to} is too many`)
  const len = sec ?? m.counterSec
  const k0 = frameOf(at, fps)
  const k1 = frameOf(at + len, fps)
  const end = frameOf(until ?? at + len + 1, fps)
  const u = (k) => ease(m.easeOut)((k - k0) / Math.max(1, k1 - k0))
  // one entry a change of the shown value: [frame, value, share of the way]; the fill follows the shown value
  const changes = []
  for (let k = k0; k <= k1; k++) {
    // floor towards `from`, so the count lands on `to` on its last frame, with the punch
    const v = from + Math.sign(to - from) * Math.floor(Math.abs(to - from) * u(k) + 1e-9)
    if (!changes.length || changes.at(-1)[1] !== v) changes.push([k, v, to === from ? 1 : (v - from) / (to - from)])
  }
  const size = fitSize(String(Math.max(Math.abs(to), Math.abs(from))), kit, style, { spine })
  const slot = wordSlot(kit, { spine })
  const top = slot.y1 - size * style.face.lineBox
  const values = changes.map(([k, v], i) => {
    const next = changes[i + 1]?.[0] ?? end
    return `<div style="${pos(kit.column.x0, top - size * style.face.capsOffset, kit.column.x1 - kit.column.x0)};${typeStyle(size, 'ink')}${shadowCss(style)}${plateCss(style)}"${fr(between(k, next))}>${v}</div>`
  }).join('')
  const p = steps((k1 + 1) / fps, m.punch.length, { fps, clockFps: m.clockFps })
  const punch = [[0, { scale: 1 }], ...m.punch.map((s, i) => [p[i], { scale: s }])]
  let html = `<div style="${pos(0, 0, 1080, 1920)};transform-origin:${kit.column.x0}px ${slot.y1}px"${fr(punch)}>${values}</div>`
  if (fill) html += fillHtml(fill, { changes, to, data, box: box ?? (fill === 'bar' ? { ...heroBox('under', kit, safe), h: 24 } : heroBox('under', kit, safe)) })
  return `<div style="${pos(0, 0, 1080, 1920)}"${fr(between(k0, end))}>${html}</div>`
}

function fillHtml(fill, { changes, to, data, box }) {
  const grow = [[0, { width: 0 }], ...changes.slice(1).map(([k, , uk]) => [k, { width: r2(box.w * uk) }])]
  if (fill === 'trace') {
    const lo = Math.min(...data)
    const hi = Math.max(...data)
    const pts = data.map((v, i) => `${r2((i / Math.max(1, data.length - 1)) * box.w)},${r2(box.h - ((v - lo) / Math.max(1e-9, hi - lo)) * box.h)}`).join(' ')
    return `<div style="${pos(box.x, box.y, 0, box.h)};overflow:hidden"${fr(grow)}><svg width="${box.w}" height="${box.h}" style="position:absolute;left:0;top:0;overflow:visible"><polyline points="${pts}" fill="none" stroke="var(--s-accent)" stroke-width="6" stroke-linejoin="round"/></svg></div>`
  }
  if (fill === 'bar') return `<div style="${pos(box.x, box.y, 0, box.h)};background:var(--s-accent)"${fr(grow)}></div>`
  // grid and checks: one cell an item, lit when the count passes it
  const cols = Math.max(1, Math.ceil(Math.sqrt((to * box.w) / box.h)))
  const rows = Math.ceil(to / cols)
  const cell = Math.min(box.w / cols, box.h / rows)
  const gap = Math.max(2, Math.round(cell * 0.12))
  let html = ''
  for (let i = 0; i < to; i++) {
    const lit = changes.find(([, v]) => v > i)?.[0]
    const on = fill === 'checks' && data?.[i] === false ? 'var(--s-fail)' : fill === 'checks' ? 'var(--s-pass)' : 'var(--s-accent)'
    const frames = lit === undefined ? [[0, { background: 'var(--s-panel)' }]] : [[0, { background: 'var(--s-panel)' }], [lit, { background: on }]]
    html += `<div style="${pos(box.x + (i % cols) * cell, box.y + Math.floor(i / cols) * cell, cell - gap, cell - gap)};background:var(--s-panel)"${fr(frames)}></div>`
  }
  return html
}
