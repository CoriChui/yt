// Dot's expressions: named sets of lids, eye sizes, pupil offsets, brows, mouth and face marks, from
// channels/story/dot/sheets/expressions.png (approved 2026-11-25). A lid is the lid line's y in the canonical drawing,
// or null for a fully open eye. Pupil offsets are from the canonical pupil. An expression snaps on a step; it never tweens.
import { ellipsePath, limbPath } from './geom.js'
import { CANON } from './parts.mjs'

const { l: L, r: R } = CANON.eyes
const eyes = (radii = {}) => ({ l: radii.l ?? L.r, r: radii.r ?? R.r })
const at = (lx, ly, rx, ry) => ({ l: { dx: lx - L.pupil.x, dy: ly - L.pupil.y }, r: { dx: rx - R.pupil.x, dy: ry - R.pupil.y } })

// browTilt: degrees per brow, positive drops the brow's inner end (toward the nose), negative lifts it; 0 is level
const face = f => Object.freeze({ radii: eyes(f.radii), marks: '', body: null, browTilt: { l: 0, r: 0 }, ...f, ...(f.radii ? { radii: eyes(f.radii) } : {}) })

// the sheet's arms, drawn exactly (path) with the elbow and hand a move starts from when it takes the arm over
const arm = (path, elbow, hand, hook = false) => ({ path, elbow: { x: elbow[0], y: elbow[1] }, hand: { x: hand[0], y: hand[1] }, hook })
const HANG_L = arm('M200 535 Q150 590 146 670 q0 10 9 8', [150, 590], [146, 670])
const HANG_R = arm('M410 530 Q452 590 446 668 q-2 10 -10 7', [452, 590], [446, 668])
const CANON_L = { path: null, elbow: { ...CANON.arms.l.bend }, hand: { ...CANON.arms.l.to }, hook: true }
// the mug as the sheet draws it, as an offset of the canonical mug (mug(x, y, rot) on the sheet: dx = x - 447, dy = y - 412)
const putAway = { visible: false, held: false, dx: 0, dy: 0, rot: 0, steam: false, front: false }
const placed = (dx, dy, rot, steam) => ({ visible: true, held: false, dx, dy, rot, steam, front: false })

// the episode sheet's limbs (~/Movies/yt/scratch/dot-ep1/ep1-poses.png, approved 2026-11-25)
const P = (x, y) => ({ x, y })
const limb = (from, bend, to, hook) => arm(limbPath(from, bend, to) + (hook === 'l' ? ` M${to.x} ${to.y} q-6 10 3 14` : hook === 'r' ? ` M${to.x} ${to.y} q6 10 -3 14` : ''), [bend.x, bend.y], [to.x, to.y])
const SHEET_HANG_L = limb(P(200, 535), P(150, 590), P(146, 670), 'l')
const legs = (lk, lf, rk, rf, more = {}) => ({ l: { knee: lk, foot: lf, ...more.l }, r: { knee: rk, foot: rf, ...more.r } })
export const browsAt = (dl, dr) => ({ l: `M238 ${458 + dl} Q260 ${446 + dl} 284 ${456 + dl}`, r: `M326 ${456 + dr} Q342 ${446 + dr} 360 ${454 + dr}` })
const FRONT = at(268, 499, 340, 490)
const none = { fill: '', ink: '', line: '' }
const pose = (b) => ({ mug: putAway, extras: '', props: none, view: 'front', ...b, props: { ...none, ...b.props } })

