// The Mug's parts, cut from channels/ai-stories/mug/mug-canonical.svg (approved by the owner 2026-12-03), with the
// expressions and moves of sheets/expressions.png and sheets/moves.png (approved the same day, built by
// sheets/make-sheets.py). CANON holds the drawing's geometry in its own units (viewBox 0 0 460 1040, feet on y 975);
// mugMarkup writes one Mug with every part under its own id. Colours come only from the look's CSS variables.
// Never redraw the Mug here: a new shape is drawn on a sheet and approved first.
import { ellipsePath, eyeShapes, limbPath } from '../Dot/geom.js'

const V = k => `var(--c-${k})`
const INK = V('ink'), SUIT = V('suit'), SKIN = V('skin'), HAIR = V('hair'), SHIRT = V('shirt'), TIE = V('accent')
const MUG = V('mug'), COFFEE = V('coffee'), DIM = V('dim'), PAPER = 'var(--paper-sheet)'

/** the eyes' circle: centre and radius of the canonical half-moons (lid at 280, chord 151 to 217 and 233 to 299) */
const EYE_CY = 280 - Math.sqrt(34 * 34 - 33 * 33)

export const CANON = Object.freeze({
  box: Object.freeze({ x: 0, y: 0, w: 460, h: 1040 }),
  feet: 975,
  /** the figure's height in drawing units, hair top (y 108) to the ground line */
  height: 867,
  /** the point between the feet */
  feetX: 227,
  stroke: 5,
  legs: Object.freeze([
    'M112 690 L342 690 L346 905 L236 905 L231 772 L223 772 L218 905 L108 905 Z',
    'M104 900 Q104 893 112 893 L218 893 Q224 893 224 900 L224 930 Q224 937 216 937 L112 937 Q104 937 104 930 Z',
    'M230 900 Q230 893 238 893 L342 893 Q350 893 350 900 L350 930 Q350 937 342 937 L238 937 Q230 937 230 930 Z',
  ]),
  shoes: Object.freeze(['M56 975 Q48 944 98 935 L216 935 Q228 952 220 975 Z', 'M398 975 Q406 944 356 935 L238 935 Q226 952 234 975 Z']),
  /** [path, fill] in draw order */
  torso: Object.freeze([
    ['M168 430 L286 430 L266 672 L188 672 Z', SHIRT],
    ['M212 468 L242 468 L238 486 L216 486 Z', TIE],
    ['M216 486 L238 486 L248 640 L227 666 L206 640 Z', TIE],
    ['M178 668 L276 668 L278 701 L176 701 Z', INK],
    ['M208 672 L246 672 L246 697 L208 697 Z', DIM],
    ['M216 679 L238 679 L238 690 L216 690 Z', INK],
    ['M68 414 Q74 395 106 392 L172 392 L174 540 L202 662 L170 745 L82 745 Q66 745 66 730 Z', SUIT],
    ['M386 414 Q380 395 348 392 L282 392 L280 540 L252 662 L284 745 L372 745 Q388 745 388 730 Z', SUIT],
    ['M174 540 L150 588 L190 632', 'none'],
    ['M280 540 L304 588 L264 632', 'none'],
    ['M80 628 L136 628 L136 660 L80 660 Z', SUIT],
    ['M318 628 L374 628 L374 660 L318 660 Z', SUIT],
  ]),
  /** the sleeves: shoulder, bend and hand of the canonical (mug up) pose; ink 56 wide, suit 46 over it */
  arms: Object.freeze({
    l: Object.freeze({ from: { x: 90, y: 420 }, bend: { x: -15, y: 631 }, to: { x: 122, y: 478 } }),
    r: Object.freeze({ from: { x: 364, y: 420 }, bend: { x: 469, y: 631 }, to: { x: 332, y: 478 } }),
  }),
  /** with the mug lowered (moves sheet): the bends and hands */
  armsLowered: Object.freeze({
    l: Object.freeze({ bend: { x: 48, y: 610 }, to: { x: 132, y: 628 } }),
    r: Object.freeze({ bend: { x: 406, y: 610 }, to: { x: 322, y: 628 } }),
  }),
  sleeve: Object.freeze({ ink: 56, fill: 46 }),
  head: Object.freeze([
    ['M204 400 L204 452 L250 452 L250 400 Z', SKIN],
    ['M198 436 L227 460 L208 478 Z M256 436 L227 460 L246 478 Z', SHIRT],
    ['M122 298 C100 296 98 344 124 348 Z', SKIN],
    ['M332 298 C354 296 356 344 330 348 Z', SKIN],
    ['M128 228 Q122 320 140 368 Q166 412 227 414 Q288 412 314 368 Q332 320 326 228 Z', SKIN],
    ['M226 328 Q235 336 226 344', 'none'],
  ]),
  hair: 'M36 272 Q60 250 88 250 Q70 232 52 212 Q80 200 100 205 Q98 182 92 168 Q112 160 130 170 Q128 128 150 114 Q166 118 172 140 Q186 112 214 108 Q226 114 230 132 Q256 108 282 112 Q296 120 296 140 Q324 128 346 138 Q350 152 342 170 Q376 170 402 196 Q386 210 360 220 Q370 236 384 262 Q362 256 342 262 Q340 280 338 296 Q338 266 330 250 Q326 236 318 232 Q300 228 296 212 Q290 228 276 238 Q262 226 256 212 Q246 232 234 240 Q220 226 214 212 Q204 230 190 236 Q176 226 168 214 Q158 232 148 238 Q136 248 134 262 Q124 290 122 302 Q106 262 96 262 Q60 262 36 272 Z',
  /** half-moon eyes: the lid is a straight line, the white the part of the circle under it; a null lid is wide open
   *  (shocked: a smaller circle, r 30, 6 lower); the pupil sits just under the lid */
  eyes: Object.freeze({
    l: Object.freeze({ cx: 184, cy: EYE_CY, r: 34, lid: 280, pupil: Object.freeze({ x: 190, y: 290, r: 7 }) }),
    r: Object.freeze({ cx: 266, cy: EYE_CY, r: 34, lid: 280, pupil: Object.freeze({ x: 272, y: 290, r: 7 }) }),
  }),
  openEye: Object.freeze({ r: 30, dy: 6 }),
  brows: Object.freeze({ l: 'M150 252 Q182 244 214 250', r: 'M238 250 Q272 244 304 248', width: 12 }),
  mugUp: Object.freeze([
    'M340 360 C412 352 414 480 332 484 L334 456 C382 452 382 390 338 388 Z',
    'M110 336 Q108 318 128 318 L326 318 Q346 318 344 338 L331 526 Q329 548 306 548 L148 548 Q125 548 123 526 Z',
  ]),
  /** the mug's middle, which a tip turns about */
  mugAt: Object.freeze({ x: 227, y: 433 }),
  /** the sip: the mug's bottom seen as it tips toward him */
  mugBottom: ellipsePath(227, 540, 96, 16),
  /** at chest height, seen slightly from above with the coffee showing (rim at y 470) */
  mugLowered: Object.freeze({
    handle: 'M336 500 C392 496 394 600 326 604 L328 580 C366 576 366 524 334 522 Z',
    body: 'M115 470 A112 22 0 0 0 339 470 L326 630 Q324 650 302 650 L152 650 Q130 650 128 630 Z',
    rim: ellipsePath(227, 470, 112, 22),
    coffee: ellipsePath(227, 473, 96, 14),
  }),
  hands: Object.freeze({
    l: Object.freeze(['M98 432 C94 410 122 402 142 410 C162 418 164 440 152 448 C167 456 166 476 152 482 C162 494 156 512 134 512 C108 514 94 496 96 470 Z', 'M128 448 L152 448 M128 481 L151 482']),
    r: Object.freeze(['M356 432 C360 410 332 402 312 410 C292 418 290 440 302 448 C287 456 288 476 302 482 C292 494 298 512 320 512 C346 514 360 496 358 470 Z', 'M326 448 L302 448 M326 481 L303 482']),
  }),
  /** where the hands go when the mug is lowered, from their canonical place */
  handsLowered: Object.freeze({ l: Object.freeze({ dx: 12, dy: 150 }), r: Object.freeze({ dx: -12, dy: 150 }) }),
  /** steam: the canonical wisp (mug up) and the small one beside a lowered mug; ink, then mug colour over it */
  steam: Object.freeze({
    up: 'M268 226 C248 190 300 170 290 135 C280 100 250 90 268 56 C276 40 292 38 298 46',
    lowered: 'M318 462 C306 436 334 424 326 400 C320 384 308 378 316 360',
    width: Object.freeze({ up: [22, 13], lowered: [18, 10] }),
  }),
  /** the walk (moves sheet): the hips block, the hip points and the leg tube's width */
  walk: Object.freeze({
    hips: 'M112 690 L342 690 L342 780 L112 780 Z',
    hip: Object.freeze({ l: { x: 170, y: 720 }, r: { x: 284, y: 720 } }),
    tube: Object.freeze({ ink: 110, fill: 100 }),
  }),
})

