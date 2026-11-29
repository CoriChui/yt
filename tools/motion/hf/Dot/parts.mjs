// Dot's parts, cut from channels/story/dot/dot-canonical.svg (approved by the owner 2026-11-25). CANON holds the neutral
// geometry in the drawing's own units; dotMarkup writes one Dot as SVG with every part under its own id, so two Dots
// in one page never share an id. Colours come only from the look's CSS variables. Never redraw Dot here: a new shape is
// drawn on a sheet in channels/story/dot/sheets/ and approved first.
import { ellipsePath, eyeShapes, limbPath } from './geom.js'

const ACCENT = 'var(--c-accent)'
const INK = 'var(--c-ink)'
const WHITE = 'var(--paper-sheet)'

/** the flat colour of the river mud on the body (the look's colors.mud, dim where a look has none), and its smears in drawing units (the body is x 195-414, y 404-620) */
export const MUD = 'var(--c-mud, var(--c-dim))'
export const MUD_SHAPES = [
  // four small smears (top left, right shoulder, low left, low right) and two short drips: he still reads as orange
  'M214 448 C228 428 262 424 278 430 C270 444 246 446 232 460 C222 462 214 458 214 448 Z',
  'M382 440 C402 446 410 466 404 484 C394 478 386 462 372 458 C372 450 376 444 382 440 Z',
  'M198 540 C210 530 226 534 232 548 C222 556 206 556 198 550 Z',
  'M372 560 C388 552 406 556 410 568 C398 580 380 578 372 560 Z',
  'M244 440 L254 440 C255 456 252 468 249 478 C245 468 243 456 244 440 Z',
  'M208 548 L220 548 C221 566 218 580 214 592 C209 580 207 566 208 548 Z',
]
export const CANON = Object.freeze({
  /** the canonical drawing's box (viewBox 100 330 400 460): Dot's feet stand on y 783 */
  box: Object.freeze({ x: 100, y: 330, w: 400, h: 460 }),
  feet: 783,
  stroke: 5,
  body: 'M195 520 C190 432 272 398 318 404 C392 412 424 472 414 542 C405 604 332 624 280 615 C222 606 199 572 195 520 Z',
  eyes: Object.freeze({
    l: Object.freeze({ cx: 262, cy: 492, r: 27, lid: 488, pupil: Object.freeze({ x: 268, y: 499, r: 9 }) }),
    r: Object.freeze({ cx: 342, cy: 486, r: 18, lid: 481, pupil: Object.freeze({ x: 340, y: 490, r: 7 }) }),
  }),
  brows: Object.freeze({ l: 'M238 458 Q260 446 284 456', r: 'M326 456 Q342 446 360 454' }),
  collar: 'M266 598 L303 594 L291 621 Z M307 594 L344 592 L322 619 Z',
  tie: 'M298 597 L313 597 L316 611 L297 612 Z M297 612 L316 611 L330 650 L309 682 L288 652 Z',
  arms: Object.freeze({
    l: Object.freeze({ from: { x: 200, y: 535 }, bend: { x: 150, y: 580 }, to: { x: 138, y: 650 } }),
    r: Object.freeze({ from: { x: 410, y: 520 }, bend: { x: 452, y: 500 }, to: { x: 462, y: 456 } }),
  }),
  /** the small hook drawn at a free hand, relative to the hand point */
  hook: 'q-6 10 3 14',
  legs: Object.freeze({
    l: Object.freeze({ from: { x: 262, y: 612 }, bend: { x: 244, y: 700 }, to: { x: 236, y: 780 }, toe: { x: -30, y: 4 } }),
    r: Object.freeze({ from: { x: 346, y: 606 }, bend: { x: 370, y: 690 }, to: { x: 378, y: 780 }, toe: { x: 32, y: 3 } }),
  }),
  mug: Object.freeze({
    cup: 'M447 412 L481 412 L477 454 L451 454 Z',
    handle: 'M480 420 q16 0 14 14 q-2 12 -16 10',
    steam: 'M462 400 q7 -10 0 -20 q-7 -10 2 -20',
    /** the hand holding it in the canonical pose; the mug moves with that hand */
    hand: Object.freeze({ x: 462, y: 456 }),
  }),
  /** side view C (owner pick 2026-11-25), facing right: where the face, neck, shoulders and hips go when Dot turns to
   *  walk. Facing left mirrors these about x 305. Mouth and neck move by their centre; the neck narrows to sx. */
  side: Object.freeze({
    eyes: Object.freeze({ l: Object.freeze({ x: 350, y: 490 }), r: Object.freeze({ x: 392, y: 484 }) }),
    mouth: Object.freeze({ x: 387, y: 564 }),
    neck: Object.freeze({ cx: 375, sx: 0.8 }),
    arms: Object.freeze({ l: Object.freeze({ x: 214, y: 540 }), r: Object.freeze({ x: 404, y: 548 }) }),
    hips: Object.freeze({ l: Object.freeze({ x: 298, y: 613 }), r: Object.freeze({ x: 314, y: 612 }) }),
    toe: Object.freeze({ x: 32, y: 3 }),
  }),
  /** almost edge-on (owner pick 2026-11-25, edge5 sheet variant D): the body a 52-wide lens, the tie squeezed */
  edge: Object.freeze({
    body: 'M305 402 C331 406 331 470 331 512 C331 566 323.2 618 305 620 C286.8 618 279 566 279 512 C279 470 279 406 305 402 Z',
    /** the tie squeezed like the face: knot, then the blade, its tip forward */
    tie: 'M310 598 L320 598 L321 612 L310 612 Z M310 612 L321 612 L328 650 L318 682 L308 652 Z',
  }),
  /** face down, seen from above (owner pick 2026-11-25, fall-tv sheet C): only the tie end peeks out under the body */
  down: Object.freeze({ tie: 'M300 614 L314 614 L322 652 L308 672 L294 652 Z' }),
  /** the TV remote (ep1 sheet), drawn in the canonical right hand; it moves with that hand */
  remote: Object.freeze({
    body: 'M452 428 L472 427 L473 487 L453 488 Z',
    button: 'M462 436 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0',
    keys: 'M457 452 l10 0 M457 462 l10 0 M457 472 l10 0',
    hand: Object.freeze({ x: 462, y: 456 }),
  }),
  /** the centre of the canonical mouth, which the side view moves */
  mouthAt: Object.freeze({ x: 303, y: 562 }),
  /** the two melt drawings of sheets/moves.png: half (sagging, dripping) and full (a puddle with eyes) */
  melt: Object.freeze({
    half: Object.freeze({
      body: 'M180 610 C175 530 250 478 305 478 C370 478 440 528 432 612 C445 640 455 690 440 700 C425 705 425 672 415 658 C360 672 250 674 205 662 C195 690 175 702 168 682 C160 662 182 636 180 610 Z',
      face: 'translate(0 82)', neck: 'translate(0 70)', lids: Object.freeze({ l: 500, r: 492 }),
      arms: Object.freeze({ l: Object.freeze({ from: { x: 182, y: 600 }, bend: { x: 140, y: 660 }, to: { x: 150, y: 740 } }), r: Object.freeze({ from: { x: 428, y: 600 }, bend: { x: 470, y: 660 }, to: { x: 460, y: 740 } }) }),
      legs: Object.freeze({ l: Object.freeze({ from: { x: 262, y: 668 }, bend: { x: 258, y: 730 }, to: { x: 256, y: 780 } }), r: Object.freeze({ from: { x: 350, y: 666 }, bend: { x: 356, y: 730 }, to: { x: 356, y: 780 } }) }),
    }),
    full: Object.freeze({
      body: 'M140 770 C150 735 230 722 305 724 C390 726 470 738 475 768 C478 790 400 795 305 794 C210 793 135 792 140 770 Z',
      face: 'translate(42 310) scale(0.85)', lids: Object.freeze({ l: 496, r: 489 }),
      tie: 'M354 745 L354 761 L341 763 L341 743 Z M341 743 L341 763 L302 760 L276 753 L303 743 Z',
      /** where the mug is left standing, as an offset of the canonical mug */
      mug: Object.freeze({ dx: 23, dy: 324 }),
    }),
  }),
})