export const EXPRESSIONS = Object.freeze({
  neutral: face({ lids: { l: L.lid, r: R.lid }, pupils: at(268, 499, 340, 490), brows: { l: CANON.brows.l, r: CANON.brows.r }, mouth: 'neutral' }),
  sceptical: face({ lids: { l: 494, r: null }, pupils: at(268, 499, 345, 486), brows: { l: 'M236 458 L286 468', r: 'M320 454 Q342 436 366 448' }, mouth: 'sceptical',
    body: { arms: { l: HANG_L, r: arm('M412 540 L452 575 L405 596', [452, 575], [405, 596]) }, mug: putAway, extras: '' } }),
  shocked: face({ lids: { l: null, r: null }, radii: { l: 31, r: 22 }, pupils: at(262, 492, 342, 486), brows: { l: 'M232 448 Q262 422 292 446', r: 'M320 450 Q342 428 366 448' }, mouth: 'oh',
    body: { arms: { l: arm('M200 520 Q160 470 150 410 M150 410 l-12 -8 M150 410 l-2 -15', [160, 470], [150, 410]), r: arm('M410 512 Q452 470 456 412 M456 412 l12 -8 M456 412 l2 -15', [452, 470], [456, 412]) },
      mug: placed(23, -92, 35, false), extras: 'M478 352 q-10 20 -20 18 M500 364 q4 20 -6 26' } }),
  eyeRoll: face({ lids: { l: null, r: null }, pupils: at(259, 473, 344, 474), brows: { l: 'M238 452 Q262 444 286 452', r: 'M326 456 Q342 449 358 456' }, mouth: 'flat',
    body: { arms: { l: HANG_L, r: HANG_R }, mug: putAway, extras: '' } }),
  exhausted: face({ lids: { l: 499, r: 491 }, pupils: at(266, 505, 340, 496), brows: { l: 'M238 470 L284 460', r: 'M326 460 L360 470' }, mouth: 'frown', marks: 'M240 527 q22 8 44 0 M328 512 q14 6 28 0',
    body: { arms: { l: arm('M202 540 Q160 620 166 712 q0 10 9 8', [160, 620], [166, 712]), r: arm('M408 540 Q440 630 432 700', [440, 630], [432, 700]) }, mug: placed(-29, 288, 8, false), extras: '' } }),
  awkward: face({ lids: { l: null, r: null }, pupils: at(276, 494, 352, 488), brows: { l: 'M236 460 L286 448', r: 'M326 448 L362 458' }, mouth: 'grin',
    body: { arms: { l: CANON_L, r: arm('M410 512 Q450 460 392 418 M392 418 l-12 -6 M392 418 l-4 -13', [450, 460], [392, 418]) }, mug: putAway, extras: '' } }),

  // the episode poses. asleep and oneEyeOpen are faces only (in bed, the blanket is the plate's)
  asleep: face({ lids: { l: 517, r: 502 }, pupils: FRONT, brows: browsAt(6, 6), mouth: 'closed' }),
  // lying in the sun (scene 12, ref-11): eyes shut, a small smile
  asleepSmile: face({ lids: { l: 517, r: 502 }, pupils: FRONT, brows: browsAt(4, 4), mouth: 'smile' }),
  oneEyeOpen: face({ lids: { l: 494, r: 502 }, pupils: FRONT, brows: browsAt(4, 6), mouth: 'closed' }),
  sitting: face({ lids: { l: 500, r: 491 }, pupils: FRONT, brows: browsAt(4, 4), mouth: 'closed',
    body: pose({ arms: { l: limb(P(200, 535), P(160, 590), P(170, 640), 'l'), r: limb(P(410, 530), P(448, 590), P(440, 640), 'r') },
      legs: legs(P(250, 664), P(244, 718), P(362, 660), P(368, 716)) }) }),
  // mildly content (scene 4, after the first sip): the sitting pose, eyes relaxed, a small smile
  content: face({ lids: { l: 497, r: 489 }, pupils: FRONT, brows: browsAt(2, 2), mouth: 'smile',
    body: pose({ arms: { l: limb(P(200, 535), P(160, 590), P(170, 640), 'l'), r: limb(P(410, 530), P(448, 590), P(440, 640), 'r') },
      legs: legs(P(250, 664), P(244, 718), P(362, 660), P(368, 716)) }) }),
  // richer faces (owner 2026-11-26), set with faceOnly over a sitting or standing body. The pupil's centre stays below
  // its lid and inside the eye, so no eye goes blank
  // pleased with himself (scene 7, ref-7: the tie on): both lids half down over the pupils, one brow up, a small smile
  smirk: face({ lids: { l: 489, r: 483 }, pupils: at(266, 504, 341, 491), brows: browsAt(3, 0), browTilt: { l: 6, r: -5 }, mouth: 'smile' }),
  annoyed: face({ lids: { l: 500, r: 492 }, pupils: at(268, 507, 340, 495), brows: browsAt(8, 8), browTilt: { l: 18, r: 18 }, mouth: 'frown' }),
  determined: face({ lids: { l: 484, r: 477 }, pupils: FRONT, brows: browsAt(5, 5), browTilt: { l: 22, r: 22 }, mouth: 'closed' }),
  sideEye: face({ lids: { l: 496, r: 484 }, pupils: at(275, 502, 350, 490), brows: browsAt(5, 0), browTilt: { l: 6, r: 0 }, mouth: 'flat' }),
  panic: face({ lids: { l: null, r: null }, radii: { l: 31, r: 22 }, pupils: at(262, 494, 342, 488), brows: browsAt(-20, -20), browTilt: { l: -22, r: -22 },
    mouth: 'scream', marks: 'M200 452 q-7 12 0 17 q7 -5 0 -17 M188 486 q-6 10 0 14 q6 -4 0 -14' }),
  rear: face({ lids: { l: L.lid, r: R.lid }, pupils: FRONT, brows: { ...CANON.brows }, mouth: 'neutral',
    body: pose({ view: 'rear', arms: { l: limb(P(205, 540), P(190, 590), P(238, 612)), r: limb(P(405, 535), P(420, 590), P(372, 612)) },
      props: { line: 'M262 604 Q305 616 348 600' } }) }),
  // almost edge-on, facing right (owner pick 2026-11-25, edge5 sheet variant D): both arms hang at the body; both toes
  // point forward; the big eye squeezed to a thin oval on the body's front half, with a brow and a mouth line
  edgeOn: face({ lids: { l: L.lid, r: R.lid }, pupils: FRONT, brows: { ...CANON.brows }, mouth: 'neutral',
    body: pose({ view: 'edge', arms: { l: limb(P(296, 530), P(262, 604), P(280, 678), 'r'), r: limb(P(314, 530), P(350, 600), P(334, 676), 'r') },
      legs: legs(P(296, 700), P(294, 780), P(314, 700), P(316, 780), { l: { hip: P(298, 616), toe: P(30, 3) }, r: { hip: P(312, 616), toe: P(30, 3) } }),
      props: { fill: ellipsePath(318, 490, 7, 22), ink: 'M321 494 m-4.5 0 a4.5 4.5 0 1 0 9 0 a4.5 4.5 0 1 0 -9 0', line: 'M313 462 Q320 456 326 460 M314 562 l10 -1' } }) }),
  // after the trip (owner pick 2026-11-25, fall-tv sheet C): flat face down, seen from above, so the back of the body;
  // arms flung up and out, legs spread, the tie end peeking out under the body, impact marks over the head
  faceDown: face({ lids: { l: L.lid, r: R.lid }, pupils: FRONT, brows: { ...CANON.brows }, mouth: 'neutral',
    body: pose({ view: 'down', arms: { l: limb(P(200, 535), P(140, 520), P(100, 470)), r: limb(P(410, 530), P(470, 514), P(512, 466)) },
      legs: legs(P(222, 690), P(196, 752), P(388, 690), P(414, 752), { l: { hip: P(262, 612), toe: P(-30, 4) }, r: { hip: P(346, 606), toe: P(32, 3) } }),
      props: { line: 'M250 392 l-10 -16 M305 384 l0 -20 M360 392 l10 -16' } }) }),
  floating: face({ lids: { l: 498, r: 490 }, pupils: FRONT, brows: browsAt(4, 4), mouth: 'smile',
    body: pose({ arms: { l: limb(P(200, 520), P(150, 450), P(236, 418)), r: limb(P(410, 515), P(462, 446), P(378, 414)) },
      // the legs cross, so each toe points the other way
      legs: legs(P(300, 690), P(350, 760), P(318, 690), P(262, 762), { l: { toe: P(32, 3) }, r: { toe: P(-30, 4) } }) }) }),
  brushing: face({ lids: { l: 500, r: 492 }, pupils: FRONT, brows: browsAt(4, 4), mouth: 'small',
    body: pose({ arms: { l: SHEET_HANG_L, r: limb(P(410, 530), P(446, 610), P(372, 572)) },
            // owner notes 2026-11-26: the brush head covers the mouth, the arm holds the handle over the body
      armsFront: { r: true }, grips: { r: 'hold' },
      props: { ink: 'M320 562 L374 568 L373 576 L319 569 Z', fill: 'M284 553 Q284 550 288 550 L320 553 Q324 554 323 558 L322 568 Q321 572 317 571 L287 569 Q283 568 283 564 Z',
        line: 'M289 556 L318 558 M289 561 L318 563 M289 566 L318 567' } }) }),
  combing: face({ lids: { l: 484, r: 478 }, pupils: at(270, 493, 341.4, 485.8), brows: browsAt(-2, -2), mouth: 'neutral',
    // the comb is on top of the head, so it shows from behind too (owner note 2026-11-26)
    body: pose({ arms: { l: SHEET_HANG_L, r: limb(P(410, 520), P(478, 440), P(352, 392)) }, propsBehind: true, grips: { r: 'hold' },
      props: { fill: 'M300 382 L362 388 L360 398 L298 392 Z', line: 'M304 392 l-1 9 M314 393 l-1 9 M324 394 l-1 9 M334 395 l-1 9 M344 396 l-1 9' } }) }),
  playing: face({ lids: { l: 474, r: 470 }, pupils: FRONT, brows: browsAt(-6, -6), mouth: 'closed',
    body: pose({ arms: { l: limb(P(200, 535), P(200, 610), P(262, 640)), r: limb(P(410, 530), P(410, 610), P(348, 640)) },
      props: { fill: 'M248 626 Q305 612 362 626 Q378 650 364 662 Q350 668 336 652 L274 652 Q260 668 246 662 Q232 650 248 626 Z', line: 'M266 636 l10 0 M271 631 l0 10 M340 634 l3 3 M348 640 l3 3' } }) }),
  shakingOff: face({ lids: { l: 510, r: 500 }, pupils: FRONT, brows: browsAt(8, 8), mouth: 'closed',
    body: pose({ arms: { l: limb(P(200, 535), P(140, 520), P(118, 470)), r: limb(P(410, 530), P(470, 512), P(492, 460)) },
      legs: legs(P(230, 700), P(216, 780), P(384, 690), P(398, 780)),
      props: { line: 'M170 440 q-30 70 0 150 M150 470 q-20 50 0 100 M440 440 q30 70 0 150 M460 470 q20 50 0 100',
        fill: ['M140 400', 'M470 410', 'M120 560', 'M500 580', 'M300 370', 'M330 700'].map(m => `${m} q6 10 0 14 q-6 -4 0 -14 Z`).join(' ') } }) }),
})

