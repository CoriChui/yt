// Dot's moves for scenes 9 and 10 (the manhole and the sewer, 2026-11-27), spread into MOVES by moves.js. Same shape as
// moves.js: { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }. Points are in the canonical
// drawing's units. Whole-figure turns use pose.spin (about the feet, draw.js); spinAbout keeps the body's middle where
// it is while the figure turns, so a tumble or a dive turns about his middle.
import { CANON } from './parts.mjs'
import { EXPRESSIONS, withBody } from './expressions.js'

const STEP = 12
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, u) => a + (b - a) * u
const P = (x, y) => ({ x, y })
const lp = (p, q, u) => P(lerp(p.x, q.x, u), lerp(p.y, q.y, u))
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = u => u * u * (3 - 2 * u)
const easeOut = u => 1 - (1 - u) ** 3
const flip = elapsed => (Math.floor(elapsed * STEP / 2 + 1e-6) % 2 ? 1 : -1)
const r2 = v => Math.round(v * 100) / 100
const armTo = (arm, t, u) => ({ ...arm, path: null, hook: false, elbow: lp(arm.elbow, t.elbow, u), hand: lp(arm.hand, t.hand, u) })
const legTo = (leg, t, u) => ({ ...leg, knee: lp(leg.knee, t.knee, u), foot: lp(leg.foot, t.foot, u) })
const needsSeconds = o => (isNum(o.seconds) && o.seconds > 0 ? [] : ['needs seconds (above 0)'])

const FEET = P(305, CANON.feet)
/** the middle of the body, which a tumble turns about */
export const MIDDLE = Object.freeze({ x: 305, y: 512 })
const rotAbout = (q, c, deg) => { const a = deg * Math.PI / 180, dx = q.x - c.x, dy = q.y - c.y; return P(c.x + dx * Math.cos(a) - dy * Math.sin(a), c.y + dx * Math.sin(a) + dy * Math.cos(a)) }

/** The pose turned `deg` about the body's middle (and `at`, a drawing point, if given), as a pose with spin and x, y
 *  moved so that point stays where it was at spin 0. `base` is the pose's x, y at spin 0. */
export function spinAbout(p, base, deg, at = MIDDLE) {
  const s = p.size / 216, turned = rotAbout(at, FEET, deg)
  return { ...p, spin: r2(deg), x: base.x + (at.x - turned.x) * s, y: base.y + (at.y - turned.y) * s }
}

// the pressed pose (scene 9b): arms bent out and down, hands flat on the ground; the legs folded up behind the body
const PRESSED = {
  arms: { l: { elbow: P(150, 600), hand: P(112, 668) }, r: { elbow: P(460, 600), hand: P(500, 668) } },
  legs: { l: { knee: P(262, 590), foot: P(290, 604) }, r: { knee: P(348, 590), foot: P(322, 604) } },
}
/** the pose turned to `deg` about the body's middle, from wherever it is now (the middle stays where it is on screen) */
export function respin(p, deg, at = MIDDLE) {
  const s = p.size / 216, cur = rotAbout(at, FEET, p.spin ?? 0), nu = rotAbout(at, FEET, deg)
  return { ...p, spin: r2(deg), x: p.x + (cur.x - nu.x) * s, y: p.y + (cur.y - nu.y) * s }
}
// lying on the back, seen from above (the head up the frame): arms out, legs apart
const FLAT = {
  arms: { l: { elbow: P(150, 580), hand: P(92, 650) }, r: { elbow: P(460, 580), hand: P(518, 650) } },
  legs: { l: { knee: P(262, 704), foot: P(232, 782) }, r: { knee: P(348, 704), foot: P(378, 782) } },
}
// the thin view's shoulders (on the lens's edges) and its arms hanging just outside the lens, where the squeezed front's were
const EDGE_SHOULDERS = Object.freeze({ l: P(284, 532), r: P(326, 532) })
const EDGE_HANG = { l: { elbow: P(262, 598), hand: P(262, 668) }, r: { elbow: P(348, 598), hand: P(348, 666) } }
// the arms straight up beside the head, thin: the dive through the slot (edge view)
const DIVE_ARMS = { l: { elbow: P(292, 452), hand: P(294, 366) }, r: { elbow: P(318, 452), hand: P(316, 366) } }
// the sewer: arms flung up and out, one leg tucked, one kicking (the fall), and the water flail's four keys
const FALL = {
  arms: { l: { elbow: P(160, 450), hand: P(112, 372) }, r: { elbow: P(460, 440), hand: P(512, 366) } },
  legs: { l: { knee: P(250, 690), foot: P(204, 742) }, r: { knee: P(366, 706), foot: P(414, 770) } },
}
const FLAIL = [
  { arms: { l: { elbow: P(150, 470), hand: P(110, 390) }, r: { elbow: P(450, 600), hand: P(500, 676) } }, legs: { l: { knee: P(250, 690), foot: P(214, 752) }, r: { knee: P(360, 700), foot: P(396, 776) } } },
  { arms: { l: { elbow: P(150, 600), hand: P(100, 676) }, r: { elbow: P(462, 470), hand: P(506, 388) } }, legs: { l: { knee: P(246, 700), foot: P(210, 776) }, r: { knee: P(362, 690), foot: P(398, 750) } } },
]
// the pose a floating Dot lies in: the sheet's hands behind the head, the legs crossed
const FLOAT = (() => {
  const b = EXPRESSIONS.floating.body
  return { arms: { l: { elbow: b.arms.l.elbow, hand: b.arms.l.hand }, r: { elbow: b.arms.r.elbow, hand: b.arms.r.hand } }, legs: b.legs }
})()
// the limp hang of a Dot that has stopped (arms drifting out a little, legs hanging)
const LIMP = {
  arms: { l: { elbow: P(160, 596), hand: P(128, 664) }, r: { elbow: P(450, 596), hand: P(482, 664) } },
  legs: { l: { knee: P(266, 704), foot: P(250, 780) }, r: { knee: P(344, 704), foot: P(362, 780) } },
}
export const POSES = Object.freeze({ FLAT, DIVE_ARMS, FALL, FLAIL, FLOAT, LIMP })