/** A walking leg's tube, from the hip through the knee to just above the foot. */
export const legPath = (hip, knee, foot) => limbPath(hip, knee, { x: foot.x, y: foot.y - 40 })
/** A walking shoe, its sole on the foot point, pointing right (dir 1) or left (dir -1). */
export const shoePath = ({ x, y }, dir = 1) => `M${x - 70 * dir} ${y} Q${x - 78 * dir} ${y - 34} ${x - 30 * dir} ${y - 42} L${x + 50 * dir} ${y - 42} Q${x + 66 * dir} ${y - 22} ${x + 60 * dir} ${y} Z`

/** The mouths, by expression (shown only while the face is out from behind the mug). FILLED are ink shapes. */
export const MOUTHS = Object.freeze({
  deadpan: 'M209 374 L245 374',
  sceptical: 'M212 377 Q232 374 248 366',
  worried: 'M210 377 Q218 369 227 376 Q236 383 244 374',
  shocked: ellipsePath(227, 380, 9, 12),
  smug: 'M208 370 Q230 384 250 366',
  exhausted: 'M212 372 Q227 365 242 372 Q227 388 212 372 Z',
})
export const FILLED = Object.freeze(['shocked', 'exhausted'])

/** The marks an expression or a move snaps on: { d, fill, stroke, width }, in drawing units. */
export const MARKS = Object.freeze({
  sweat: Object.freeze({ d: 'M306 258 Q318 276 312 286 Q302 290 300 280 Q299 272 306 258 Z', fill: PAPER, stroke: INK, width: 4 }),
  shock: Object.freeze({ d: 'M352 118 L366 98 M372 136 L392 124 M380 162 L402 160', fill: 'none', stroke: INK, width: 6 }),
  bags: Object.freeze({ d: 'M160 312 Q184 322 208 312 M242 312 Q266 322 290 312', fill: 'none', stroke: DIM, width: 6 }),
  /** the sigh's puff of breath beside the mug */
  sigh: Object.freeze({ d: 'M398 350 q-4 -20 16 -22 q6 -16 24 -8 q18 -6 22 12 q16 6 6 22 q-6 14 -24 8 q-14 10 -28 0 q-20 2 -16 -12 Z', fill: PAPER, stroke: INK, width: 5 }),
  /** the shrug's lines at the shoulders */
  shrug: Object.freeze({ d: 'M40 380 L20 368 M44 404 L18 404 M414 380 L434 368 M410 404 L436 404', fill: 'none', stroke: INK, width: 6 }),
  /** talk: a small puff at the top of the steam on a stressed word */
  puff: Object.freeze({ d: 'M286 52 q-2 -12 10 -13 q4 -10 15 -5 q11 -4 13 7 q10 4 4 13 q-4 9 -15 5 q-9 6 -17 0 q-12 1 -10 -7 Z', fill: PAPER, stroke: INK, width: 4 }),
  /** the same puff on the small wisp beside a lowered mug */
  puffLow: Object.freeze({ d: "M304 352 q-2 -12 10 -13 q4 -10 15 -5 q11 -4 13 7 q10 4 4 13 q-4 9 -15 5 q-9 6 -17 0 q-12 1 -10 -7 Z", fill: PAPER, stroke: INK, width: 4 }),
})

