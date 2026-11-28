// Dot's moves for scene 9 (the road gully, 2026-11-27), spread into MOVES by moves.js. Same shape as moves.js:
// { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }. He lies face down on the grate as
// scene 8 leaves him (domeDown), gets up (getUp), brushes and shakes the dust off (dustOff), steps on (stroll), the
// grate gives under the step (giveWay) and he drops into the pit with it (dropIn). proneAbove is the same lying pose
// seen from above. Every hand and foot that bears weight stays on its own design point (worked out on the screen, then
// brought back into the drawing's units through the figure's turn), and the limbs keep their length (bendOf).
import { CANON } from './parts.mjs'
import { withFace } from './expressions.js'
import { STREET_MOVES } from './street-moves.js'

const STEP = 12
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, u) => a + (b - a) * u
const P = (x, y) => ({ x, y })
const lp = (p, q, u) => P(lerp(p.x, q.x, u), lerp(p.y, q.y, u))
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = u => u * u * (3 - 2 * u)
const easeOut = u => 1 - (1 - u) ** 3
const r2 = v => Math.round(v * 100) / 100
const rp = q => P(r2(q.x), r2(q.y))
// two positions, swapped every other step
const flip = elapsed => (Math.floor(elapsed * STEP / 2 + 1e-6) % 2 ? 1 : -1)
const NONE = { fill: '', ink: '', line: '' }

const FEET = P(305, CANON.feet), MID = P(305, 512), LEAN_AT = P(305, 612)
/** a limb's length along its curve, drawing units (the canonical arm and leg) */
export const ARM = 154, LEG = 172
/** the body's half height: its middle is this far above the ground when it rests on it, round */
export const ROUND = 115
// the tie's knot seen side on (the neck moves to the front, draw.js) and the tie's length below it
const KNOT_SIDE = P(376, 598), TIE = 86
const rotV = (v, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return P(v.x * c - v.y * s, v.x * s + v.y * c) }
const rotAbout = (q, c, deg) => { const v = rotV(P(q.x - c.x, q.y - c.y), deg); return P(c.x + v.x, c.y + v.y) }

/** Where the page draws drawing point `q` of a figure at design (x, y), `size` tall, turned `spin` about its feet. */
export function toScreen(at, q) {
  const s = at.size / 216, t = rotAbout(q, FEET, at.spin ?? 0)
  return P(at.x + (t.x - FEET.x) * s, at.y + (t.y - FEET.y) * s)
}
/** The drawing point that the page draws at design point `pt` (toScreen undone). */
export function toLocal(at, pt) {
  const s = at.size / 216
  return rotAbout(P((pt.x - at.x) / s + FEET.x, (pt.y - at.y) / s + FEET.y), FEET, -(at.spin ?? 0))
}
/** The figure's place (x, y) that puts the middle of its body on design point `c`, turned `spin`. */
export function placeMid(c, size, spin) {
  const s = size / 216, t = rotAbout(MID, FEET, spin)
  return { x: c.x - (t.x - FEET.x) * s, y: c.y - (t.y - FEET.y) * s, size, spin: r2(spin) }
}

/**
 * The bend (the curve's control point) of a limb `len` long from `a` to `b`, bowed toward `dir` (a knee or an elbow
 * points that way). The limb is a quadratic curve, about (2 x chord + control polygon) / 3 long, so the polygon that
 * keeps it `len` long is 3 len - 2 chord; out of reach the limb is straight.
 */
export function bendOf(a, b, len, dir) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6
  const poly = Math.max(d, 3 * len - 2 * d)
  const h = Math.min(Math.sqrt(Math.max(0, (poly / 2) ** 2 - (d / 2) ** 2)), len * 0.7)
  let nx = -dy / d, ny = dx / d
  if (nx * dir.x + ny * dir.y < 0) { nx = -nx; ny = -ny }
  return P((a.x + b.x) / 2 + nx * h, (a.y + b.y) / 2 + ny * h)
}