/** Mouth shapes by name (moves.png, expressions.png). A name in FILLED is an ink shape, the rest are ink lines. */
export const MOUTHS = Object.freeze({
  neutral: 'M288 562 Q302 566 318 559',
  closed: 'M290 563 L318 562',
  small: ellipsePath(304, 563, 9, 6),
  wide: ellipsePath(304, 566, 15, 13),
  oh: ellipsePath(304, 566, 11, 14),
  /** panic: a wide, tall open mouth */
  scream: ellipsePath(304, 570, 17, 19),
  sceptical: 'M288 564 L320 556',
  flat: 'M286 563 L320 562',
  frown: 'M290 566 Q303 559 317 566',
  grin: 'M262 552 Q303 586 344 548',
  smile: 'M284 558 Q303 574 322 557',
  /** the puddle has no mouth */
  none: '',
})
export const FILLED = Object.freeze(['small', 'wide', 'oh', 'scream'])

const footPath = leg => `M${leg.to.x} ${leg.to.y} l${leg.toe.x} ${leg.toe.y}`

/** One eye: its white (clipping the pupil), the pupil, the rim and the lid line. */
function eyeMarkup(id, side, e) {
  const s = eyeShapes(e)
  return `<clipPath id="${id}-clip-${side}"><path id="${id}-clipshape-${side}" d="${s.white}"/></clipPath>`
    + `<path id="${id}-eye-${side}" d="${s.white}" fill="${WHITE}" stroke="none"/>`
    + `<circle id="${id}-pupil-${side}" cx="${e.pupil.x}" cy="${e.pupil.y}" r="${e.pupil.r}" fill="${INK}" stroke="none" clip-path="url(#${id}-clip-${side})"/>`
    + `<path id="${id}-rim-${side}" d="${s.rim}" fill="none"/>`
    + `<path id="${id}-lid-${side}" d="${s.lidLine}" fill="none"/>`
}

