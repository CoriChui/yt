// The heading band. A scene with a heading draws it at the top of the 1920 x 1080 design box (sceneKit Heading: top 56, 34 px).
// Its content must start below it: the content box leaves a band at the top and the 4 percent margin at the bottom, and the full
// height rule applies to what is left. Plain numbers in design units, read by the scenes and by the heading-overlap QA rule
// (tools/roughcut/lib/qa-heading.mjs), so what the rule measures is what the scene draws.
import { FILL_MARGIN } from './layout.mjs'
import { CARD, deckPose } from './deck.mjs'
import { sheetSize } from './notesText.mjs'

export const DESIGN_H = 1080
/** the heading: its top in the design box, its type size and line height */
export const HEADING = { top: 56, size: 34, line: 1.25 }
/** the empty space kept between the heading's last line and the content */
export const HEADING_GAP = 24

/** the heading's own box (y0, y1 in design units), or null without a heading */
export function headingBox(heading) {
  if (!heading || !String(heading).trim()) return null
  return { y0: HEADING.top, y1: Math.ceil(HEADING.top + HEADING.size * HEADING.line) }
}

/** the width a heading has to wrap in, and the tracking its small capitals carry (em); hf/_shared/kit.mjs headingHtml draws both */
export const HEADING_W = 1600
export const HEADING_TRACK = 0.08

/** the smallest a heading may shrink to, as a share of HEADING.size, to fit one row */
export const HEADING_FLOOR = 0.75

/**
 * How a heading fits one row in a face whose width is `ratio` (em per character). It keeps HEADING.size when it fits; a longer one
 * shrinks to the largest size (0.1 px steps) that fits, down to HEADING_FLOOR of HEADING.size; below that `fits` is false and the
 * props check refuses it. { size, fits, count, most (characters at HEADING.size), mostAtFloor (characters at the smallest size) }.
 */
export function headingFit(heading, ratio) {
  const count = [...String(heading ?? '').trim().split(/\s+/).join(' ')].length
  const perRow = (s) => Math.floor(HEADING_W / (s * (ratio + HEADING_TRACK)))
  const most = perRow(HEADING.size)
  const floor = HEADING.size * HEADING_FLOOR
  const mostAtFloor = perRow(floor)
  if (count <= most) return { size: HEADING.size, fits: true, count, most, mostAtFloor }
  let size = Math.floor((HEADING_W / (count * (ratio + HEADING_TRACK))) * 10) / 10
  while (size > 0 && perRow(size) < count) size = Math.round((size - 0.1) * 10) / 10
  return { size: size >= floor ? size : HEADING.size, fits: size >= floor, count, most, mostAtFloor }
}

/** The sentence for a heading that does not fit one row even at the smallest size it may shrink to (headingFit with fits false). */
export const headingTooLong = (fit) => `heading is ${fit.count} characters and a heading fits one row at ${fit.mostAtFloor} at most (it shrinks from ${HEADING.size} px to ${Math.round(HEADING.size * HEADING_FLOOR * 10) / 10} px to fit, ${fit.most} fit at full size); shorten it`

/**
 * How many rows a heading takes in a face whose width is `ratio` (em per character): the capitals are tracked, and a word that does
 * not fit the row goes to the next. A heading the props check lets through (one row) gives 1; no heading gives 0.
 */
export function headingRows(heading, ratio) {
  if (!headingBox(heading)) return 0
  const perRow = Math.max(1, Math.floor(HEADING_W / (HEADING.size * (ratio + HEADING_TRACK))))
  let rows = 1
  let used = 0
  for (const word of String(heading).trim().split(/\s+/)) {
    const n = [...word].length
    if (used === 0) used = n
    else if (used + 1 + n <= perRow) used += 1 + n
    else { rows++; used = n }
    while (used > perRow) { rows++; used -= perRow }
  }
  return rows
}

