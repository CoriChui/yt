// The hero panel: a beat's own footage, as a canvas that draws the prepared frames (one PNG a shot frame, already cut to
// the box by short-hero.mjs heroFilter) for the timeline's time. A pixel picture keeps hard pixels.
import { frameOf } from '../../lib/short-time.mjs'
import { between, fr, pos, r2 } from './html.mjs'

// shorts.style.grade: an optional contrast and saturation on the footage only. A key at 1 (or absent) adds no term.
function gradeCss(grade) {
  const terms = []
  if (grade?.contrast !== undefined && grade.contrast !== 1) terms.push(`contrast(${grade.contrast})`)
  if (grade?.saturation !== undefined && grade.saturation !== 1) terms.push(`saturate(${grade.saturation})`)
  return terms.length ? `;filter:${terms.join(' ')}` : ''
}

/**
 * ctx.heroes[id] = { count, sharp?, dir?, w?, h? }: the prepared frames (in dir, else _assets/heroes/<id>) and their size.
 * Frames smaller than the box (a pixel picture at a whole-number scale) sit centred in it at their own size.
 */
export function heroHtml({ id, box, at, until }, ctx) {
  const fps = ctx.fps ?? 30
  const h = ctx.heroes?.[id]
  if (!h) throw new Error(`hero "${id}" has no prepared frames`)
  const w = h.w ?? box.w
  const ht = h.h ?? box.h
  const x = box.x + Math.round((box.w - w) / 2)
  const y = box.y + Math.round((box.h - ht) / 2)
  const canvas = `<canvas data-clip data-dir="./${h.dir ?? `_assets/heroes/${id}`}" data-fps="${fps}" data-count="${h.count}" data-start="${r2(at)}" width="${w}" height="${ht}" style="${pos(x, y, w, ht)}${h.sharp ? ';image-rendering:pixelated' : ''}${gradeCss(ctx.style?.grade)}"></canvas>`
  return `<div style="${pos(0, 0, 1080, 1920)}"${fr(between(frameOf(at, fps), frameOf(until, fps)))}>${canvas}</div>`
}
