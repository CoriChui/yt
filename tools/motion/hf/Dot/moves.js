// Dot's moves. Each is { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }: how long it
// runs, which parts it owns, what is wrong with its options, and the pose at u (0 to 1 over the move; held at 1 after it
// ends). poseAt applies the moves in start order, so a later move wins on the parts it sets. Shapes come only from the
// approved sheets (channels/story/dot/sheets/, 2026-11-25). Snaps over tweens for faces and mouths (abrupt reactions);
// short ease-outs for arms.
import { EXPRESSIONS, ITEMS, browsAt, holdItem, withBody, withFace } from './expressions.js'
import { CANON } from './parts.mjs'
import { SIZE } from './hands.js'
import { TV_MOVES } from './tv-moves.js'
import { STREET_MOVES } from './street-moves.js'
import { SEWER_MOVES } from './sewer-moves.js'
import { OUTDOOR_MOVES } from './outdoor-moves.js'
import { HOME_MOVES } from './home-moves.js'
import { GULLY_MOVES } from './gully-moves.js'

/** the step the talk rhythm and the walk cycle count in (the scene's default pose rate) */
const STEP = 12
const lerp = (a, b, u) => a + (b - a) * u
const lp = (p, q, u) => ({ x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u) })
const easeOut = u => 1 - (1 - u) ** 3
/** up by `a`, held until `b`, back down by the end: 0 at the start and at u = 1 */
const env = (u, a, b) => (u < a ? easeOut(u / a) : u < b ? 1 : u < 1 ? 1 - easeOut((u - b) / (1 - b)) : 0)
const isNum = v => typeof v === 'number' && Number.isFinite(v)
// a move that takes an arm draws it as a limb from then on (path null), starting from where the arm was
const armTo = (arm, target, u) => ({ ...arm, path: null, elbow: lp(arm.elbow, target.elbow, u), hand: lp(arm.hand, target.hand, u) })

/** A design point in the canonical drawing's units, for a Dot at pose.x, pose.y, pose.size. */
function toDrawing(pose, x, y) {
  const s = pose.size / 216
  return { x: (x - pose.x) / s + 305, y: (y - pose.y) / s + CANON.feet }
}
const needsXY = o => (isNum(o.x) && isNum(o.y) ? [] : [`${o.do} needs x and y (a design point)`])
const needsSeconds = o => (isNum(o.seconds) && o.seconds > 0 ? [] : [`${o.do} needs seconds (above 0)`])

// the mug on the table (scene 4): where the hand holds a mug standing at offset (dx, dy) of the canonical mug, and an
// elbow for a right or left hand reaching down onto the table, out from the shoulder
const MUG_FOOT = { x: 464, y: 454 }
// held by the handle (owner note 2026-11-26: the hand touches the mug): the handle's middle, and the mug's turn centre
const HANDLE = { x: 494, y: 432 }, MUG_TURN = { x: 464, y: 433 }
const handAtMug = m => ({ x: HANDLE.x + m.dx, y: HANDLE.y + m.dy })
/** The held mug's offset (dx, dy, as draw.js reads it) that puts its handle in the hand, turned `rot` degrees. */
function byHandle(rot) {
  const a = rot * Math.PI / 180, hx = HANDLE.x - MUG_TURN.x, hy = HANDLE.y - MUG_TURN.y
  return { dx: CANON.mug.hand.x - MUG_TURN.x - (hx * Math.cos(a) - hy * Math.sin(a)), dy: CANON.mug.hand.y - MUG_TURN.y - (hx * Math.sin(a) + hy * Math.cos(a)) }
}
const elbowR = h => ({ x: Math.max(410, h.x) + 34, y: (530 + h.y) / 2 + 10 })
const elbowL = h => ({ x: Math.min(200, h.x) - 34, y: (535 + h.y) / 2 + 10 })
const onTable = m => m.visible && !m.held
// the sip's half-shut lids, and the pupils looking down at the cup under them (owner note 2026-11-26: a sip after a
// look up showed blank half-moons), just inside the eye's bottom
const SIP_LIDS = { l: 495, r: 488 }
function sipEyes(p) {
  const pupils = {}
  for (const side of ['l', 'r']) {
    const e = CANON.eyes[side], room = p.radii[side] - e.pupil.r - 1
    pupils[side] = { dx: e.cx - e.pupil.x - 2, dy: e.cy + room * 0.85 - e.pupil.y }
  }
  return { lids: { ...SIP_LIDS }, pupils }
}

