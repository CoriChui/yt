// The hero panel: a beat's own footage, as a canvas that draws the prepared frames (one PNG a shot frame, already cut to
// the box by short-hero.mjs heroFilter) for the timeline's time. A pixel picture keeps hard pixels.
import { frameOf } from '../../lib/short-time.mjs'
import { between, fr, pos, r2 } from './html.mjs'

/** ctx.heroes[id] = { count, sharp? }: the prepared frames in _assets/heroes/<id>/. */
export function heroHtml({ id, box, at, until }, ctx) {
  const fps = ctx.fps ?? 30
  const h = ctx.heroes?.[id]
  if (!h) throw new Error(`hero "${id}" has no prepared frames`)
  const canvas = `<canvas data-clip data-dir="./_assets/heroes/${id}" data-fps="${fps}" data-count="${h.count}" data-start="${r2(at)}" width="${box.w}" height="${box.h}" style="${pos(box.x, box.y, box.w, box.h)}${h.sharp ? ';image-rendering:pixelated' : ''}"></canvas>`
  return `<div style="${pos(0, 0, 1080, 1920)}"${fr(between(frameOf(at, fps), frameOf(until, fps)))}>${canvas}</div>`
}
