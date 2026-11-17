// A stand-in: a designed picture for something the footage cannot show. Its heading says "illustration" in its own words
// (an honesty rule), and it holds at most config shorts.kit.standInMaxSec.
import { frameOf } from '../../lib/short-time.mjs'
import { between, fr, pos, r2, typeStyle } from './html.mjs'

const HEADING_PX = 40

/** { heading, at, until, body = '' }: body is the picture's own HTML, drawn in the panel under the heading. */
export function standInHtml({ heading, at, until, body = '' }, ctx) {
  const { kit, safe, fps = 30 } = ctx
  if (!/illustration/i.test(heading ?? '')) throw new Error(`a stand-in's heading says "illustration"; this one says "${heading ?? ''}"`)
  if (until - at > kit.standInMaxSec) throw new Error(`a stand-in holds at most ${kit.standInMaxSec} s; this one holds ${r2(until - at)} s`)
  const x = kit.column.x0
  const w = kit.column.x1 - x
  const top = kit.panelTop
  const esc = String(heading).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const inner = `<div style="${pos(x, top, w)};${typeStyle(HEADING_PX, 'dim')}">${esc}</div><div style="${pos(x, top + HEADING_PX * 1.5, w, safe.y1 - top - HEADING_PX * 1.5)};background:var(--s-panel);overflow:hidden">${body}</div>`
  return `<div style="${pos(0, 0, 1080, 1920)}"${fr(between(frameOf(at, fps), frameOf(until, fps)))}>${inner}</div>`
}
