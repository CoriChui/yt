// Hero footage in a Short: which part of a beat's vertical render fills a box, and the ffmpeg filter that cuts it.
// The vertical render already carries the privacy patches and the reframe, so this only crops and scales.
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
// how much a bright page is darkened (ffmpeg eq brightness, added to every pixel)
const DIM_BY = 0.35

/** The hero's box on the page: `full` fills the frame, `under` is the type column from the panel top to the safe box bottom. */
export function heroBox(kind, kit, safe) {
  if (kind === 'full') return { x: 0, y: 0, w: 1080, h: 1920 }
  if (kind === 'under') return { x: kit.column.x0, y: kit.panelTop, w: kit.column.x1 - kit.column.x0, h: safe.y1 - kit.panelTop }
  throw new Error(`hero box "${kind}" is not one of full, under`)
}

/** The biggest part of the picture with the box's aspect, centred on `focus` (picture pixels), never past its edges. */
export function coverRect(src, box, focus = { x: src.w / 2, y: src.h / 2 }) {
  const a = box.w / box.h
  const w = src.w / src.h > a ? Math.round(src.h * a) : src.w
  const h = src.w / src.h > a ? src.h : Math.round(src.w / a)
  return { x: clampTo(Math.round(focus.x - w / 2), 0, src.w - w), y: clampTo(Math.round(focus.y - h / 2), 0, src.h - h), w, h }
}

/** A pixel picture's scale: `want` when given (a whole number), else the biggest whole number that fits the box. */
export function pixelScale(src, box, want) {
  if (want !== undefined) {
    if (!Number.isInteger(want) || want < 1) throw new Error(`a pixel picture scales by whole numbers; ${want} is not one`)
    return want
  }
  const k = Math.floor(Math.min(box.w / src.w, box.h / src.h))
  if (k < 1) throw new Error(`${src.w}x${src.h} does not fit ${box.w}x${box.h} at 1x; crop it first (a pixel picture never scales down)`)
  return k
}

/**
 * The ffmpeg filter that cuts the hero for `box` from a picture of size `src`.
 * hero: { sharp?, scale?, focus?, page?: 'dim' | 'invert' }. A sharp (pixel) picture scales by a whole number with
 * nearest-neighbour; anything else is a cover fit with lanczos.
 */
export function heroFilter(hero, src, box) {
  let f
  if (hero.sharp) {
    // a picture bigger than the box (a vertical render, already scaled with hard pixels) is cut at 1x
    const k = hero.scale !== undefined || (src.w <= box.w && src.h <= box.h) ? pixelScale(src, box, hero.scale) : 1
    const w = Math.min(src.w, Math.floor(box.w / k))
    const h = Math.min(src.h, Math.floor(box.h / k))
    const focus = hero.focus ?? { x: src.w / 2, y: src.h / 2 }
    const x = clampTo(Math.round(focus.x - w / 2), 0, src.w - w)
    const y = clampTo(Math.round(focus.y - h / 2), 0, src.h - h)
    f = `crop=${w}:${h}:${x}:${y},scale=${w * k}:${h * k}:flags=neighbor`
  } else {
    const r = coverRect(src, box, hero.focus)
    f = `crop=${r.w}:${r.h}:${r.x}:${r.y},scale=${box.w}:${box.h}:flags=lanczos`
  }
  if (hero.page === 'invert') f += ',negate,hue=h=180'
  else if (hero.page === 'dim') f += `,eq=brightness=-${DIM_BY}`
  else if (hero.page !== undefined) throw new Error(`hero page "${hero.page}" is not one of dim, invert`)
  return f
}