/** A smooth curve through keys [[t, v], ...] (cubic, flat where the values turn or hold, so it never overshoots a hold). */
export function track(keys) {
  const n = keys.length
  const m = j => {
    if (j <= 0 || j >= n - 1) return 0
    const a = keys[j][1] - keys[j - 1][1], b = keys[j + 1][1] - keys[j][1]
    return a * b <= 0 ? 0 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0])
  }
  return t => {
    if (t <= keys[0][0]) return keys[0][1]
    if (t >= keys[n - 1][0]) return keys[n - 1][1]
    let i = 0
    while (t > keys[i + 1][0]) i++
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1], h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u
    return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m(i) + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m(i + 1)
  }
}
// a hand or a foot going from `a` to `b` between t0 and t1, lifted `up` on the way (a design point; before and after it rests)
const hop = (a, b, t, t0, t1, up) => {
  if (t <= t0) return a
  if (t >= t1) return b
  const w = (t - t0) / (t1 - t0), e = smooth(w)
  return P(lerp(a.x, b.x, e), lerp(a.y, b.y, e) - up * Math.sin(Math.PI * w))
}
// a point on the body's rim going round its middle from `a` to `b` (drawing units), the short way
const round = (a, b, u) => {
  const pa = Math.atan2(a.y - MID.y, a.x - MID.x), ra = Math.hypot(a.x - MID.x, a.y - MID.y)
  let pb = Math.atan2(b.y - MID.y, b.x - MID.x)
  const rb = Math.hypot(b.x - MID.x, b.y - MID.y)
  while (pb - pa > Math.PI) pb -= 2 * Math.PI
  while (pb - pa < -Math.PI) pb += 2 * Math.PI
  const ang = lerp(pa, pb, u), r = lerp(ra, rb, u)
  return P(MID.x + r * Math.cos(ang), MID.y + r * Math.sin(ang))
}
const standing = () => ({ l: { knee: { ...CANON.legs.l.bend }, foot: { ...CANON.legs.l.to } }, r: { knee: { ...CANON.legs.r.bend }, foot: { ...CANON.legs.r.to } } })
// the arms hanging: side on (the stroll's middle key) and front on (the eye-roll sheet's)
const HANG_SIDE = { l: { elbow: P(186, 588), hand: P(194, 652) }, r: { elbow: P(424, 598), hand: P(420, 662) } }
const HANG = { l: { elbow: P(150, 590), hand: P(146, 670) }, r: { elbow: P(452, 590), hand: P(446, 668) } }
const arm = (base, elbow, hand) => ({ ...base, path: null, hook: false, elbow: rp(elbow), hand: rp(hand) })
// the tie's turn about its knot that hangs it `phi` degrees off straight down on the screen (positive: its end to the
// left), for a figure turned `spin`; never into the ground `room` drawing units under the knot (it lies along it instead)
const tieFor = (phi, spin, room) => {
  const least = room >= TIE ? 0 : Math.acos(clamp(room / TIE)) * 180 / Math.PI
  return r2((Math.abs(phi) < least ? least : phi) - spin)
}
// the pupils low in wide eyes, looking down and a little the way he faces
function lookDown(face, dir, share = 0.85) {
  const pupils = {}
  for (const side of ['l', 'r']) {
    const c = CANON.eyes[side], reach = face.radii[side] - c.pupil.r - 3
    pupils[side] = { dx: c.cx + dir * 0.35 * reach - c.pupil.x, dy: c.cy + share * reach - c.pupil.y }
  }
  return pupils
}

// ---- getUp: the keys, as shares of the move. Lengths are drawing units, measured on the screen from the point of the
// ground under his middle as he lies (x to the right, h up). The hip is the point between his hips; the body swings up
// over it from lying (turned 90) to upright.
const UP = {
  hipX: track([[0, -100.5], [0.38, -100], [0.56, -110], [0.72, -131], [0.86, -141], [1, -139]]),
  hipH: track([[0, 51], [0.10, 51], [0.18, 47], [0.30, 116], [0.37, 147], [0.44, 140], [0.56, 128], [0.72, 136], [0.86, 175], [0.93, 168], [1, 170.5]]),
  spin: track([[0, 90], [0.20, 90], [0.37, 84], [0.56, 79], [0.72, 34], [0.86, -6], [0.94, 1.5], [1, 0]]),
  // his underside, flat on the grate, fills out round as the push takes his weight off it
  cut: track([[0, 52], [0.10, 52], [0.18, 47], [0.30, 117]]),
  // the tie off straight down: lying out to the left as it comes out from under him, swinging as he rises
  tie: track([[0.26, 60], [0.36, 14], [0.44, -8], [0.52, 0], [0.68, -24], [0.86, 14], [0.94, -5], [1, 0]]),
  // where the hands and feet bear on the ground
  farHand: P(118, 1), nearHand: P(-141, -16), farToe: P(-198, 0), nearFoot: P(-140 + CANON.legs.r.to.x - 305, CANON.feet - CANON.legs.r.to.y), farFoot: P(-140 + CANON.legs.l.to.x - 305, CANON.feet - CANON.legs.l.to.y),
  // how much of the way to `stand` his hips have gone (they follow his feet under him, then go over them as he rises)
  over: track([[0.34, 0], [0.56, 0.3], [0.86, 1]]),
  // when: the far hand pulls in, the push, the near leg comes under, the far foot sets flat, the hands leave
  pull: [0.02, 0.12], face: 0.28, tuck: [0.38, 0.53], set: [0.47, 0.59], off: 0.57,
}