const copy = v => JSON.parse(JSON.stringify(v))

/** Put an expression's face on a pose (a new pose; the old one is not changed). */
export function withFace(pose, name) {
  const e = EXPRESSIONS[name]
  return { ...pose, expression: name, lids: { ...e.lids }, radii: { ...e.radii }, pupils: copy(e.pupils), brows: { ...e.brows }, browTilt: { ...e.browTilt }, mouth: e.mouth, marks: e.marks }
}

const STANDING = () => ({ l: { knee: { ...CANON.legs.l.bend }, foot: { ...CANON.legs.l.to } }, r: { knee: { ...CANON.legs.r.bend }, foot: { ...CANON.legs.r.to } } })

/** Put an expression's sheet pose (arms, legs, mug, extra strokes, props, view) on a pose. Neutral and face-only
 *  expressions bring no arms; any expression ends a sheet's view, props and legs (Dot stands, front-on, again). */
export function withBody(pose, name) {
  const b = EXPRESSIONS[name].body
  const out = { ...pose, view: b?.view ?? 'front', props: { ...none, ...b?.props }, armsFront: { ...b?.armsFront }, sheetLegs: !!b?.legs, propsBehind: !!b?.propsBehind, grips: { ...b?.grips } }
  if (b?.legs) out.legs = copy(b.legs)
  else if (pose.sheetLegs) out.legs = STANDING()
  if (!b) return out
  // not holding the mug, no sheet pose brings a mug (or the shocked mug's motion lines) back
  if (pose.holding !== 'mug') return { ...out, arms: copy(b.arms), mug: { ...putAway }, extras: '' }
  return { ...out, arms: copy(b.arms), mug: { ...b.mug }, extras: b.extras }
}