/** One eye: the white (clipping the pupil), the pupil, the rim (the lower arc only) and the lid line. */
function eyeMarkup(id, side) {
  const e = CANON.eyes[side], s = eyeShapes(e)
  return `<clipPath id="${id}-clip-${side}"><path id="${id}-clipshape-${side}" d="${s.white}"/></clipPath>`
    + `<path id="${id}-eye-${side}" d="${s.white}" fill="${PAPER}" stroke="none"/>`
    + `<circle id="${id}-pupil-${side}" cx="${e.pupil.x}" cy="${e.pupil.y}" r="${e.pupil.r}" fill="${INK}" stroke="none" clip-path="url(#${id}-clip-${side})"/>`
    + `<path id="${id}-rim-${side}" d="${s.rim}" fill="none"/>`
    + `<path id="${id}-lid-${side}" d="${s.lidLine}" fill="none"/>`
}

const sleeve = (id, side) => {
  const a = CANON.arms[side], d = limbPath(a.from, a.bend, a.to)
  return `<g id="${id}-arm-${side}" fill="none"><path id="${id}-arm-${side}-ink" d="${d}" stroke="${INK}" stroke-width="${CANON.sleeve.ink}"/>`
    + `<path id="${id}-arm-${side}-fill" d="${d}" stroke="${SUIT}" stroke-width="${CANON.sleeve.fill}"/></g>`
}
const wisp = (id, name, d, [ink, fill], hidden) => `<g id="${id}-steam-${name}" fill="none"${hidden ? ' visibility="hidden"' : ''}>`
  + `<path id="${id}-steam-${name}-ink" d="${d}" stroke="${INK}" stroke-width="${ink}"/><path id="${id}-steam-${name}-fill" d="${d}" stroke="${MUG}" stroke-width="${fill}"/></g>`