// talk: closed, small and wide in a fixed rhythm, no shape longer than 2 steps running
const TALK = ['small', 'wide', 'small', 'closed', 'wide', 'wide', 'small', 'closed', 'small', 'wide', 'closed', 'closed']
const LIPS = { c: 'closed', s: 'small', w: 'wide', o: 'oh' }

// walk, side view C (owner pick 2026-11-25; drafts in ~/Movies/yt/scratch/dot-side/): step, passing, the other step,
// passing on the other leg, facing right (facing left mirrors x about 305). Left is the far leg and the far arm (it
// swings, hand hooked), right the near leg and the mug arm. The keys are 2 steps apart and every step between them is
// an in-between, so the legs and arms move on every step (owner note 2026-11-25: no hard cuts between poses).
// Empty handed (holding nothing), the near arm swings too, against the far one.
const walkKeys = free => {
  const P = (x, y) => ({ x, y })
  const arms = s => ({ l: { elbow: P(186 - 20 * s, 585), hand: P(196 - 34 * s, 650) },
    r: free ? { elbow: P(424 + 18 * s, 596), hand: P(420 + 30 * s, 660) } : { elbow: P(440, 580), hand: P(462, 548) } })
  const leg = (knee, foot) => ({ knee, foot })
  const STEP_A = leg(P(262, 700), P(222, 778)), STEP_B = leg(P(352, 696), P(382, 780))
  const PLANT = leg(P(300, 700), P(304, 780)), LIFT = leg(P(346, 672), P(322, 728))
  return [
    { legs: { l: STEP_A, r: STEP_B }, lift: 2, arms: arms(-1) },
    { legs: { l: PLANT, r: LIFT }, lift: -10, arms: arms(0) },
    { legs: { l: STEP_B, r: STEP_A }, lift: 2, arms: arms(1) },
    { legs: { l: LIFT, r: PLANT }, lift: -10, arms: arms(0) },
  ]
}
const WALK = walkKeys(false), WALK_FREE = walkKeys(true)
const mirror = w => JSON.parse(JSON.stringify(w), (k, v) => (k === 'x' ? 610 - v : v))
const smooth = u => u * u * (3 - 2 * u)
const lerpPose = (a, b, u) => ({
  legs: { l: { knee: lp(a.legs.l.knee, b.legs.l.knee, u), foot: lp(a.legs.l.foot, b.legs.l.foot, u) }, r: { knee: lp(a.legs.r.knee, b.legs.r.knee, u), foot: lp(a.legs.r.foot, b.legs.r.foot, u) } },
  arms: { l: { elbow: lp(a.arms.l.elbow, b.arms.l.elbow, u), hand: lp(a.arms.l.hand, b.arms.l.hand, u) }, r: { elbow: lp(a.arms.r.elbow, b.arms.r.elbow, u), hand: lp(a.arms.r.hand, b.arms.r.hand, u) } },
  lift: lerp(a.lift, b.lift, u),
})
/** the walk cycle at `elapsed` seconds: keys 2 steps apart, eased in-betweens */
function walkAt(elapsed, facing = 1, holding = 'mug') {
  const keys = holding === 'nothing' ? WALK_FREE : WALK
  const f = (Math.round(elapsed * STEP) / 2) % keys.length
  const i = Math.floor(f)
  const w = lerpPose(keys[i], keys[(i + 1) % keys.length], smooth(f - i))
  return facing < 0 ? mirror(w) : w
}
/** the walk ends by settling into the standing pose over its last quarter second */
const SETTLE = 0.25
/** Dot stays drawn from the front; while walking it looks the way it goes and leans that way by LEAN degrees */
const LEAN = 3
const TURN = 0.2

const copy = v => JSON.parse(JSON.stringify(v))
// two positions, swapped every other step (the rub, the brush stroke)
const flip = elapsed => Math.floor(elapsed * STEP / 2 + 1e-6) % 2 ? 1 : -1
// the hands at the sink, low in front of the body (scene 2)
const WASH = { l: { elbow: { x: 232, y: 612 }, hand: { x: 284, y: 652 } }, r: { elbow: { x: 378, y: 612 }, hand: { x: 326, y: 652 } } }
// the comb's travel over the head: from the left of the crown to the right (design units of the canonical drawing)
const COMB_SWEEP = 35

// a tap: the fingers rise TAP_LIFT drawing units over TAP_UP seconds before the beat and come down on it
const TAP_UP = 0.15, TAP_LIFT = 14
/** a tap's drumming: the fingers in turn (3 the little finger to 0 the forefinger), how far behind each other, how long
 *  each is up, and the roll's length (the next roll's little finger lifts as the forefinger comes down) */