/** What Dot can hold: the mug (the canonical pose), nothing (the right arm hangs, as the eye-roll sheet draws it) or
 *  the TV remote (ep1 sheet), or the game controller (pad: both hands on it, in front of the body; the playing pose's
 *  drawn pad stays with that pose). The toothbrush and comb come with their poses. */
export const ITEMS = Object.freeze(['mug', 'nothing', 'remote', 'pad'])
/** the hands on the controller, low in front of the body (scene 6) */
export const PAD_HOLD = Object.freeze({ l: { elbow: { x: 160, y: 640 }, hand: { x: 254, y: 584 } }, r: { elbow: { x: 450, y: 640 }, hand: { x: 356, y: 584 } } })

/** The pose with Dot holding `item`: the right arm and the mug as that item has them. */
export function holdItem(pose, item) {
  if (item === 'nothing') return { ...pose, holding: item, arms: { ...pose.arms, r: copy(HANG_R) }, mug: { ...putAway } }
  if (item === 'pad') return { ...pose, holding: item, mug: { ...putAway }, armsFront: { ...pose.armsFront, l: true, r: true }, grips: { ...pose.grips, l: 'wrap', r: 'wrap' },
    arms: { l: { path: null, hook: false, ...copy(PAD_HOLD.l) }, r: { path: null, hook: false, ...copy(PAD_HOLD.r) } } }
  // the remote goes in the hand where it is (a sheet pose's arm stays as drawn), else the canonical raised hand
  if (item === 'remote') return { ...pose, holding: item, mug: { ...putAway },
    arms: { ...pose.arms, r: pose.arms.r.path ? copy(pose.arms.r) : { path: null, elbow: { ...CANON.arms.r.bend }, hand: { ...CANON.arms.r.to }, hook: false } } }
  return { ...pose, holding: item, arms: { ...pose.arms, r: { path: null, elbow: { ...CANON.arms.r.bend }, hand: { ...CANON.arms.r.to }, hook: false } },
    mug: { visible: true, held: true, dx: 0, dy: 0, rot: 0, steam: true, front: false } }
}