export const GULLY_MOVES = Object.freeze({
  // lying face down on the grate as a dome, as scene 8's fall leaves him (the trip, then the fall with the same land,
  // dome and flat, at their ends), at once: the shot opens on him lying there
  domeDown: {
    seconds: () => 0, parts: ['spin', 'arms', 'legs', 'lean', 'lift', 'view', 'x', 'y', 'tieTilt', 'flatten', 'dome', 'shoulders', 'turn', 'facing', 'grips'],
    problems: o => STREET_MOVES.fall.problems({ ...o, settle: undefined }),
    apply: (p, u, o) => STREET_MOVES.fall.apply(STREET_MOVES.trip.apply(p, 1, {}, 9), 1, { land: o.land, dome: o.dome, flat: o.flat, seconds: 0.45, settle: 0.35 }, 9),
  },

  // the same lying pose seen from above (scene 9a): his back, a plain round body with its middle on design point `mid`,
  // head to the right; the legs trailing left, bent; the near arm out from under his lower left rim to the glove on
  // the grate; the far arm out past his head on the kerb's side. Nothing of the face or the tie shows
  proneAbove: {
    seconds: () => 0, parts: ['spin', 'x', 'y', 'arms', 'legs', 'shoulders', 'view', 'grips', 'turn', 'lean', 'lift'],
    problems: o => (isNum(o.mid?.x) && isNum(o.mid?.y) ? [] : ['proneAbove needs mid { x, y } (the design point his body\'s middle lies on)']),
    apply(p, u, o) {
      // from the middle, (right, down) on the screen in drawing units: the figure is turned 90, so that is (305 + down, 512 - right)
      const q = (right, down) => P(305 + down, 512 - right)
      const at = placeMid(o.mid, p.size, 90)
      return {
        ...p, ...at, turn: 0, lean: 0, lift: 0, view: 'down', props: { ...NONE }, armsFront: {}, flatten: null, dome: 0,
        shoulders: { l: q(86, -60), r: q(-64, 80) },
        arms: { l: arm(p.arms.l, q(162, -70), q(236, -36)), r: arm(p.arms.r, q(-118, 104), q(-176, 82)) },
        legs: { l: { hip: q(-98, -20), knee: q(-170, -46), foot: q(-236, -24), toe: P(-16, 20) }, r: { hip: q(-100, 18), knee: q(-176, 34), foot: q(-246, 12), toe: P(16, 20) } },
        grips: { l: 'flat', r: 'flat' }, tieTilt: 0,
      }
    },
  },

  // from lying face down as a dome (domeDown, or the fall) to standing, side on: the far hand pulls in and both palms
  // press flat on the ground; he presses down, then pushes: his flat underside fills out round and lifts off on his
  // arms, the tie dropping out from under him; the near leg comes forward under his body and plants, the far foot sets
  // flat; he pushes off his hands and his body swings up over his hips, a touch past upright and back; the arms come
  // down to his sides. Hands and feet stay on their own points of the ground while they bear weight. `expression` is
  // the face he comes up with (default annoyed; it shows once his face is off the ground, eyes shut at first); `stand`
  // is the design point he ends up standing on (default: over his hips, on the ground he lay on)
  getUp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 2), parts: ['spin', 'x', 'y', 'arms', 'legs', 'shoulders', 'view', 'grips', 'turn', 'lean', 'lift', 'dome', 'flatten', 'tieTilt', 'handAngle', 'lids', 'radii', 'pupils', 'brows', 'mouth', 'marks'],
    problems: o => [
      ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds >= 1) ? [] : ['getUp seconds must be 1 or more (the push, the legs coming under, the rise)']),
      ...(o.expression === undefined || typeof o.expression === 'string' ? [] : ['getUp expression is a face name']),
      ...(o.stand === undefined || (isNum(o.stand?.x) && isNum(o.stand?.y)) ? [] : ['getUp stand is { x, y } (the design point he ends up standing on)']),
    ],
    apply(p, u, o, elapsed) {
      const s = p.size / 216, dir = 1
      // the ground under his middle as he lies: the dome's flat side (or, lying round, his lowest point)
      const lying = { x: p.x, y: p.y, size: p.size, spin: p.spin ?? 90 }
      const cut0 = p.dome > 0 && p.dome < 117 ? p.dome : ROUND
      const O = toScreen(lying, P(MID.x + cut0, MID.y))
      const G = (x, h) => P(O.x + x * s, O.y - h * s)          // a point of the picture: x along the ground, h above it
      const face = withFace(p, o.expression ?? 'annoyed')
      // `stand`: where he ends up standing, if not straight over his hips on the ground he lay on (farther from us, say:
      // higher on the picture). His feet plant there as they come under him and his hips move over them as he rises
      const D = o.stand ? P((o.stand.x - (O.x + (UP.hipX(1) - 1) * s)) / s, (O.y - o.stand.y) / s) : P(0, 0)
      const end = { ...face, ...placeMid(G(UP.hipX(1) - 1 + D.x, UP.hipH(1) + 100.5 + D.y), p.size, 0), spin: 0, turn: 1, facing: dir, lean: 0, lift: 0, view: 'front', props: { ...NONE }, flatten: null, dome: 0,
        shoulders: null, handAngle: null, armsFront: {}, grips: {}, tieTilt: 0, legs: standing(),
        arms: { l: arm(p.arms.l, HANG_SIDE.l.elbow, HANG_SIDE.l.hand), r: arm(p.arms.r, HANG_SIDE.r.elbow, HANG_SIDE.r.hand) } }
      if (u >= 1) return end
      const t = clamp(u)
      // the body: on the ground while his underside is still flat (its middle `cut` above it), then on the hip's path
      const spin0 = UP.spin(t), cut = UP.cut(t), round0 = cut >= 116.5
      // propped on his arms he shakes with the effort (a step up, a step down), most in the middle of the hold
      const hold = clamp((t - 0.30) / 0.30), effort = round0 && hold > 0 && hold < 1 ? Math.sin(Math.PI * hold) * (Math.round((elapsed ?? 0) * STEP) % 2 ? 1 : -1) : 0
      const over = UP.over(t)
      const hip = P(UP.hipX(t) + D.x * over, round0 ? UP.hipH(t) + D.y * over + 3.2 * effort : cut - 1)
      const spin = spin0 + 1.3 * effort
      const off = rotV(P(-1, -100.5), spin)                    // from the hip to the body's middle, on the screen (y down)
      const mid = G(hip.x + off.x, hip.y - off.y)
      const at = placeMid(mid, p.size, spin)
      const here = q => toLocal(at, q)
      const k = t < 0.10 ? 0.97 : t < 0.18 ? lerp(0.97, 0.94, smooth((t - 0.10) / 0.08)) : t < 0.27 ? lerp(0.94, 1, smooth((t - 0.18) / 0.09)) : 1
      const flatMid = rotAbout(MID, FEET, spin)
      const flatten = !round0 && k < 1 ? { x: flatMid.x, y: flatMid.y + cut, k: r2(Math.min(k, 0.99)) } : null

      // where the limbs lie as the move starts, on the screen (the squash of the lying pose is under two units: left out)
      const from = { handL: toScreen(lying, p.arms.l.hand), handR: toScreen(lying, p.arms.r.hand), footL: toScreen(lying, p.legs.l.foot), footR: toScreen(lying, p.legs.r.foot) }
      const sh0 = { l: p.shoulders?.l ?? CANON.side.arms.l, r: p.shoulders?.r ?? CANON.side.arms.r }
      const hip0 = { l: p.legs.l.hip ?? CANON.side.hips.l, r: p.legs.r.hip ?? CANON.side.hips.r }
      // shoulders and hips go round the rim to where the side view has them as he comes upright
      const rise = smooth(clamp((t - UP.off) / (0.9 - UP.off)))
      const shoulders = { l: rp(round(sh0.l, CANON.side.arms.l, rise)), r: rp(round(sh0.r, CANON.side.arms.r, rise)) }
      const hips = { l: lp(hip0.l, CANON.side.hips.l, smooth(clamp((t - 0.3) / 0.5))), r: lp(hip0.r, CANON.side.hips.r, smooth(clamp((t - 0.3) / 0.5))) }
      const shAt = { l: toScreen(at, shoulders.l), r: toScreen(at, shoulders.r) }, hipAt = { l: toScreen(at, hips.l), r: toScreen(at, hips.r) }

      // the hands: the far one lifts and comes in beside his head, the near one presses where it lies; both stay put
      // through the push and leave the ground as he rocks back onto his feet
      const farHand = hop(from.handL, G(UP.farHand.x, UP.farHand.y), t, UP.pull[0], UP.pull[1], 14 * s)
      const nearHand = hop(from.handR, G(UP.nearHand.x, UP.nearHand.y), t, 0.04, 0.11, 7 * s)
      const planted = {
        l: { hand: farHand, elbow: bendOf(shAt.l, farHand, ARM * s, P(1, -0.25)) },
        r: { hand: nearHand, elbow: bendOf(shAt.r, nearHand, ARM * s, P(-1, -0.25)) },
      }
      // off the ground each hand goes from where it pushed to where it hangs (on the screen: up and over, never through
      // the ground), a touch past the hang and back as he settles
      const free = side => {
        const w = smooth(clamp((t - UP.off) / (0.9 - UP.off))), sw = t > 0.8 ? 10 * Math.sin(Math.PI * clamp((t - 0.8) / 0.2)) : 0
        const hang = { elbow: P(HANG_SIDE[side].elbow.x - sw * 0.5, HANG_SIDE[side].elbow.y), hand: P(HANG_SIDE[side].hand.x - sw, HANG_SIDE[side].hand.y) }
        const to = toScreen(at, hang.hand), a = planted[side].hand
        let hand = P(lerp(a.x, to.x, w), lerp(a.y, to.y, w) - (side === 'l' ? 26 : 16) * s * Math.sin(Math.PI * w))
        // an arm is only so long: as he rises away from it the hand is drawn off the ground after his shoulder
        const far = Math.hypot(hand.x - shAt[side].x, hand.y - shAt[side].y), most = ARM * s * 0.98
        if (far > most) hand = P(shAt[side].x + (hand.x - shAt[side].x) * most / far, shAt[side].y + (hand.y - shAt[side].y) * most / far)
        const reach = { hand: here(hand), elbow: here(bendOf(shAt[side], hand, ARM * s, P(side === 'l' ? 1 : -1, -0.25))) }
        // the last of the way the arm is the hanging arm itself (its own bend)
        const own = smooth(clamp((w - 0.45) / 0.55))
        return { elbow: lp(reach.elbow, hang.elbow, own), hand: lp(reach.hand, hang.hand, own) }
      }
      const arms = {}, handAngle = {}, grips = {}
      for (const side of ['l', 'r']) {
        if (t < UP.off) {
          const a = { elbow: here(planted[side].elbow), hand: here(planted[side].hand) }
          // the first steps ease out of the lying pose's own arm, so nothing jumps as he stirs
          const e = smooth(clamp(t / 0.07))
          arms[side] = arm(p.arms[side], lp(p.arms[side].elbow, a.elbow, e), lp(p.arms[side].hand, a.hand, e))
          // a palm flat on the ground: the glove along it, pointing the way it lay
          const lay = Math.atan2(p.arms[side].hand.y - p.arms[side].elbow.y, p.arms[side].hand.x - p.arms[side].elbow.x) * 180 / Math.PI
          handAngle[side] = r2((side === 'l' ? 0 : 172) - spin + (lay - ((side === 'l' ? 0 : 172) - 90)) * (1 - e))
          grips[side] = 'flat'
        } else {
          const a = free(side)
          arms[side] = arm(p.arms[side], a.elbow, a.hand)
          // the glove comes round from flat on the ground to along the arm as it lifts (not at once: it would dip
          // its fingers through the ground)
          const e = smooth(clamp((t - UP.off) / 0.14))
          if (e < 1) {
            const flat = (side === 'l' ? 0 : 172) - spin, along = Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI
            let turn = along - flat
            while (turn > 180) turn -= 360
            while (turn < -180) turn += 360
            handAngle[side] = r2(flat + turn * e)
          }
          grips[side] = t < 0.8 ? 'flat' : 'rest'
        }
      }

      // the feet: the far one comes down onto its toes as he presses, and sets flat once the near one has come forward
      // under his body and planted
      const farToe = G(UP.farToe.x, UP.farToe.y), farFlat = G(UP.farFoot.x + D.x, UP.farFoot.y + D.y), nearFlat = G(UP.nearFoot.x + D.x, UP.nearFoot.y + D.y)
      const footL = t < UP.set[0] ? hop(from.footL, farToe, t, 0.08, 0.20, 0) : hop(farToe, farFlat, t, UP.set[0], UP.set[1], 9 * s)
      const footR = hop(from.footR, nearFlat, t, UP.tuck[0], UP.tuck[1], 30 * s)
      // knees: up while the legs trail, forward once the feet are under him
      const kneeDir = w => P(lerp(-0.15, 1, w), lerp(-1, -0.45, w))
      const wl = smooth(clamp((t - 0.44) / 0.2)), wr = smooth(clamp((t - UP.tuck[0]) / 0.12))
      const kneeL = bendOf(hipAt.l, footL, LEG * s, kneeDir(wl)), kneeR = bendOf(hipAt.r, footR, LEG * s, kneeDir(wr))
      // toes: back along the ground while he lies and presses, forward once a foot has stepped under him
      const toeOf = (w, lift) => { const a = lerp(Math.atan2(4, -30), Math.atan2(3 + lift, 32), w); return rotV(P(Math.cos(a) * 32, Math.sin(a) * 32), -spin) }
      const e0 = smooth(clamp(t / 0.07))
      const leg = (side, hipQ, knee, foot, toeW, lift) => {
        const g = { hip: rp(hipQ), knee: here(knee), foot: here(foot) }
        const toe0 = p.legs[side].toe ?? P(6, 24), toe = toeOf(toeW, lift)
        return { hip: g.hip, knee: rp(lp(p.legs[side].knee, g.knee, e0)), foot: rp(lp(p.legs[side].foot, g.foot, e0)), toe: rp(lp(toe0, toe, Math.max(toeW, smooth(clamp(t / 0.2)) * 0.999))) }
      }
      const legs = {
        l: leg('l', hips.l, kneeL, footL, smooth(clamp((t - UP.set[0]) / (UP.set[1] - UP.set[0]))), 0),
        r: leg('r', hips.r, kneeR, footR, smooth(clamp((t - UP.tuck[0]) / (UP.tuck[1] - UP.tuck[0]))), 14 * Math.sin(Math.PI * clamp((t - UP.tuck[0]) / (UP.tuck[1] - UP.tuck[0])))),
      }

      // his face shows once it is off the ground: eyes squeezed shut as he pushes, opening as he comes up
      const shown = t >= UP.face
      const look = !shown ? p : t < 0.42 ? withFace(p, 'shakingOff') : t < 0.66 ? withFace(p, 'exhausted') : face
      const knot = toScreen(at, KNOT_SIDE)
      const tieTilt = shown ? tieFor(UP.tie(t), spin, (O.y - knot.y) / s) : 0
      return { ...look, ...at, turn: 1, facing: dir, lean: 0, lift: 0, view: shown ? 'front' : 'down', props: { ...NONE }, flatten, dome: round0 ? 0 : r2(cut),
        shoulders, arms, legs, handAngle: t < UP.off + 0.14 ? handAngle : null, armsFront: {}, grips, tieTilt }
    },
  },

  // standing (side on after getUp, or front on), he turns front on and gets the dust off: looks down at himself, brushes
  // his front with his gloves, one side then the other (`brushes` strokes, default 4, the body giving a little under
  // each), then a quick shake of his whole body, eyes shut, arms and tie flapping, and stands easy
  dustOff: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.9), parts: ['turn', 'arms', 'armsFront', 'grips', 'lean', 'lift', 'tieTilt', 'pupils', 'lids', 'brows', 'mouth', 'legs'],
    problems: o => [
      ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds >= 1.2) ? [] : ['dustOff seconds must be 1.2 or more (the brushing, then the shake)']),
      ...(o.brushes === undefined || (Number.isInteger(o.brushes) && o.brushes >= 2 && o.brushes <= 8) ? [] : ['dustOff brushes is a whole number of glove strokes, 2 to 8']),
    ],
    apply(p, u, o, elapsed) {
      const n = isNum(o.seconds) ? o.seconds : 1.9, e = Math.min(elapsed, n)
      const hang = { l: arm(p.arms.l, HANG.l.elbow, HANG.l.hand), r: arm(p.arms.r, HANG.r.elbow, HANG.r.hand) }
      const base = { ...p, turn: 0, legs: standing(), shoulders: null, handAngle: null }
      if (u >= 1) return { ...base, arms: hang, armsFront: {}, grips: {}, lean: 0, lift: 0, tieTilt: 0 }
      // the times: turning front and bringing the hands up, the brushing, a dip before the shake, the shake, standing easy
      const T = DUST_TIMES(o)
      const turn = (p.turn ?? 0) * (1 - smooth(clamp(e / T.turn)))
      const out = { ...base, turn }
      if (e < T.dip) {
        // brushing: each stroke a glove sweeps down and out across his front, then lifts back while the other sweeps
        const i = Math.max(0, Math.floor((e - T.turn) / T.stroke)), w = clamp((e - T.turn - i * T.stroke) / T.stroke)
        const sweep = side => {
          const mine = (i % 2 === 0) === (side === 'r'), d = side === 'l' ? -1 : 1
          // along his lower flank, on the rim: from beside the mouth's height down to his underside
          // along his lower flank: the wrist just outside the rim, the fingers on it, from under the eye's height down
          // to his underside
          const top = P(305 + d * 132, 552), low = P(305 + d * 98, 632), back = P(305 + d * 142, 578)
          const hand = e < T.turn ? top : mine ? lp(top, low, easeOut(w)) : i === 0 ? top : lp(low, back, smooth(w))
          return { elbow: P(305 + d * (196 + (mine ? 4 * w : 0)), 600 + (mine ? 30 * w : 0)), hand }
        }
        const k = e < T.turn ? easeOut(clamp(e / T.turn)) : 1
        const side = i % 2 === 0 ? 1 : -1, give = e < T.turn ? 0 : Math.sin(Math.PI * w)
        const eyes = withFace(out, 'annoyed')
        return { ...eyes, pupils: lookDown(eyes, 0, 0.7), mouth: 'closed',
          arms: { l: arm(p.arms.l, lp(p.arms.l.elbow, sweep('l').elbow, k), lp(p.arms.l.hand, sweep('l').hand, k)), r: arm(p.arms.r, lp(p.arms.r.elbow, sweep('r').elbow, k), lp(p.arms.r.hand, sweep('r').hand, k)) },
          armsFront: { l: true, r: true }, grips: { l: 'flat', r: 'flat' }, lean: r2(-side * 2.5 * give), lift: r2(2 * give), tieTilt: r2(side * 5 * give) }
      }
      const shut = withFace(out, 'shakingOff')
      // the arms out a little from his sides for the shake, flopping against the way his body goes
      const loose = (side, sw) => { const d = side === 'l' ? -1 : 1; return { elbow: P(305 + d * 168 - sw * 8, 560), hand: P(305 + d * 196 - sw * 20, 622 - Math.abs(sw) * 6) } }
      if (e < T.shake) {
        // the dip: knees give, the hands come off his front and out
        const w = smooth(clamp((e - T.dip) / (T.shake - T.dip)))
        const from = side => { const d = side === 'l' ? -1 : 1; return { elbow: P(305 + d * 196, 600), hand: P(305 + d * 142, 578) } }
        return { ...shut, arms: { l: arm(p.arms.l, lp(from('l').elbow, loose('l', 0).elbow, w), lp(from('l').hand, loose('l', 0).hand, w)), r: arm(p.arms.r, lp(from('r').elbow, loose('r', 0).elbow, w), lp(from('r').hand, loose('r', 0).hand, w)) },
          armsFront: w < 0.5 ? { l: true, r: true } : {}, grips: { l: 'rest', r: 'rest' }, lift: r2(7 * w), lean: 0, tieTilt: 0 }
      }
      if (e < T.rest) {
        // the shake: one way then the other on every step, less each time
        const j = Math.floor((e - T.shake) * STEP + 1e-6), steps = Math.max(1, Math.round((T.rest - T.shake) * STEP))
        const amp = 1 - j / (steps + 1), sgn = j % 2 ? -1 : 1, sw = sgn * amp
        return { ...shut, arms: { l: arm(p.arms.l, loose('l', sw).elbow, loose('l', sw).hand), r: arm(p.arms.r, loose('r', sw).elbow, loose('r', sw).hand) },
          armsFront: {}, grips: { l: 'rest', r: 'rest' }, lean: r2(10 * sw), lift: r2(7 - 9 * amp), tieTilt: r2(-34 * sw) }
      }
      // standing easy: the arms come down, the tie settles
      const w = smooth(clamp((e - T.rest) / (n - T.rest)))
      return { ...out, arms: { l: arm(p.arms.l, lp(loose('l', 0).elbow, HANG.l.elbow, w), lp(loose('l', 0).hand, HANG.l.hand, w)), r: arm(p.arms.r, lp(loose('r', 0).elbow, HANG.r.elbow, w), lp(loose('r', 0).hand, HANG.r.hand, w)) },
        armsFront: {}, grips: {}, lean: 0, lift: r2(-2 * Math.sin(Math.PI * w)), tieTilt: r2(8 * (1 - w) * Math.cos(3 * Math.PI * w)) }
    },
  },

  // the step lands on the grate and the grate gives (after a stroll's step, side on): its far end drops under his front
  // foot, turning about `hinge` (design x of the end that still holds) by plateTilt degrees; both feet go down with
  // it, each by its own distance from the hinge; his knees take it, he pitches forward, both arms fly out; then he
  // holds there, teetering on the tilted grate, eyes wide, looking down ("Oh.", from `oh` seconds in)
  giveWay: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.67), parts: ['y', 'legs', 'arms', 'lean', 'tieTilt', 'grips', 'lids', 'radii', 'pupils', 'brows', 'mouth', 'marks'],
    problems: o => [
      ...(isNum(o.hinge) ? [] : ['giveWay needs hinge (design x of the end of the grate that still holds)']),
      ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds >= 0.25) ? [] : ['giveWay seconds must be 0.25 or more (the drop, then the hold)']),
    ],
    apply(p, u, o, elapsed) {
      const n = isNum(o.seconds) ? o.seconds : 0.67, e = Math.min(elapsed, n), s = p.size / 216, dir = p.facing ?? 1
      if (e <= 0) return p
      const sin = Math.sin(plateTilt(e) * Math.PI / 180)
      // each foot goes down with the grate under it (design px), the body with them and a little more as the knees give
      const footX = side => p.x + (p.legs[side].foot.x - 305) * s
      const sink = { l: Math.max(0, footX('l') - o.hinge) * sin, r: Math.max(0, footX('r') - o.hinge) * sin }
      const j = Math.round(e * STEP), give = (j <= 1 ? 26 : j === 2 ? 15 : 19) + (j > 2 ? 2 * flip(e) : 0)
      const down = (sink.l + sink.r) / 2 + give * s
      const hip = side => (dir < 0 ? P(610 - CANON.side.hips[side].x, CANON.side.hips[side].y) : CANON.side.hips[side])
      const legs = {}
      for (const side of ['l', 'r']) {
        const foot = P(p.legs[side].foot.x, p.legs[side].foot.y + (sink[side] - down) / s)
        legs[side] = { ...p.legs[side], knee: rp(bendOf(hip(side), foot, LEG, P(dir, -0.2))), foot: rp(foot) }
      }
      // the pitch forward on the drop, caught, held with a wobble; the arms out and up for balance, shaking
      const lean = dir * ((j <= 1 ? 17 : j === 2 ? 9 : 12.5) + (j > 2 ? 1.5 * flip(e) : 0))
      const w = j > 2 ? flip(e) : 0
      let out = { l: { elbow: P(160, 508 + 5 * w), hand: P(92, 452 + 12 * w) }, r: { elbow: P(462, 512 - 5 * w), hand: P(536, 462 - 12 * w) } }
      if (j <= 1) out = { l: { elbow: P(170, 486), hand: P(112, 410) }, r: { elbow: P(456, 492), hand: P(522, 420) } }
      if (dir < 0) out = JSON.parse(JSON.stringify(out), (key, v) => (key === 'x' ? 610 - v : v))
      const k = easeOut(clamp(e / (1 / STEP)))
      const face = withFace(p, 'shocked')
      return { ...face, pupils: j >= 3 ? lookDown(face, dir) : face.pupils, mouth: e >= (isNum(o.oh) ? o.oh : 0.34) ? 'oh' : 'closed',
        y: p.y + down, legs, lean: r2(lerp(p.lean ?? 0, lean, k)), tieTilt: r2(dir * (j <= 1 ? -38 : j === 2 ? -6 : -14 - 4 * w)),
        arms: { l: arm(p.arms.l, lp(p.arms.l.elbow, out.l.elbow, k), lp(p.arms.l.hand, out.l.hand, k)), r: arm(p.arms.r, lp(p.arms.r.elbow, out.r.elbow, k), lp(p.arms.r.hand, out.r.hand, k)) },
        grips: { ...p.grips, l: 'flat', r: 'flat' } }
    },
  },

  // the grate lets go and he drops with it: free fall (`g` design px a second squared, default 3600), pitching on
  // forward (`turn` degrees a second, default 340) the way the grate tipped him, so he goes in head and arms first,
  // legs kicking behind, the tie streaming up after him. Nothing holds him: his middle follows the fall's own curve
  dropIn: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['x', 'y', 'spin', 'lean', 'lift', 'arms', 'legs', 'tieTilt', 'grips', 'lids', 'radii', 'pupils', 'brows', 'mouth', 'marks'],
    problems: o => [
      ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds > 0) ? [] : ['dropIn seconds must be above 0']),
      ...(['g', 'turn', 'drift'].every(k => o[k] === undefined || isNum(o[k])) && (o.g === undefined || o.g > 0) ? [] : ['dropIn g (design px a second squared, above 0), turn (degrees a second) and drift (design px a second) are numbers']),
    ],
    apply(p, u, o, elapsed) {
      const n = isNum(o.seconds) ? o.seconds : 1, t = Math.min(elapsed, n), s = p.size / 216, dir = p.facing ?? 1
      if (t <= 0) return p
      const g = isNum(o.g) ? o.g : 3600, turn = isNum(o.turn) ? o.turn : 340, drift = isNum(o.drift) ? o.drift : 50
      // where his middle is as the grate lets go (the lean is of his top about the hips), and the fall from there
      const lean0 = p.lean ?? 0, m0 = rotAbout(MID, LEAN_AT, lean0)
      const c0 = P(p.x + (m0.x - 305) * s, p.y + (m0.y + (p.lift ?? 0) - CANON.feet) * s)
      // the pitch picks up over the first tenth of a second (the grate swinging down under his front foot), then holds
      const ramp = 0.1, spun = t < ramp ? turn * t * t / (2 * ramp) : turn * (t - ramp / 2)
      const spin = lean0 + dir * spun
      const at = placeMid(P(c0.x + dir * drift * t, c0.y + g * t * t / 2), p.size, spin)
      const k = easeOut(clamp(t / 0.17)), w = flip(t)
      const mirror = v => (dir < 0 ? JSON.parse(JSON.stringify(v), (key, x) => (key === 'x' ? 610 - x : x)) : v)
      // arms thrown up past his head, hands open, waving; legs left behind him in a V, kicking, drawn in as the last of
      // him goes under (so the tie is the last thing seen)
      const up = mirror({ l: { elbow: P(222 - 6 * w, 436), hand: P(190 - 16 * w, 352 + 8 * w) }, r: { elbow: P(424 + 6 * w, 426), hand: P(470 + 16 * w, 346 - 8 * w) } })
      const fold = smooth(clamp((t - 0.42) / 0.16))
      const kick = mirror({
        l: { knee: P(lerp(256, 230, fold), lerp(698 + 6 * w, 684, fold)), foot: P(lerp(214 - 12 * w, 196, fold), lerp(768 + 12 * w, 650, fold)) },
        r: { knee: P(lerp(352, 380, fold), lerp(694 - 6 * w, 680, fold)), foot: P(lerp(398 + 12 * w, 414, fold), lerp(762 - 12 * w, 646, fold)) },
      })
      const legs = {}
      for (const side of ['l', 'r']) legs[side] = { knee: rp(lp(p.legs[side].knee, kick[side].knee, k)), foot: rp(lp(p.legs[side].foot, kick[side].foot, k)) }
      // eyes wide, mouth wide open
      const face = { ...withFace(p, 'panic'), marks: '' }
      // the tie trails behind its knot: against the way the knot goes, which is the fall plus the turn about his middle
      // (out in front of him at first, as the turn throws it; straight up the screen once he drops fast), flapping
      const knot = dir < 0 ? P(610 - KNOT_SIDE.x, KNOT_SIDE.y) : KNOT_SIDE
      const r = rotV(P((knot.x - MID.x) * s, (knot.y - MID.y) * s), spin), om = dir * (t < ramp ? turn * t / ramp : turn) * Math.PI / 180
      const v = P(dir * drift - om * r.y, g * t + om * r.x)
      // it cannot go through him: kept within 75 degrees of straight out from his middle, on the side it trails to
      const back = Math.atan2(-v.y, -v.x), outward = Math.atan2(r.y, r.x)
      let off = back - outward
      while (off > Math.PI) off -= 2 * Math.PI
      while (off < -Math.PI) off += 2 * Math.PI
      const way = outward + clamp(off, -75 * Math.PI / 180, 75 * Math.PI / 180)
      const phi = Math.atan2(-Math.cos(way), Math.sin(way)) * 180 / Math.PI   // off straight down, positive to the left
      // it lags a step behind (its own weight), then follows
      const tie = lerp(p.tieTilt ?? 0, phi + 10 * w - spin, smooth(clamp(t / 0.22)))
      return { ...face, ...at, lean: 0, lift: 0, legs, tieTilt: r2(tie), grips: { ...p.grips, l: 'flat', r: 'flat' },
        arms: { l: arm(p.arms.l, lp(p.arms.l.elbow, up.l.elbow, k), lp(p.arms.l.hand, up.l.hand, k)), r: arm(p.arms.r, lp(p.arms.r.elbow, up.r.elbow, k), lp(p.arms.r.hand, up.r.hand, k)) } }
    },
  },
})

/** dustOff's times (seconds into the move): the turn, each brush stroke, the dip, the shake and the rest. */
export function DUST_TIMES(o = {}) {
  const n = isNum(o.seconds) ? o.seconds : 1.9, brushes = o.brushes ?? 4
  const turn = 0.25, rest = n - 0.3, shake = rest - 5 / STEP, dip = shake - 2 / STEP
  return { turn, stroke: (dip - turn) / brushes, brushes, dip, shake, rest, end: n }
}

/**
 * How far the grate has tipped `elapsed` seconds after the step lands on it (degrees about the end that holds; the far
 * end down): it drops on the next step, jolts back as its last bolts catch, and hangs there creaking. The shot's grate
 * layer and giveWay both read this, so his feet stay on it.
 */
export function plateTilt(elapsed) {
  const j = Math.round(elapsed * STEP)
  if (j <= 0) return 0
  return j === 1 ? 5.4 : j === 2 ? 3.4 : 4.2 + (j % 2 ? 0.3 : -0.2)
}