export const DRUM = Object.freeze({ order: [3, 2, 1, 0], stagger: 0.07, up: 0.16, period: 0.36 })
const TABLE_SIP_ELBOW = { x: 476, y: 560 }
// held by the handle, the hand is higher than the canonical sip's, so the rim still meets the mouth
const TABLE_SIP_HAND = { x: 334, y: 556 }
/** A sip from the mug on the table: reach (the mug waits), lift to the mouth, hold, lower, let go; the hand rests at it. */
function sipFromTable(p, u, sip) {
  const m = p.mug, at = handAtMug(m), rest = { elbow: elbowR(at), hand: at }
  const front = { ...p.armsFront, r: true }
  p = { ...p, grips: { ...p.grips, r: 'hold' } }
  const held = k => ({ ...m, held: true, ...byHandle(-24 * k), rot: -24 * k, front: true })
  if (u < 0.12) return { ...p, armsFront: front, arms: { ...p.arms, r: armTo(p.arms.r, rest, easeOut(u / 0.12)) } }
  if (u >= 0.88) return { ...p, armsFront: front, arms: { ...p.arms, r: armTo(p.arms.r, rest, 1) } }
  const k = u < 0.3 ? easeOut((u - 0.12) / 0.18) : u < 0.7 ? 1 : 1 - easeOut((u - 0.7) / 0.18)
  // from the table the elbow stays up, out at the side (the canonical sip's elbow is low, it would lie on the table)
  const arm = { ...p.arms.r, path: null, elbow: lp(rest.elbow, TABLE_SIP_ELBOW, k), hand: lp(at, TABLE_SIP_HAND, k) }
  // held, the mug is drawn from the hand: offset so that at k = 0 it stands exactly where it was left
  const out = { ...p, armsFront: front, arms: { ...p.arms, r: arm }, mug: held(k) }
  if (k > 0.9) Object.assign(out, sipEyes(p))
  return out
}

// a slap (scene 1, the alarm clock): the hand reaches up over the point by `up` seconds, snaps down flat on it at
// `reach` (a whole number of steps, so the hit is a drawn frame), stays `hold` seconds and pulls back over `back`
export const SLAP = Object.freeze({ up: 0.25, reach: 1 / 3, back: 0.3, hold: 0.4 })
// where the flat glove's underside meets what it slaps, in the hand's own frame (x along the hand, y to its side):
// the middle of the hand, at the bottom of the palm and the fingers (hands.js GRIPS.flat)
const FLAT_CONTACT = { x: 22, y: 10 }
const SLAP_LIFT = 40
const isPoint = v => isNum(v?.x) && isNum(v?.y)
/** The arm with the flat hand's underside on drawing point `pt`: the hand level, pointing away from the body. */
function slapArm(p, side, pt, lift = 0) {
  const dir = side === 'l' ? -1 : 1, k = SIZE[p.hands] ?? SIZE.glove
  // level (angle 0 right, 180 left): the contact sits k * (22, 10) forward and below the wrist
  const hand = { x: pt.x - dir * k * FLAT_CONTACT.x, y: pt.y - k * FLAT_CONTACT.y - lift }
  const sh = CANON.arms[side].from
  return { elbow: { x: hand.x - dir * Math.max(40, Math.abs(hand.x - sh.x) / 2), y: hand.y }, hand }
}
/** where a slap's hand starts and ends: `from` (a design point, under the blanket), else where the arm is */
function slapRest(p, side, o) {
  if (!isPoint(o.from)) return { elbow: { ...p.arms[side].elbow }, hand: { ...p.arms[side].hand } }
  const hand = toDrawing(p, o.from.x, o.from.y), sh = CANON.arms[side].from, dir = side === 'l' ? -1 : 1
  return { elbow: { x: (sh.x + hand.x) / 2 + dir * 15, y: (sh.y + hand.y) / 2 }, hand }
}