/**
 * One Dot in its neutral pose, as an SVG group in the canonical drawing's units. Ids: `<id>` (the root, to place and
 * scale), `<id>-figure` (what the boil filter wobbles), `<id>-boil` and `<id>-noise` (the filter), then one per part:
 * body, eye/pupil/rim/lid/clip-l and -r, brow-l, brow-r, mouth, collar, tie, arm-l, arm-r, hand-l, hand-r, leg-l, leg-r,
 * foot-l, foot-r, mug (a group holding mug-cup, mug-handle, mug-steam), top (the group of body, face, collar and tie
 * that a walk bobs), face (eyes, brows, mouth, marks), neck (collar and tie), tie-flat (the tie lying in the puddle or
 * side-on), props-fill, props-ink and props-line (what a sheet pose draws in front: toothbrush, comb, pad, drops) and
 * remote (the held TV remote).
 * `line` scales every stroke width (default 1, the canonical weight).
 */
/** a held remote picture: its length in drawing units, and where the hand holds it (a share of its length from the front) */
export const REMOTE_PIC = Object.freeze({ length: 76, grip: 0.78 })
/** the controller picture's width in drawing units, and how far below the line between the hands its middle sits */
export const PAD_PIC = Object.freeze({ width: 112, drop: 0 })
const r2 = n => Math.round(n * 100) / 100
// the held pictures (scenes 5-6), drawn before the arms in front so the hands hold them: the remote pointing along +x
// from the hand (draw.js turns it along the forearm), the pad centred
function heldMarkup(id, pictures = {}) {
  let out = ''
  const rp = pictures.remote
  if (rp) {
    const len = REMOTE_PIC.length, w = len * rp.w / rp.h
    out += `<g id="${id}-remote-pic" visibility="hidden"><g transform="rotate(90)"><image href="./${rp.href}" x="${r2(-w / 2)}" y="${r2(-len * REMOTE_PIC.grip)}" width="${r2(w)}" height="${len}" preserveAspectRatio="none"/></g></g>`
  }
  const pp = pictures.pad
  if (pp) {
    const w = PAD_PIC.width, h = w * pp.h / pp.w
    out += `<g id="${id}-pad" visibility="hidden"><image href="./${pp.href}" x="${r2(-w / 2)}" y="${r2(-h / 2)}" width="${w}" height="${r2(h)}" preserveAspectRatio="none"/></g>`
  }
  return out
}