export const SEWER_MOVES = Object.freeze({
  // lying flat on his back, seen from above: arms out, legs apart (the shot is from above, so he is drawn standing)
  lieFlat: {
    seconds: () => 0, parts: ['arms', 'legs', 'armsFront'],
    apply: p => ({ ...p, armsFront: {}, arms: { l: armTo(p.arms.l, FLAT.arms.l, 1), r: armTo(p.arms.r, FLAT.arms.r, 1) },
      legs: { l: legTo(p.legs.l, FLAT.legs.l, 1), r: legTo(p.legs.r, FLAT.legs.r, 1) } }),
  },
  // where scene 8 leaves him, arms forward and flat past his head, legs trailing (scenes78's numbers, 2026-11-27); with `flat`
  // false the landing squash is dropped (seen from above he is a plain circle)
  faceDownEnd: {
    seconds: () => 0, parts: ['armsFront', 'flatten'],
    apply: (p, u, o) => ({ ...p, armsFront: {}, ...(o.flat === false ? { flatten: null } : {}) }),
  },
  // lying face down seen from the front, the face on the ground (scene 9b): the arms bent out with the hands flat either side,
  // the legs folded up behind the body so only the head and body show
  pressed: {
    seconds: () => 0, parts: ['arms', 'legs', 'armsFront'],
    apply: p => ({ ...p, armsFront: {}, arms: { l: armTo(p.arms.l, PRESSED.arms.l, 1), r: armTo(p.arms.r, PRESSED.arms.r, 1) },
      legs: { l: legTo(p.legs.l, PRESSED.legs.l, 1), r: legTo(p.legs.r, PRESSED.legs.r, 1) } }),
  },
  // lying along the ground (after fall), he tries to get up: the arms brace and push, the head end rises to `to` degrees of
  // turn (from where it is; 90 is lying) about his middle, shaking with the effort, and holds there (`tremble` px)
  pushUp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.2), parts: ['spin', 'x', 'y', 'arms', 'legs'],
    problems: o => (isNum(o.to) ? [] : ['pushUp needs to (degrees of turn he rises to)']),
    apply(p, u, o, elapsed) {
      const e = smooth(clamp(u)), from = o.from ?? p.spin ?? 90, shake = (o.tremble ?? 3) * (u < 1 ? Math.sin(elapsed * 40) * Math.sin(Math.PI * clamp(u)) : 0)
      const q = respin(p, lerp(from, o.to, e) + shake * 0.4)
      const brace = { l: { elbow: P(150, 500), hand: P(110, 580) }, r: { elbow: P(470, 500), hand: P(520, 590) } }
      const k = easeOut(clamp(u / 0.4))
      return { ...q, arms: { l: armTo(p.arms.l, brace.l, k), r: armTo(p.arms.r, brace.r, k) } }
    },
  },
  // an attempt to roll: he tips `amp` degrees (positive: to the right) about his middle and back, the far arm pushing
  rock: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.9), parts: ['spin', 'x', 'y', 'arms'],
    problems: o => (o.amp === undefined || (isNum(o.amp) && Math.abs(o.amp) <= 45) ? [] : ['rock amp is degrees, -45 to 45']),
    apply(p, u, o) {
      const amp = o.amp ?? 10, k = Math.sin(Math.PI * clamp(u)) ** 1.3
      const push = { l: { elbow: P(168, 560), hand: P(120, 620) }, r: { elbow: P(446, 560), hand: P(492, 616) } }
      const q = spinAbout(p, p, amp * k)
      return { ...q, arms: { l: armTo(p.arms.l, push.l, k * 0.5), r: armTo(p.arms.r, push.r, k) } }
    },
  },
  // front on to a thin vertical line, as if rolled onto his edge (to "edge"), or back (to "front"): the figure squeezes
  // (pose.squeeze, draw.js placeOf) to a third of its width, then the thin lens (the edgeOn sheet) takes over
  roll: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.8), parts: ['squeeze', 'shoulders', 'view', 'arms', 'legs', 'props'],
    problems: o => (o.to === 'edge' || o.to === 'front' ? [] : ['roll needs to: "edge" or "front"']),
    apply(p, u, o) {
      const s = o.to === 'edge' ? u : 1 - u
      if (s >= 0.7) return { ...withBody(p, 'edgeOn'), turn: 0, facing: 1, squeeze: 1, shoulders: EDGE_SHOULDERS, arms: { l: armTo(p.arms.l, EDGE_HANG.l, 1), r: armTo(p.arms.r, EDGE_HANG.r, 1) } }
      // coming back, the front's body (view, arms, legs) replaces the edge's; going, the figure is already the front's
      const base = o.to === 'front' ? withBody(p, 'neutral') : p
      return { ...base, shoulders: null, squeeze: r2(lerp(1, 0.3, smooth(s / 0.7))) }
    },
  },
  // through the slot: the thin figure goes down `depth` design px, turning over about his middle first by `turn` degrees
  // (180, the default: head first; 0: feet first, arms up), the tie trailing
  slip: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.2), parts: ['spin', 'x', 'y', 'arms', 'legs', 'tieTilt'],
    problems: o => (isNum(o.depth) && o.depth > 0 ? [] : ['slip needs depth (design px the middle drops)']),
    apply(p, u, o, elapsed) {
      const turn = lerp(p.spin ?? 0, o.turn ?? 180, smooth(clamp(u / 0.35))), drop = o.depth * u * u
      const arms = { l: armTo(p.arms.l, DIVE_ARMS.l, easeOut(clamp(u / 0.3))), r: armTo(p.arms.r, DIVE_ARMS.r, easeOut(clamp(u / 0.3))) }
      const sway = 10 * flip(elapsed)
      const legs = { l: legTo(p.legs.l, { knee: P(294, 700 + sway * 0.3), foot: P(290 + sway, 784) }, smooth(clamp(u / 0.4))), r: legTo(p.legs.r, { knee: P(316, 700 - sway * 0.3), foot: P(320 - sway, 784) }, smooth(clamp(u / 0.4))) }
      // already turned (lying): turn about where the middle is now; else about the middle at spin 0
      const q = p.spin ? (r => ({ ...r, y: r.y + drop }))(respin(p, turn)) : spinAbout(p, { x: p.x, y: p.y + drop }, turn)
      return { ...q, arms, legs, tieTilt: r2(lerp(p.tieTilt ?? 0, 24 * flip(elapsed), clamp(u / 0.3))) }
    },
  },
  // falling down a shaft or hole: a tumble (`turns` degrees about his middle over the move), arms flung up and waving,
  // legs pedalling, the tie flying; he drops `depth` design px (accelerating) if depth is given
  plunge: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['spin', 'x', 'y', 'arms', 'legs', 'tieTilt', 'armsFront'],
    problems: o => [...needsSeconds(o), ...(o.depth === undefined || isNum(o.depth) ? [] : ['plunge depth is design px'])],
    apply(p, u, o, elapsed) {
      const k = flip(elapsed), turn = (o.turns ?? 0) * smooth(u), drop = (o.depth ?? 0) * u * u
      const w = 14 * k
      const arms = { l: armTo(p.arms.l, { elbow: P(FALL.arms.l.elbow.x, FALL.arms.l.elbow.y + w), hand: P(FALL.arms.l.hand.x, FALL.arms.l.hand.y - w) }, easeOut(clamp(u / 0.15))),
        r: armTo(p.arms.r, { elbow: P(FALL.arms.r.elbow.x, FALL.arms.r.elbow.y - w), hand: P(FALL.arms.r.hand.x, FALL.arms.r.hand.y + w) }, easeOut(clamp(u / 0.15))) }
      const legs = { l: legTo(p.legs.l, { knee: P(FALL.legs.l.knee.x, FALL.legs.l.knee.y - 6 * k), foot: P(FALL.legs.l.foot.x, FALL.legs.l.foot.y - 14 * k) }, easeOut(clamp(u / 0.15))),
        r: legTo(p.legs.r, { knee: P(FALL.legs.r.knee.x, FALL.legs.r.knee.y + 6 * k), foot: P(FALL.legs.r.foot.x, FALL.legs.r.foot.y + 14 * k) }, easeOut(clamp(u / 0.15))) }
      const q = spinAbout(p, { x: p.x, y: p.y + drop }, turn)
      return { ...q, armsFront: {}, arms, legs, tieTilt: r2(80 * k * clamp(u / 0.1)) }
    },
  },
  // flailing in the water for `seconds`: arms and legs wheel every other step, the tie flaps, he rolls about his middle
  // (`roll` degrees each way), bobbing, drifting `drift` design px
  flail: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 2), parts: ['arms', 'legs', 'tieTilt', 'spin', 'x', 'y', 'lift', 'armsFront'],
    problems: o => [...needsSeconds(o), ...(o.roll === undefined || isNum(o.roll) ? [] : ['flail roll is degrees'])],
    apply(p, u, o, elapsed) {
      if (u >= 1) return { ...p, x: p.x + (o.drift ?? 0) }
      const n = Math.floor(elapsed * STEP / 2 + 1e-6), a = FLAIL[n % 2], b = FLAIL[(n + 1) % 2], k = flip(elapsed)
      const arms = { l: armTo(p.arms.l, a.arms.l, 1), r: armTo(p.arms.r, a.arms.r, 1) }
      const legs = { l: legTo(p.legs.l, b.legs.l, 1), r: legTo(p.legs.r, b.legs.r, 1) }
      const roll = (o.roll ?? 22) * Math.sin(2 * Math.PI * elapsed / 1.1)
      const bob = 10 * Math.sin(2 * Math.PI * elapsed / 0.5)
      const q = spinAbout(p, { x: p.x + (o.drift ?? 0) * smooth(u), y: p.y }, roll)
      return { ...q, armsFront: {}, arms, legs, y: q.y + bob * p.size / 216 * 0.3, tieTilt: r2(70 * k) }
    },
  },
  // everything goes slack: arms and legs ease to a limp hang, the tie settles
  goLimp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.4), parts: ['arms', 'legs', 'tieTilt', 'spin', 'armsFront'],
    apply(p, u) {
      const e = smooth(clamp(u))
      const q = spinAbout(p, { x: p.x, y: p.y }, lerp(p.spin ?? 0, 0, e))
      return { ...q, armsFront: {}, arms: { l: armTo(p.arms.l, LIMP.arms.l, e), r: armTo(p.arms.r, LIMP.arms.r, e) },
        legs: { l: legTo(p.legs.l, LIMP.legs.l, e), r: legTo(p.legs.r, LIMP.legs.r, e) }, tieTilt: r2(lerp(p.tieTilt ?? 0, 0, e)) }
    },
  },
  // carried by the current: over `seconds` he moves `dx`, `dy` design px (eased, then held)
  drift: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['x', 'y'],
    problems: o => [...needsSeconds(o), ...(isNum(o.dx ?? 0) && isNum(o.dy ?? 0) ? [] : ['drift dx, dy are design px'])],
    apply(p, u, o) { const e = o.ease === 'linear' ? clamp(u) : smooth(clamp(u)); return { ...p, x: r2(p.x + (o.dx ?? 0) * e), y: r2(p.y + (o.dy ?? 0) * e) } },
  },
  // onto his back: leaning back `lean` degrees about his middle, hands behind the head, legs crossing (toes opposite
  // ways); after it he bobs gently (bob design px, period seconds) and sways a little
  lieBack: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.2), parts: ['arms', 'legs', 'spin', 'x', 'y', 'armsFront', 'tieTilt'],
    apply(p, u, o, elapsed) {
      const e = smooth(clamp(u)), lean = o.lean ?? -12
      const sway = u >= 1 ? 1.6 * Math.sin(2 * Math.PI * (elapsed - (isNum(o.seconds) ? o.seconds : 1.2)) / 3.2) : 0
      const arms = { l: armTo(p.arms.l, FLOAT.arms.l, e), r: armTo(p.arms.r, FLOAT.arms.r, e) }
      const legs = { l: legTo(p.legs.l, FLOAT.legs.l, e), r: legTo(p.legs.r, FLOAT.legs.r, e) }
      if (e > 0.5) { legs.l.toe = FLOAT.legs.l.toe; legs.r.toe = FLOAT.legs.r.toe }
      const bob = u >= 1 ? (o.bob ?? 6) * Math.sin(2 * Math.PI * (elapsed - (isNum(o.seconds) ? o.seconds : 1.2)) / (o.period ?? 2.4)) : 0
      // he is not a held pose being slid along: once settled the feet paddle lazily (alternate flicks), the elbows shift and the
      // tie swings with the wave, all on the same slow beat (a lazy stroke every `period` seconds)
      let tie = lerp(p.tieTilt ?? 0, 0, e)
      if (u >= 1 && o.paddle !== 0) {
        const el = elapsed - (isNum(o.seconds) ? o.seconds : 1.2), ph = 2 * Math.PI * el / (o.period ?? 2.4), k = o.paddle ?? 1
        const mv = (pt, dx, dy) => P(pt.x + dx * k, pt.y + dy * k)
        legs.l = { ...legs.l, foot: mv(legs.l.foot, 5 * Math.sin(ph), 9 * Math.max(0, Math.sin(ph))), knee: mv(legs.l.knee, 2 * Math.sin(ph), 4 * Math.max(0, Math.sin(ph))) }
        legs.r = { ...legs.r, foot: mv(legs.r.foot, -5 * Math.sin(ph), 9 * Math.max(0, -Math.sin(ph))), knee: mv(legs.r.knee, -2 * Math.sin(ph), 4 * Math.max(0, -Math.sin(ph))) }
        arms.l = { ...arms.l, elbow: mv(arms.l.elbow, 3 * Math.sin(ph + 1), 4 * Math.cos(ph + 1)) }
        arms.r = { ...arms.r, elbow: mv(arms.r.elbow, -3 * Math.sin(ph + 2), 4 * Math.cos(ph + 2)) }
        tie += 9 * k * Math.sin(ph - 0.8)
        // real strokes (o.stroke, drawing units): each arm circles forward and out of the water, over the head and back in, the
        // arms half a turn apart, the legs flutter-kicking on the same beat
        if (o.stroke) {
          const R = o.stroke, circ = (a, side) => { const c = ph + (side ? Math.PI : 0); return [R * 0.55 * Math.sin(c), -R * Math.cos(c) * (Math.cos(c) > 0 ? 1.0 : 0.35)] }
          for (const side of [0, 1]) {
            const key = side ? 'r' : 'l', [dx, dy] = circ(0, side)
            arms[key] = { ...arms[key], elbow: P(arms[key].elbow.x + dx * 0.7, arms[key].elbow.y + dy * 0.7), hand: P(arms[key].hand.x + dx * 1.3, arms[key].hand.y + dy * 1.3) }
          }
          for (const [key, sg] of [['l', 1], ['r', -1]]) {
            const kick = Math.sin(ph * 2 + (sg > 0 ? 0 : Math.PI))
            legs[key] = { ...legs[key], foot: P(legs[key].foot.x, legs[key].foot.y + R * 0.5 * kick), knee: P(legs[key].knee.x, legs[key].knee.y + R * 0.2 * kick) }
          }
          tie += 6 * Math.sin(ph * 2)
        }
      }
      const q = spinAbout(p, { x: p.x, y: p.y + bob * p.size / 216 }, lerp(p.spin ?? 0, lean, e) + sway)
      return { ...q, armsFront: {}, arms, legs, tieTilt: r2(tie) }
    },
  },
})