export const MOVES = Object.freeze({
  // the sofa moves (scenes 5-6): sit, stand, pickUp, click, putDown, play, sigh, react
  ...TV_MOVES,
  // the hallway and the street (scenes 7-8): tieTilt, fixTie, reach, hmm, stroll, trip, fall, walkAway, stepDown
  ...STREET_MOVES,
  // the manhole and the sewer (scenes 9-10): lieFlat, rock, roll, slip, plunge, flail, goLimp, drift, lieBack
  ...SEWER_MOVES,
  // the stream bank and the grass (scenes 11-12): glide, slide, standUp, shake, turnFront, pat, limbs
  ...OUTDOOR_MOVES,
  // the realization, back home and the ending (scenes 13-15): eyesWiden, eyesNarrow
  ...HOME_MOVES,
  // the road gully (scene 9): domeDown, proneAbove, getUp, dustOff, giveWay, dropIn
  ...GULLY_MOVES,
  blink: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.15), parts: ['lids'],
    apply: (p, u) => (u >= 1 ? p : { ...p, lids: { l: CANON.eyes.l.cy + p.radii.l, r: CANON.eyes.r.cy + p.radii.r } }),
  },
  lookAt: {
    seconds: () => 0, parts: ['pupils'], problems: needsXY,
    apply(p, u, o) {
      const pt = toDrawing(p, o.x, o.y)
      const pupils = {}
      for (const side of ['l', 'r']) {
        const e = CANON.eyes[side]
        const dx = pt.x - e.cx, dy = pt.y - e.cy, len = Math.hypot(dx, dy) || 1
        // the pupil travels from the eye's centre to just inside the rim
        const reach = Math.max(0, p.radii[side] - e.pupil.r - 3)
        let x = e.cx + dx / len * reach, y = e.cy + dy / len * reach
        // under a lid the pupil stops just below it, sliding along the eye's round (owner note 2026-11-26: blank eyes)
        const lid = p.lids[side]
        if (lid !== null && lid !== undefined && y - e.pupil.r * 0.6 < lid) {
          y = Math.min(lid + e.pupil.r * 0.6, e.cy + reach)
          const w = Math.sqrt(Math.max(0, reach * reach - (y - e.cy) ** 2))
          x = e.cx + Math.max(-w, Math.min(w, x - e.cx))
        }
        pupils[side] = { dx: x - e.pupil.x, dy: y - e.pupil.y }
      }
      return { ...p, pupils }
    },
  },
  setExpression: {
    seconds: () => 0, parts: ['lids', 'radii', 'pupils', 'brows', 'mouth', 'marks'],
    problems: o => (EXPRESSIONS[o.name] ? [] : [`unknown expression "${o.name}" (known: ${Object.keys(EXPRESSIONS).join(', ')})`]),
    apply: (p, u, o) => (o.faceOnly ? withFace(p, o.name) : withBody(withFace(p, o.name), o.name)),
  },
  // mouths (optional): a lip-sync string matched to the line's sound, one letter per step (c closed, s small, w wide,
  // o oh); without it the fixed rhythm (owner note 2026-11-28: the mouth matches the sound)
  talk: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['mouth'],
    problems: o => [...needsSeconds(o), ...(o.mouths === undefined || (typeof o.mouths === 'string' && /^[cswo]+$/.test(o.mouths)) ? [] : [`talk mouths is letters c, s, w, o only: "${o.mouths}"`])],
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const k = Math.round(elapsed * STEP)
      if (o.mouths) return { ...p, mouth: LIPS[o.mouths[Math.min(k, o.mouths.length - 1)]] }
      return { ...p, mouth: k >= Math.round(o.seconds * STEP) - 1 ? 'closed' : TALK[k % TALK.length] }
    },
  },
  point: {
    seconds: () => 0.3, parts: ['arms.l'], problems: needsXY,
    apply(p, u, o) {
      const from = CANON.arms.l.from, pt = toDrawing(p, o.x, o.y)
      const dx = pt.x - from.x, dy = pt.y - from.y, len = Math.hypot(dx, dy) || 1
      const d = { x: dx / len, y: dy / len }
      const target = { elbow: { x: from.x + d.x * 75 - d.y * 10, y: from.y + d.y * 75 + d.x * 10 }, hand: { x: from.x + d.x * 150, y: from.y + d.y * 150 } }
      return { ...p, arms: { ...p.arms, l: { ...armTo(p.arms.l, target, easeOut(u)), hook: false } } }
    },
  },
  shrug: {
    seconds: () => 0.7, parts: ['arms', 'lift'],
    apply(p, u) {
      const e = env(u, 0.3, 0.7)
      const up = { l: { elbow: { x: 165, y: 505 }, hand: { x: 148, y: 455 } }, r: { elbow: { x: 445, y: 500 }, hand: { x: 458, y: 450 } } }
      return { ...p, lift: p.lift + -8 * e, arms: { l: armTo(p.arms.l, up.l, e), r: armTo(p.arms.r, up.r, e) } }
    },
  },
  eyeRoll: {
    seconds: () => 0.8, parts: ['lids', 'radii', 'pupils', 'brows'],
    apply(p, u) {
      if (u >= 1) return p
      const e = EXPRESSIONS.eyeRoll
      return { ...p, lids: { ...e.lids }, radii: { ...e.radii }, pupils: copy(e.pupils), brows: { ...e.brows } }
    },
  },
  drinkCoffee: {
    seconds: () => 1.6, parts: ['arms.r', 'mug', 'lids', 'armsFront'],
    apply(p, u) {
      const sip = { elbow: { x: 438, y: 620 }, hand: { x: 334, y: 600 } }
      if (onTable(p.mug)) return sipFromTable(p, u, sip)
      const e = env(u, 0.3, 0.7)
      // the sip takes the mug back into the hand (it may have been put away by an expression) and draws it over the face
      const mug = e > 0 ? { ...p.mug, visible: true, held: true, dx: -29 * e, dy: -8 * e, rot: -24 * e, front: true } : p.mug
      const out = { ...p, arms: { ...p.arms, r: armTo(p.arms.r, sip, e) }, mug }
      if (e > 0.9) Object.assign(out, sipEyes(p))
      return out
    },
  },
  // the mug is carried to a design point (on a table) and left standing there, in front of the body; the hand rests
  // beside it
  setDown: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.6), parts: ['arms.r', 'mug', 'armsFront'],
    problems: o => (isNum(o.x) && isNum(o.y) ? [] : ['setDown needs x and y (the design point the mug stands on)']),
    apply(p, u, o) {
      const foot = toDrawing(p, o.x, o.y), m = { dx: foot.x - MUG_FOOT.x, dy: foot.y - MUG_FOOT.y }
      const hand = handAtMug(m), k = easeOut(Math.min(1, u / 0.8))
      const arm = armTo(p.arms.r, { elbow: elbowR(hand), hand }, k)
      // a fresh cup on the table steams (the script's "a steaming cup of coffee")
      const mug = u >= 0.8 ? { ...p.mug, visible: true, held: false, dx: m.dx, dy: m.dy, rot: 0, steam: o.steam !== false, front: true } : { ...p.mug, visible: true, held: true, ...byHandle(0), rot: 0, steam: o.steam !== false, front: true }
      return { ...p, arms: { ...p.arms, r: arm }, mug, armsFront: { ...p.armsFront, r: true }, grips: { ...p.grips, r: 'hold' } }
    },
  },
  // the left hand on a design point (the table), fingers tapping: lifted just before each beat (seconds from the start),
  // down on it; it stays there after
  tap: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['arms.l', 'armsFront', 'grips', 'fingerLift'],
    problems: o => (isNum(o.x) && isNum(o.y) && isNum(o.seconds) && o.seconds > 0 && (o.beats === undefined || (Array.isArray(o.beats) && o.beats.every(b => isNum(b) && b > 0 && b <= o.seconds)))
      ? [] : ['tap needs x, y, seconds and beats (seconds from the start, inside the tap)']),
    apply(p, u, o, elapsed) {
      const rest = toDrawing(p, o.x, o.y), k = easeOut(Math.min(1, elapsed / 0.25))
      // owner notes 2026-11-26: the fingers drum, not the hand, one after another with no pauses. Rolls of little, ring,
      // middle, forefinger, each finger up and down over DRUM.up, the next one DRUM.stagger behind, the next roll
      // starting as the forefinger comes down; the hand lies still
      const fingerLift = { ...p.fingerLift }
      delete fingerLift.l
      if (u < 1) {
        const phase = elapsed % DRUM.period, up = []
        DRUM.order.forEach((i, n) => {
          for (const at of [n * DRUM.stagger, n * DRUM.stagger - DRUM.period]) {
            const v = (phase - at) / DRUM.up
            if (v > 0 && v < 1) up.push({ i, k: Math.sin(Math.PI * v) })
          }
        })
        if (up.length) fingerLift.l = up
      }
      return { ...p, arms: { ...p.arms, l: armTo(p.arms.l, { elbow: elbowL(rest), hand: rest }, k) }, armsFront: { ...p.armsFront, l: true }, grips: { ...p.grips, l: 'flat' }, fingerLift }
    },
  },
  // a hand out (from under the blanket, with tucked: true: drawn in front of the body, so a layer over the Dot does
  // not hide it) slaps a design point: up over it, down flat on it at SLAP.reach, a beat there (hold), and back to
  // `from` (a design point) or where the arm was; side r (default) or l. After it the arm is as it was.
  slap: {
    seconds: o => SLAP.reach + (isNum(o.hold) ? o.hold : SLAP.hold) + SLAP.back, parts: ['arms.l', 'arms.r', 'armsFront', 'grips'],
    problems: o => [
      ...(isNum(o.x) && isNum(o.y) ? [] : ['slap needs x and y (the design point the hand comes down on)']),
      ...(o.side === undefined || o.side === 'l' || o.side === 'r' ? [] : ['slap side is "r" (default) or "l"']),
      ...(o.from === undefined || isPoint(o.from) ? [] : ['slap from needs x and y (the design point the hand comes from, under the blanket)']),
      ...(o.hold === undefined || (isNum(o.hold) && o.hold >= 0) ? [] : ['slap hold is the seconds the hand stays on the point (0 or more)']),
    ],
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const side = o.side === 'l' ? 'l' : 'r', pt = toDrawing(p, o.x, o.y), rest = slapRest(p, side, o)
      const hold = isNum(o.hold) ? o.hold : SLAP.hold, eps = 1e-6
      let to, grip = 'rest'
      if (elapsed < SLAP.up - eps) to = armTo(rest, slapArm(p, side, pt, SLAP_LIFT), easeOut(elapsed / SLAP.up))
      else if (elapsed < SLAP.reach - eps) to = slapArm(p, side, pt, SLAP_LIFT * (1 - ((elapsed - SLAP.up) / (SLAP.reach - SLAP.up)) ** 2))
      else if (elapsed < SLAP.reach + hold - eps) { to = slapArm(p, side, pt); grip = 'flat' }
      else to = armTo(slapArm(p, side, pt), rest, easeOut((elapsed - SLAP.reach - hold) / SLAP.back))
      const arm = { ...p.arms[side], path: null, hook: false, elbow: { ...to.elbow }, hand: { ...to.hand } }
      return { ...p, arms: { ...p.arms, [side]: arm }, armsFront: { ...p.armsFront, [side]: true }, grips: { ...p.grips, [side]: grip } }
    },
  },
  // the Dot goes to a design point (its feet), eased, over seconds (0: a jump there), lifted `arc` design px at the
  // middle of the way (a hop); the limbs stay as they are (sitting up in bed, the hop out of it)
  moveTo: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x', 'y'],
    problems: o => [
      ...(isNum(o.x) && isNum(o.y) && isNum(o.seconds) && o.seconds >= 0 ? [] : ['moveTo needs x, y and seconds (a design point, and seconds from 0: 0 jumps there)']),
      ...(o.arc === undefined || isNum(o.arc) ? [] : ['moveTo arc is design px the Dot lifts at the middle of the way (a number)']),
    ],
    apply(p, u, o) {
      if (u >= 1) return { ...p, x: o.x, y: o.y }
      const e = smooth(u)
      return { ...p, x: lerp(p.x, o.x, e), y: lerp(p.y, o.y, e) - (o.arc ?? 0) * 4 * u * (1 - u) }
    },
  },
  walkTo: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x', 'legs','arms', 'lift', 'pupils', 'lean', 'turn', 'facing', 'away'],
    problems: o => (isNum(o.x) && isNum(o.seconds) && o.seconds > 0 && (o.end === undefined || o.end === 'away') ? [] : ['walkTo needs x and seconds (a design x, and seconds above 0), and end left out or "away" (ends with his back to us)'])
      .concat(o.flip === undefined || o.flip === true ? [] : ['walkTo flip is true or left out (a walk to the left drawn as the walk to the right, mirrored)']),
    apply(p, u, o, elapsed) {
      // end: 'away' (owner note 2026-11-26): he stays turned toward the walk and then shows his back, never facing us
      const away = o.end === 'away'
      if (u >= 1) return away ? { ...p, x: o.x, away: true } : { ...p, x: o.x }
      // flip (scenes 5-6): a walk to the left is drawn as the walk to the right, mirrored whole about his feet, so the
      // far arm and leg stay on the far side (the plain left walk mirrors the keys only and crosses them over the body)
      const flipped = o.flip === true && o.x < p.x
      const dir = flipped ? 1 : Math.sign(o.x - p.x) || 1
      let w = walkAt(elapsed, dir, p.holding)
      const left = o.seconds - elapsed
      if (left < SETTLE) {
        const stand = { legs: copy({ l: p.legs.l, r: p.legs.r }), arms: copy({ l: p.arms.l, r: p.arms.r }), lift: 0 }
        w = lerpPose(w, stand, smooth(1 - left / SETTLE))
      }
      // the turn toward where it walks: eased in over TURN seconds, back to the front over the settle
      const turn = smooth(Math.min(1, elapsed / TURN, away ? 1 : left / SETTLE))
      const pupils = {}
      for (const side of ['l', 'r']) {
        // the pupil sits just under a half-shut lid (owner note 2026-11-26: the walk showed no pupils), as far to the
        // side as the eye's round leaves room for
        const e = CANON.eyes[side], room = p.radii[side] - e.pupil.r, lid = p.lids[side]
        const dy = lid === null ? 0 : Math.min(Math.max(0, lid + e.pupil.r * 0.8 - e.cy), room - 1)
        const reach = Math.max(0, Math.sqrt(Math.max(0, room * room - dy * dy)) - 0.5)
        const look = { dx: (e.cx - e.pupil.x) + dir * reach, dy: e.cy + dy - e.pupil.y }
        pupils[side] = { dx: lerp(p.pupils[side].dx, look.dx, turn), dy: lerp(p.pupils[side].dy, look.dy, turn) }
      }
      return {
        ...p, x: lerp(p.x, o.x, u), lift: p.lift + w.lift, legs: w.legs, pupils, lean: (p.lean ?? 0) + dir * LEAN * turn, turn, facing: dir, ...(flipped ? { mirror: true } : {}),
        arms: { l: { ...p.arms.l, ...w.arms.l, path: null }, r: { ...p.arms.r, ...w.arms.r, path: null } },
      }
    },
  },
  hold: {
    seconds: () => 0, parts: ['holding', 'arms.r', 'mug'],
    problems: o => (ITEMS.includes(o.item) ? [] : [`unknown item "${o.item}" (known: ${ITEMS.join(', ')})`]),
    apply: (p, u, o) => holdItem(p, o.item),
  },
  tie: {
    seconds: () => 0, parts: ['tie'],
    problems: o => (typeof o.on === 'boolean' ? [] : ['needs on: true (put the tie on) or false (take it off)']),
    apply: (p, u, o) => ({ ...p, tie: o.on }),
  },
  // squinting into the light (scene 2): both eyes half shut, the brows down, for `seconds`
  squint: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['lids', 'brows'], problems: needsSeconds,
    apply(p, u) {
      if (u >= 1) return p
      const lid = s => CANON.eyes[s].cy + p.radii[s] * 0.45
      return { ...p, lids: { l: lid('l'), r: lid('r') }, brows: browsAt(7, 7) }
    },
  },
  // the top tips to `to` degrees (a head turn when only the back is seen) and stays there
  lean: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.25), parts: ['lean'],
    problems: o => (isNum(o.to) && Math.abs(o.to) <= 20 ? [] : ['lean needs to (degrees, from -20 to 20)']),
    apply: (p, u, o) => ({ ...p, lean: lerp(p.lean ?? 0, o.to, smooth(u)) }),
  },
  // washing the hands: both hands low in front, rubbing, for `seconds`; then they are back where they were
  wash: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['arms'],
    problems: o => [...needsSeconds(o), ...((o.x === undefined) === (o.y === undefined) && (o.x === undefined || (isNum(o.x) && isNum(o.y))) ? [] : ['wash takes x and y together (the design point the hands rub at, the basin)']),
      ...(o.rear === undefined || (o.rear && isNum(o.rear.x) && isNum(o.rear.y)) ? [] : ['wash rear is { x, y }: where the hands show in the basin when his back is to us']),
      ...(o.rear?.lift === undefined || isNum(o.rear.lift) ? [] : ['wash rear lift is a design y: the height over the rim the hands pass on the way in and out'])],
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      // rear (the sink seen from behind): the reflection keeps his arms hanging, down out of the glass, so no gloves show in the mirror (owner note 2026-11-27)
      if (o.rear && p.reflected) return p
      const e = easeOut(Math.min(1, elapsed / 0.2)) * smooth(Math.min(1, (o.seconds - elapsed) / 0.3)), rub = 8 * flip(elapsed) // in over 0.2 s, back to rest over the last 0.3 s (owner note 2026-11-28: no snap)
      // rear: { x, y } (his back to us, not in a mirror): the body hides the front's spot, so the hands rub at this design
      // point instead, in the basin beside his body, the arms coming down from behind it (as seen, so the point is unflipped here)
      if (o.rear && p.away && !p.reflected) {
        const r = toDrawing(p, o.rear.x, o.rear.y), c = { x: 610 - r.x, y: r.y }, ex = c.x + (305 - c.x) * 0.3
        if (isNum(o.rear.lift)) {
          // lift: up in front of the basin to over the rim (UP s), down into the bowl (DIP s), rub; then out the same way,
          // so a front copy of the rim can be shown over the hands only while they are in the bowl (owner note 2026-11-28)
          const UP = 1 / 3, DIP = 1 / 6, left = o.seconds - elapsed, A = { x: c.x, y: toDrawing(p, o.rear.x, o.rear.lift).y }
          const k = Math.min(elapsed, left), reach = smooth(Math.min(1, k / UP)), dip = smooth(Math.min(1, Math.max(0, (k - UP) / DIP)))
          const inBowl = k >= UP + DIP ? 1 : 0
          const hand = (side, dx) => {
            const a = p.arms[side], to = { x: lerp(A.x, c.x, dip) + dx * inBowl, y: lerp(A.y, c.y, dip) }
            return { ...a, path: null, hook: false, elbow: lp(a.elbow, { x: ex, y: to.y - 10 }, reach), hand: lp(a.hand, to, reach) }
          }
          return { ...p, armsFront: { l: true, r: true }, arms: { l: hand('l', rub), r: hand('r', -rub) } }
        }
        const hand = (side, dx) => ({ ...armTo(p.arms[side], { elbow: { x: ex, y: c.y - 10 }, hand: { x: c.x, y: c.y } }, e), hook: false, hand: { x: lerp(p.arms[side].hand.x, c.x + dx, e), y: lerp(p.arms[side].hand.y, c.y, e) } })
        return { ...p, armsFront: { l: true, r: true }, arms: { l: hand('l', rub), r: hand('r', -rub) } }
      }
      // at a design point (the basin) the hands meet there; otherwise low in front of the body
      const c = isNum(o.x) ? toDrawing(p, o.x, o.y) : { x: 305, y: WASH.l.hand.y }
      const to = side => { const w = WASH[side], dx = c.x - 305, dy = c.y - w.hand.y; return { elbow: { x: w.elbow.x + dx, y: w.elbow.y + dy }, hand: { x: w.hand.x + dx, y: c.y } } }
      const hand = (side, dx) => { const w = to(side); return { ...armTo(p.arms[side], w, e), hook: false, hand: { x: lerp(p.arms[side].hand.x, w.hand.x + dx, e), y: lerp(p.arms[side].hand.y, w.hand.y, e) } } }
      return { ...p, armsFront: { l: true, r: true }, arms: { l: hand('l', rub), r: hand('r', -rub) } }
    },
  },
  // brushing (with the brushing pose): the brush hand and the brush stroke back and forth for `seconds`
  brush: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['arms.r', 'propsShift'], problems: needsSeconds,
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const dx = 10 * flip(elapsed), a = p.arms.r
      return { ...p, propsShift: { dx, dy: 0 }, arms: { ...p.arms, r: { ...a, path: null, elbow: { x: a.elbow.x + dx / 2, y: a.elbow.y }, hand: { x: a.hand.x + dx, y: a.hand.y } } } }
    },
  },
  // combing (with the combing pose): the comb goes left to right over the crown, then right to left, in `seconds`
  comb: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['arms.r', 'propsShift'], problems: needsSeconds,
    apply(p, u) {
      if (u >= 1) return p
      const dx = lerp(-COMB_SWEEP, COMB_SWEEP, smooth(u < 0.5 ? u * 2 : 2 - u * 2))
      const dy = (dx * dx) / 120
      const a = p.arms.r
      return { ...p, propsShift: { dx, dy }, arms: { ...p.arms, r: { ...a, path: null, elbow: { x: a.elbow.x + dx / 2, y: a.elbow.y + dy / 2 }, hand: { x: a.hand.x + dx, y: a.hand.y + dy } } } }
    },
  },
  // Dot turns its back to us (away) or its face (front) and stays so; a reflection shows the other side
  turn: {
    seconds: () => 0, parts: ['away'],
    problems: o => (o.to === 'away' || o.to === 'front' ? [] : ['turn needs to: "away" or "front"']),
    apply: (p, u, o) => ({ ...p, away: o.to === 'away' }),
  },
  // a small approving nod: the top dips and comes back
  nod: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['lift'],
    apply: (p, u) => ({ ...p, lift: p.lift + 10 * env(u, 0.35, 0.6) }),
  },
  melt: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['melt', 'lids', 'mug'], problems: needsSeconds,
    apply(p, u) {
      const out = { ...p, melt: u }
      // the sheet's melt faces: half melted and still annoyed (a frown), the puddle with eyes and brows only
      if (u >= 0.75) {
        out.lids = { ...CANON.melt.full.lids }
        out.mouth = 'none'
        if (p.holding !== 'nothing') out.mug = { visible: true, held: false, dx: CANON.melt.full.mug.dx, dy: CANON.melt.full.mug.dy, rot: 0, steam: true, front: false }
      } else if (u >= 0.25) {
        out.lids = { ...CANON.melt.half.lids }
        out.mouth = 'frown'
      }
      return out
    },
  },
})