export function dotMarkup(id, { line = 1, tucked = false, pictures = {} } = {}) {
  const { arms, legs, mug } = CANON
  // tucked (under a blanket): the arms and legs are clipped to the body's outline
  const svg = (tucked ? `<g id="${id}" clip-path="url(#${id}-tucked)"><clipPath id="${id}-tucked" clipPathUnits="userSpaceOnUse"><path d="${CANON.body}"/></clipPath>` : `<g id="${id}">`)
    + `<defs><filter id="${id}-boil" x="-10%" y="-10%" width="120%" height="120%" filterUnits="objectBoundingBox">`
    + `<feTurbulence id="${id}-noise" type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`
    + `<g id="${id}-figure" filter="url(#${id}-boil)" stroke="${INK}" stroke-width="${CANON.stroke}" stroke-linecap="round" stroke-linejoin="round">`
    + `<path id="${id}-leg-l" d="${limbPath(legs.l.from, legs.l.bend, legs.l.to)}" fill="none"/>`
    + `<path id="${id}-leg-r" d="${limbPath(legs.r.from, legs.r.bend, legs.r.to)}" fill="none"/>`
    + `<path id="${id}-foot-l" d="${footPath(legs.l)}" fill="none" stroke-width="9"/>`
    + `<path id="${id}-foot-r" d="${footPath(legs.r)}" fill="none" stroke-width="9"/>`
    + `<path id="${id}-arm-l" d="${limbPath(arms.l.from, arms.l.bend, arms.l.to)}" fill="none"/>`
    + `<path id="${id}-hand-l" d="M${arms.l.to.x} ${arms.l.to.y} ${CANON.hook}" fill="none"/><path id="${id}-palm-l" d="" fill="${INK}" stroke="none"/><path id="${id}-fingers-l" d="" fill="none"/>`
    + `<path id="${id}-arm-r" d="${limbPath(arms.r.from, arms.r.bend, arms.r.to)}" fill="none"/>`
    + `<path id="${id}-hand-r" d="" fill="none"/><path id="${id}-palm-r" d="" fill="${INK}" stroke="none"/><path id="${id}-fingers-r" d="" fill="none"/>`
    + `<path id="${id}-extras" d="" fill="none" stroke-width="3"/>`
    + `<g id="${id}-mug"><path id="${id}-mug-cup" d="${mug.cup}" fill="${WHITE}"/><path id="${id}-mug-handle" d="${mug.handle}" fill="none" stroke-width="4"/><path id="${id}-mug-steam" d="${mug.steam}" fill="none" stroke-width="3"/></g>`
    + `<g id="${id}-top"><path id="${id}-body" d="${CANON.body}" fill="${ACCENT}"/>`
    // river mud (scene 10): flat grey-brown smears and drips on the body, cut by its outline; shown when the Dot has mud: true
    + `<clipPath id="${id}-mudclip" clipPathUnits="userSpaceOnUse"><path d="${CANON.body}"/></clipPath>`
    + `<g id="${id}-mud" clip-path="url(#${id}-mudclip)" visibility="hidden" fill="${MUD}" stroke="none">${MUD_SHAPES.map(d => `<path d="${d}"/>`).join('')}</g>`
    // from behind and turned, the eye he faces with peeks round the body's edge, cut by the body (owner note 2026-11-26)
    + `<clipPath id="${id}-bodyclip" clipPathUnits="userSpaceOnUse"><path d="${CANON.body}"/></clipPath>`
    + `<g id="${id}-face">`
    + eyeMarkup(id, 'r', CANON.eyes.r) + eyeMarkup(id, 'l', CANON.eyes.l)
    + `<path id="${id}-brow-l" d="${CANON.brows.l}" fill="none" stroke-width="6"/>`
    + `<path id="${id}-brow-r" d="${CANON.brows.r}" fill="none" stroke-width="6"/>`
    + `<path id="${id}-mouth" d="${MOUTHS.neutral}" fill="none"/>`
    + `<path id="${id}-marks" d="" fill="none" stroke-width="3"/></g>`
    + `<g id="${id}-neck"><path id="${id}-collar" d="${CANON.collar}" fill="${WHITE}"/>`
    + `<path id="${id}-tie" d="${CANON.tie}" fill="${INK}"/></g>`
    + `<path id="${id}-tie-flat" d="" fill="${INK}"/></g>`
    + heldMarkup(id, pictures)
    // an arm a move or pose draws over the body (washing, the brush hand); it is drawn here or as arm-l/arm-r, not both
    + `<path id="${id}-arm-l-front" d="" fill="none"/><path id="${id}-hand-l-front" d="" fill="none"/><path id="${id}-palm-l-front" d="" fill="${INK}" stroke="none"/><path id="${id}-fingers-l-front" d="" fill="none"/>`
    + `<path id="${id}-arm-r-front" d="" fill="none"/><path id="${id}-hand-r-front" d="" fill="none"/><path id="${id}-palm-r-front" d="" fill="${INK}" stroke="none"/><path id="${id}-fingers-r-front" d="" fill="none"/>`
    + `<path id="${id}-props-fill" d="" fill="${WHITE}" stroke-width="4"/>`
    + `<path id="${id}-props-ink" d="" fill="${INK}" stroke="none"/>`
    + `<path id="${id}-props-line" d="" fill="none" stroke-width="3"/>`
    + `<g id="${id}-remote" visibility="hidden"><path d="${CANON.remote.body}" fill="${WHITE}" stroke-width="4"/>`
    + `<path d="${CANON.remote.button}" fill="${INK}" stroke="none"/><path d="${CANON.remote.keys}" fill="none" stroke-width="3"/></g>`
    + `</g></g>`
  // line: the stroke weight against the canonical drawing's (to match a backdrop drawn thinner or thicker)
  return line === 1 ? svg : svg.replace(/stroke-width="([\d.]+)"/g, (m, w) => `stroke-width="${Math.round(w * line * 1000) / 1000}"`)
}

/**
 * A Dot's parts that go in front of its body (arms and hands drawn over it, the sheet props, the mug), again: drawn
 * after a layer over the Dot (a table), so the table hides the body but not the hands on it. `<id>-fore` is placed
 * like the Dot; `<id>-fore-mug` shows the mug only while it is in front of the body.
 */
export function foreMarkup(id, { line = 1 } = {}) {
  const use = part => `<use href="#${id}-${part}"/>`
  return `<g id="${id}-fore"><g filter="url(#${id}-boil)" stroke="${INK}" stroke-width="${Math.round(CANON.stroke * line * 1000) / 1000}" stroke-linecap="round" stroke-linejoin="round">`
    + ['arm-l-front', 'hand-l-front', 'palm-l-front', 'fingers-l-front', 'arm-r-front', 'hand-r-front', 'palm-r-front', 'fingers-r-front'].map(use).join('')
    + `<g id="${id}-fore-mug" display="none">${use('mug')}</g>`
    + ['props-fill', 'props-ink', 'props-line'].map(use).join('') + '</g></g>'
}