const walkLeg = (id, side) => `<g id="${id}-wleg-${side}" fill="none"><path id="${id}-wleg-${side}-ink" d="" stroke="${INK}" stroke-width="${CANON.walk.tube.ink}"/>`
  + `<path id="${id}-wleg-${side}-fill" d="" stroke="${SUIT}" stroke-width="${CANON.walk.tube.fill}"/></g><path id="${id}-wshoe-${side}" d="" fill="${HAIR}"/>`

/**
 * One Mug in its neutral pose, as an SVG group in the canonical drawing's units. Ids: `<id>` (the root, placed and
 * scaled), `<id>-boil` and `<id>-noise` (the line boil), `<id>-figure` (what it wobbles), then: legs (standing) and
 * walk (hips, wleg-l/-r, wshoe-l/-r, hidden until he walks), torso, arm-l/-r (with -ink and -fill), top (what a shrug
 * sinks: head, mouth, hair, eyes, brows, marks), mug (what a sip, bob or lower moves: mug-up, mug-bottom,
 * mug-lowered, hands, steam-up, steam-lowered, puff). `line` scales every stroke width.
 */
export function mugMarkup(id, { line = 1 } = {}) {
  const C = CANON, L = C.mugLowered
  const svg = `<g id="${id}">`
    + `<defs><filter id="${id}-boil" x="-10%" y="-10%" width="120%" height="120%" filterUnits="objectBoundingBox">`
    + `<feTurbulence id="${id}-noise" type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`
    + `<g id="${id}-figure" filter="url(#${id}-boil)" stroke="${INK}" stroke-width="${C.stroke}" stroke-linecap="round" stroke-linejoin="round">`
    + `<g id="${id}-legs"><g fill="${SUIT}">${C.legs.map(d => `<path d="${d}"/>`).join('')}</g>`
    + `<g fill="${HAIR}">${C.shoes.map(d => `<path d="${d}"/>`).join('')}</g></g>`
    + `<g id="${id}-walk" visibility="hidden"><path d="${C.walk.hips}" fill="${SUIT}"/><g id="${id}-wlegs">${walkLeg(id, 'l')}${walkLeg(id, 'r')}</g></g>`
    + `<g id="${id}-torso">${C.torso.map(([d, f]) => `<path d="${d}" fill="${f}"/>`).join('')}</g>`
    + sleeve(id, 'l') + sleeve(id, 'r')
    + `<g id="${id}-top"><g id="${id}-head">${C.head.map(([d, f]) => `<path d="${d}" fill="${f}"/>`).join('')}</g>`
    + `<path id="${id}-mouth" d="${MOUTHS.deadpan}" fill="none" visibility="hidden"/>`
    + `<path id="${id}-hair" d="${C.hair}" fill="${HAIR}"/>`
    + eyeMarkup(id, 'l') + eyeMarkup(id, 'r')
    + `<path id="${id}-brow-l" d="${C.brows.l}" fill="none" stroke-width="${C.brows.width}"/>`
    + `<path id="${id}-brow-r" d="${C.brows.r}" fill="none" stroke-width="${C.brows.width}"/>`
    + `<g id="${id}-marks"></g></g>`
    + `<g id="${id}-mug"><g id="${id}-mug-up" fill="${MUG}">${C.mugUp.map(d => `<path d="${d}"/>`).join('')}</g>`
    + `<path id="${id}-mug-bottom" d="${C.mugBottom}" fill="${DIM}" visibility="hidden"/>`
    + `<g id="${id}-mug-lowered" fill="${MUG}" visibility="hidden"><path d="${L.handle}"/><path d="${L.body}"/><path d="${L.rim}"/><path d="${L.coffee}" fill="${COFFEE}"/></g>`
    + ['l', 'r'].map(s => `<g id="${id}-hand-${s}"><path d="${C.hands[s][0]}" fill="${SKIN}"/><path d="${C.hands[s][1]}" fill="none"/></g>`).join('')
    + wisp(id, 'up', C.steam.up, C.steam.width.up, false) + wisp(id, 'lowered', C.steam.lowered, C.steam.width.lowered, true)
    + `</g><g id="${id}-front-marks"></g></g></g>`
  return line === 1 ? svg : svg.replace(/stroke-width="([\d.]+)"/g, (m, w) => `stroke-width="${Math.round(w * line * 1000) / 1000}"`)
}

/** A mark as SVG, by name (`MARKS`), for the marks groups draw.js fills. */
export const markSvg = name => {
  const m = MARKS[name]
  return m ? `<path d="${m.d}" fill="${m.fill}" stroke="${m.stroke}" stroke-width="${m.width}"/>` : ''
}