/** what is left for the content: below the heading band when there is a heading, else the 4 percent margin. { y0, y1, h } */
export function contentArea(heading) {
  const hb = headingBox(heading)
  const y0 = hb ? hb.y1 + HEADING_GAP : FILL_MARGIN
  const y1 = DESIGN_H - FILL_MARGIN
  return { y0, y1, h: y1 - y0 }
}

/**
 * How to move and shrink content whose box is `extent` ({ y0, y1 }) so it sits inside the area under the heading:
 * { s, ty } (scale about the box's top, then move down by ty). Content already inside is left alone; without a heading nothing moves.
 */
export function fitToArea(extent, heading) {
  if (!headingBox(heading)) return { s: 1, ty: 0 }
  const a = contentArea(heading)
  const h = extent.y1 - extent.y0
  if (extent.y0 >= a.y0 && extent.y1 <= a.y1) return { s: 1, ty: 0 }
  const s = Math.min(1, a.h / h)
  return { s, ty: a.y0 + (a.h - h * s) / 2 - extent.y0 * s }
}

/** the extent a box takes after fitToArea */
export function fitted(extent, heading) {
  const { s, ty } = fitToArea(extent, heading)
  return { y0: extent.y0 * s + ty, y1: extent.y1 * s + ty }
}

const rotated = (x, y, w, h, deg) => {
  const r = (deg * Math.PI) / 180
  const half = (w * Math.abs(Math.sin(r)) + h * Math.abs(Math.cos(r))) / 2
  return { y0: y + h / 2 - half, y1: y + h / 2 + half }
}
const union = list => ({ y0: Math.min(...list.map(b => b.y0)), y1: Math.max(...list.map(b => b.y1)) })

/** the deck's vertical extent with the stack behind the front card (cards 0 to 3), before any fitting */
export function deckExtent() {
  return union([0, 1, 2, 3].map(i => {
    const p = deckPose(i)
    const b = rotated(CARD.left + p.x, CARD.top + p.y, CARD.w, CARD.h, p.rot)
    return b
  }))
}

/** the notes' vertical extent: the sheets (the second one 24 lower) with their resting tilt, before any fitting */
export function notesExtent(count) {
  const S = sheetSize(count)
  const tilt = 1.6
  return union(Array.from({ length: Math.min(2, count) }, (_, i) => rotated(0, (DESIGN_H - S.h) / 2 + (i % 2) * 24, S.w, S.h, tilt)))
}

/** a doodle's extent from its props: the card is `pop.h` of the frame high, centred on `pop.y` (its width is the picture's own) */
export function doodleExtent(pop) {
  const h = (pop?.h ?? 0.5) * DESIGN_H
  const cy = (pop?.y ?? 0.5) * DESIGN_H
  return { y0: cy - h / 2, y1: cy + h / 2 }
}

/**
 * The content boxes of one designed shot with a heading, from its props alone: [{ what, y0, y1 }] in design units, and the heading's box.
 * Scenes without a heading prop (or an unknown composition) give no boxes.
 */
export function headingLayout(composition, props = {}) {
  const heading = props.heading
  const hb = headingBox(heading)
  if (!hb) return { heading: null, boxes: [] }
  const a = contentArea(heading)
  const boxes = []
  switch (composition) {
    case 'Picture': boxes.push({ what: 'picture', y0: a.y0, y1: a.y1 }); break
    case 'Card':
    case 'Lines': boxes.push({ what: 'lines', y0: a.y0, y1: a.y1 }); break
    case 'MinuteGrid': boxes.push({ what: 'rows', y0: a.y0, y1: a.y1 }); break
    case 'Deck': boxes.push({ what: 'cards', ...fitted(deckExtent(), heading) }); break
    case 'Notes': boxes.push({ what: 'sheets', ...fitted(notesExtent(Array.isArray(props.pages) ? props.pages.length : 1), heading) }); break
    case 'Doodle': boxes.push({ what: 'card', ...fitted(doodleExtent(props.pop), heading) }); break
    default: break
  }
  return { heading: hb, boxes }
}
