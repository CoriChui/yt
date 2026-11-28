// Dot's moves for scenes 7 and 8 (the hallway and the street, 2026-11-26), spread into MOVES by moves.js. Same shape as
// moves.js: { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }. Points are in the canonical
// drawing's units unless an option says design px. The tie turns about its knot (pose.tieTilt, drawn by draw.js) and the
// whole figure turns about its feet (pose.spin, the fall).
import { CANON } from './parts.mjs'
import { withFace } from './expressions.js'

const STEP = 12
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, u) => a + (b - a) * u
const P = (x, y) => ({ x, y })
const lp = (p, q, u) => P(lerp(p.x, q.x, u), lerp(p.y, q.y, u))
const easeOut = u => 1 - (1 - u) ** 3
const smooth = u => u * u * (3 - 2 * u)
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const copy = v => JSON.parse(JSON.stringify(v))
const armTo = (arm, target, u) => ({ ...arm, path: null, hook: false, elbow: lp(arm.elbow, target.elbow, u), hand: lp(arm.hand, target.hand, u) })
const toDrawing = (pose, x, y) => { const s = pose.size / 216; return P((x - pose.x) / s + 305, (y - pose.y) / s + CANON.feet) }
// two positions, swapped every other step
const flip = elapsed => (Math.floor(elapsed * STEP / 2 + 1e-6) % 2 ? 1 : -1)
const standing = () => ({ l: { knee: { ...CANON.legs.l.bend }, foot: { ...CANON.legs.l.to } }, r: { knee: { ...CANON.legs.r.bend }, foot: { ...CANON.legs.r.to } } })

/** the top of the tie's knot, which the tie turns about (draw.js) */
export const KNOT = Object.freeze({ x: 306, y: 598 })
// the fall turns the figure about its feet point (draw.js spin) and the top about LEAN_AT (draw.js lean); the body's
// middle and half width are what it keeps above the ground
const FEET = P(305, CANON.feet), LEAN_AT = P(305, 612), BODY_MID = P(305, 512), BODY_HALF = 115
const rotAbout = (q, c, deg) => { const a = deg * Math.PI / 180, dx = q.x - c.x, dy = q.y - c.y; return P(c.x + dx * Math.cos(a) - dy * Math.sin(a), c.y + dx * Math.sin(a) + dy * Math.cos(a)) }

// both hands at the knot (ref-7): fists either side of it, elbows out at the body's bottom
const KNOT_HANDS = { l: { elbow: P(150, 662), hand: P(272, 618) }, r: { elbow: P(460, 660), hand: P(340, 616) } }
// the arms hanging at the sides (the eye-roll sheet's)
const HANG = { l: { elbow: P(150, 590), hand: P(146, 670) }, r: { elbow: P(452, 590), hand: P(446, 668) } }

// the lazy walk (side view C's legs, facing right): contact, passing, the other contact, passing. In the passing keys the
// back leg lifts and comes through while the front one is planted, so the planted foot goes back 160 units every two keys
// (strollSpeed); the free arms swing wide and loose
const LEG = (knee, foot) => ({ knee, foot })
const STEP_A = LEG(P(262, 700), P(222, 780)), STEP_B = LEG(P(352, 696), P(382, 780))
const PLANT = LEG(P(300, 700), P(304, 780)), LIFT = LEG(P(346, 672), P(322, 728))
const swingArms = s => ({ l: { elbow: P(186 - 26 * s, 588), hand: P(194 - 46 * s, 652) }, r: { elbow: P(424 + 24 * s, 598), hand: P(420 + 44 * s, 662) } })
const STROLL = [
  { legs: { l: STEP_A, r: STEP_B }, lift: 2, arms: swingArms(-1) },
  { legs: { l: LIFT, r: PLANT }, lift: -8, arms: swingArms(0) },
  { legs: { l: STEP_B, r: STEP_A }, lift: 2, arms: swingArms(1) },
  { legs: { l: PLANT, r: LIFT }, lift: -8, arms: swingArms(0) },
]
const mirrorX = w => JSON.parse(JSON.stringify(w), (k, v) => (k === 'x' ? 610 - v : v))
const swapLR = w => ({ ...w, l: w.r, r: w.l })
const mixLegs = (a, b, u) => ({ l: { knee: lp(a.l.knee, b.l.knee, u), foot: lp(a.l.foot, b.l.foot, u) }, r: { knee: lp(a.r.knee, b.r.knee, u), foot: lp(a.r.foot, b.r.foot, u) } })
const mixArms = (a, b, u) => ({ l: { elbow: lp(a.l.elbow, b.l.elbow, u), hand: lp(a.l.hand, b.l.hand, u) }, r: { elbow: lp(a.r.elbow, b.r.elbow, u), hand: lp(a.r.hand, b.r.hand, u) } })
/** How fast the ground goes by under a stroll (design px a second) for a Dot `size` tall, keys `pace` steps apart. */
export const strollSpeed = (size, pace = 3) => (160 / (2 * pace / STEP)) * size / 216

// the pupils looking the way he walks, just under a half-shut lid (as walkTo does)
function walkPupils(p, dir, turn) {
  const pupils = {}
  for (const side of ['l', 'r']) {
    const e = CANON.eyes[side], room = p.radii[side] - e.pupil.r, lid = p.lids[side]
    const dy = lid === null || lid === undefined ? 0 : Math.min(Math.max(0, lid + e.pupil.r * 0.8 - e.cy), room - 1)
    const reach = Math.max(0, Math.sqrt(Math.max(0, room * room - dy * dy)) - 0.5)
    const look = { dx: (e.cx - e.pupil.x) + dir * reach, dy: e.cy + dy - e.pupil.y }
    pupils[side] = { dx: lerp(p.pupils[side].dx, look.dx, turn), dy: lerp(p.pupils[side].dy, look.dy, turn) }
  }
  return pupils
}

// the trip (pose sheet 08 #4): pitched forward, both arms thrown out in front to break the fall, hands open, the front
// foot caught on the stone, the back one kicked up
const TRIP = {
  arms: { l: { elbow: P(420, 598), hand: P(540, 592) }, r: { elbow: P(520, 566), hand: P(626, 548) } },
  legs: { l: { knee: P(226, 662), foot: P(158, 686) }, r: { knee: P(372, 700), foot: P(410, 782) } },
  lean: 22, lift: -12, tie: -75,
}
// lying face down along the ground, head forward (before the figure turns 90 degrees about its feet: drawing x 424 is
// the ground once turned; down the drawing is back along the ground, up is forward, left is away from us, right toward
// us): the arms flung out either side flat on the ground (pose sheet 08 #6)
// (owner, 2026-11-27: flat on the ground, nothing up in the air) every point near drawing x 420, the ground once turned:
// the near arm out ahead past his head, the far one back alongside him on the far side (its glove clear of the legs),
// the legs flat behind, the near one a little nearer us, toes back along the ground
const LYING = {
  arms: { l: { elbow: P(350, 631), hand: P(327, 680) }, r: { elbow: P(427, 409), hand: P(444, 339) } },
  legs: { l: { knee: P(413, 703), foot: P(435, 786), toe: P(0, 24) }, r: { knee: P(444, 693), foot: P(472, 772), toe: P(0, 24) } },
}

// lying face down as a dome (owner, 2026-11-27, pose sheet 08 #6), before the turn; worked back from the sheet through the
// turn and a 0.97 squash: legs from his back side (the hips moved to the bottom edge), bent, lying back low over the
// ground; the near arm (r, behind him) out from under his bottom-left rim, down to the glove on the ground in front; the
// far arm (l) from behind him out along the ground past his top side
const DOME_LYING = {
  shoulders: { l: P(311, 410), r: P(348, 595) },
  arms: { l: { elbow: P(344, 341), hand: P(352, 291) }, r: { elbow: P(368, 631), hand: P(375, 661) } },
  legs: { l: { hip: P(316, 616), knee: P(290, 661), foot: P(313, 705) }, r: { hip: P(342, 611), knee: P(333, 674), foot: P(354, 717) } },
}
// toes back along the ground once turned
const DOME_TOE = P(6, 24)

// lying on his back (before the figure turns 90 degrees about its feet: drawing left is away from us along the ground,
// right is toward us, down is back toward his feet): arms flung out either side, legs apart, toes up
const ON_BACK = {
  arms: { l: { elbow: P(150, 540), hand: P(64, 500) }, r: { elbow: P(460, 540), hand: P(546, 500) } },
  legs: { l: { knee: P(226, 700), foot: P(196, 788), toe: P(-26, -6) }, r: { knee: P(384, 696), foot: P(416, 786), toe: P(26, -6) } },
}

// the steps of `steps` and `walkAway`: about three a second (at least two), the lead foot first (l by default); foot k of the walk
// lands where it stands at the body's place (k + 1) / n of the way (the last ones at the end)
function stepping(p, u, o, away) {
  const to = { x: o.x ?? p.x, y: o.y ?? p.y, size: o.size ?? p.size }
  if (u >= 1) return { ...p, ...to, away, turn: 0, lean: 0, legs: standing(), arms: { ...p.arms, l: { ...p.arms.l, path: null, hook: false, ...HANG.l }, r: { ...p.arms.r, path: null, hook: false, ...HANG.r } } }
  const n = Math.max(2, Math.round(o.seconds * 3)), q = u * n, i = Math.min(n - 1, Math.floor(q)), w = q - i
  const placeAt = k => { const e = clamp(k / n); return { x: lerp(p.x, to.x, e), y: lerp(p.y, to.y, e), size: lerp(p.size, to.size, e) } }
  const body = placeAt(q), s = body.size / 216
  const onGround = (side, k) => { const b = placeAt(Math.min(n, k)), g = CANON.legs[side].to; return P(b.x + (g.x - 305) * b.size / 216, b.y + (g.y - CANON.feet) * b.size / 216) }
  // step i moves the lead foot (o.lead, default l) when i is even, the other when odd; a foot's last landing is the
  // place after its step
  const first = o.lead === 'r' ? 'r' : 'l', mover = i % 2 ? (first === 'l' ? 'r' : 'l') : first, legs = {}
  for (const side of ['l', 'r']) {
    const own = side === first ? 0 : 1
    // the steps this foot has finished, and where it stands now
    const done = Math.floor((i - own + (side === mover ? 0 : 1) + 1) / 2)
    const lastLand = done === 0 ? 0 : own + 2 * (done - 1) + 2
    let foot = onGround(side, lastLand), lifted = 0
    if (side === mover) {
      const next = onGround(side, i + 2), e = smooth(w)
      lifted = Math.sin(Math.PI * w)
      foot = P(lerp(foot.x, next.x, e), lerp(foot.y, next.y, e) - 30 * lifted * s)
    }
    const g = CANON.legs[side], f = P(305 + (foot.x - body.x) / s, CANON.feet + (foot.y - body.y) / s)
    const out = side === 'l' ? -1 : 1, mid = lp(g.from, f, 0.5)
    legs[side] = { knee: P(mid.x + out * (8 + 10 * lifted), mid.y - 14 * lifted), foot: f }
  }
  const sw = (mover === 'l' ? 1 : -1) * Math.sin(Math.PI * w), hang = HANG
  const arms = { l: { ...p.arms.l, path: null, hook: false, elbow: hang.l.elbow, hand: P(hang.l.hand.x - 6 * sw, hang.l.hand.y - 5 * Math.abs(sw)) },
    r: { ...p.arms.r, path: null, hook: false, elbow: hang.r.elbow, hand: P(hang.r.hand.x - 6 * sw, hang.r.hand.y - 5 * Math.abs(sw)) } }
  // from behind, the page swaps the legs over and mirrors them (pose.js fromBehind): undone here, so the feet it draws
  // are the planted ones
  const fx = q => P(610 - q.x, q.y), back = g => ({ knee: fx(g.knee), foot: fx(g.foot) })
  const drawnLegs = away ? { l: back(legs.r), r: back(legs.l) } : legs
  return { ...p, ...body, legs: drawnLegs, arms, lift: (p.lift ?? 0) - 6 * Math.sin(Math.PI * w), away, turn: 0, lean: 0 }
}

export const STREET_MOVES = Object.freeze({
  // the tie turns to `to` degrees about its knot (positive: its end to the left) over `seconds`; swing: it falls there,
  // swings past and wobbles back (crooked again)
  tieTilt: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.25), parts: ['tieTilt'],
    problems: o => (isNum(o.to) && Math.abs(o.to) <= 120 ? [] : ['tieTilt needs to (degrees the tie turns about its knot, -120 to 120)']),
    apply(p, u, o) {
      const from = p.tieTilt ?? 0
      if (u >= 1) return { ...p, tieTilt: o.to }
      const v = o.swing ? o.to - (o.to - from) * Math.exp(-4 * u) * Math.cos(3 * Math.PI * u) : lerp(from, o.to, smooth(u))
      return { ...p, tieTilt: Math.round(v * 100) / 100 }
    },
  },
  // both fists at the knot, in front of the body, working it (a small jiggle); reach under 1 brings the hands only that
  // share of the way (he thinks about it). In over a quarter second, back to where the arms were over the last 0.3 s.
  fixTie: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['arms', 'armsFront', 'grips'],
    problems: o => [
      ...(isNum(o.seconds ?? 1) && (o.seconds ?? 1) > 0.6 ? [] : ['fixTie seconds must be above 0.6 (in, at the knot, out)']),
      ...(o.reach === undefined || (isNum(o.reach) && o.reach > 0 && o.reach <= 1) ? [] : ['fixTie reach is the share of the way to the knot, above 0 up to 1']),
    ],
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const n = isNum(o.seconds) ? o.seconds : 1, reach = o.reach ?? 1
      const k = Math.min(easeOut(clamp(elapsed / 0.25)), 1 - easeOut(clamp((elapsed - (n - 0.3)) / 0.3))) * reach
      const at = reach >= 1 && k > 0.9
      const j = at ? flip(elapsed) : 0
      const target = side => {
        const t = KNOT_HANDS[side], d = side === 'l' ? 1 : -1
        return { elbow: t.elbow, hand: P(t.hand.x + 3 * j * d, t.hand.y + 2 * j) }
      }
      return { ...p, arms: { l: armTo(p.arms.l, target('l'), k), r: armTo(p.arms.r, target('r'), k) },
        armsFront: { ...p.armsFront, l: true, r: true }, grips: { ...p.grips, l: at ? 'grip' : 'rest', r: at ? 'grip' : 'rest' } }
    },
  },
  // one hand to a design point (x, y) over `seconds`, closing in `grip` (default grip), and it stays there; front: drawn
  // over the body. Without x and y the arm goes back to hanging at the side
  reach: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.4), parts: ['arms.l', 'arms.r', 'grips', 'armsFront'],
    problems: o => [
      ...(o.side === undefined || o.side === 'l' || o.side === 'r' ? [] : ['reach side is "r" (default) or "l"']),
      ...((o.x === undefined) === (o.y === undefined) && (o.x === undefined || (isNum(o.x) && isNum(o.y))) ? [] : ['reach takes x and y together (a design point), or neither (the arm hangs)']),
    ],
    apply(p, u, o) {
      const side = o.side === 'l' ? 'l' : 'r', k = easeOut(clamp(u))
      let target
      if (isNum(o.x)) {
        const hand = toDrawing(p, o.x, o.y), sh = CANON.arms[side].from
        const mid = lp(sh, hand, 0.5), dx = hand.x - sh.x, dy = hand.y - sh.y, len = Math.hypot(dx, dy) || 1
        // the elbow bends out, away from the body and down
        let nx = -dy / len, ny = dx / len
        if (ny < 0) { nx = -nx; ny = -ny }
        const bend = Math.max(12, 60 - len * 0.25)
        target = { elbow: P(mid.x + nx * bend, mid.y + ny * bend), hand }
      } else target = HANG[side]
      const grips = { ...p.grips }
      if (isNum(o.x)) grips[side] = u >= 0.6 ? (o.grip ?? 'grip') : 'rest'
      else delete grips[side]
      const armsFront = { ...p.armsFront }
      if (o.front && isNum(o.x)) armsFront[side] = true
      else delete armsFront[side]
      return { ...p, arms: { ...p.arms, [side]: armTo(p.arms[side], target, k) }, grips, armsFront }
    },
  },
  // "Hmm.": the lips press shut, then slide to one side; after it the mouth is as it was
  hmm: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.6), parts: ['mouth'],
    apply: (p, u) => (u >= 1 ? p : { ...p, mouth: u < 0.35 ? 'closed' : 'sceptical' }),
  },
  // the lazy walk in place (a tracking shot: the ground goes by at strollSpeed), side on, facing 1 (right) or -1, keys
  // `pace` steps apart (default 3), the free arms swinging loose and the tie swinging `swing` degrees (default 8) each
  // way; turnIn: the seconds he takes to turn side on (default 0.2; 0: side on from the first step); after it he stays in its last step
  // travel: he goes along the ground at strollSpeed instead of walking in place
  // stride: the steps (and the distance) scaled; settle: seconds after the walk to stop (back foot up beside the front
  // one, the front one set down) and turn front on, standing as he was
  stroll: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0) + (isNum(o.settle) ? o.settle : 0), parts: ['x', 'legs', 'arms', 'lift', 'pupils', 'lean', 'turn', 'facing', 'tieTilt'],
    problems: o => [
      ...(isNum(o.seconds) && o.seconds > 0 ? [] : ['stroll needs seconds (above 0)']),
      ...(o.pace === undefined || (Number.isInteger(o.pace) && o.pace >= 1 && o.pace <= 6) ? [] : ['stroll pace is the steps between keys, a whole number from 1 to 6']),
      ...(o.facing === undefined || o.facing === 1 || o.facing === -1 ? [] : ['stroll facing is 1 (right) or -1 (left)']),
      ...(o.stride === undefined || (isNum(o.stride) && o.stride >= 0.3 && o.stride <= 1.2) ? [] : ['stroll stride scales the steps, from 0.3 to 1.2']),
      ...(o.settle === undefined || (isNum(o.settle) && o.settle >= 0.15) ? [] : ['stroll settle is the seconds he takes to stop and turn front on (0.15 or more)']),
    ],
    apply(p, u, o, elapsed) {
      const pace = o.pace ?? 3, dir = o.facing ?? 1, swing = isNum(o.swing) ? o.swing : 8, k = isNum(o.stride) ? o.stride : 1, s = p.size / 216
      const walk = e => {
        const K = Math.round(e * STEP) / pace, f = K % STROLL.length, i = Math.floor(f), v = smooth(f - i)
        // the first key comes from how he stood (the incoming legs, seen as facing right), not from the walk's first key;
        // the walk's keys are moved along so his front foot starts where it stood (it is the one planted first)
        const from = dir < 0 ? swapLR(mirrorX(p.legs)) : p.legs, shift = from.r.foot.x - (305 + (STEP_B.foot.x - 305) * k)
        const scaled = legs => { const q = copy(legs); for (const side of ['l', 'r']) for (const pt of ['knee', 'foot']) q[side][pt].x = 305 + (q[side][pt].x - 305) * k + shift; return q }
        const a = K < 1 ? { ...STROLL[0], legs: { l: { knee: from.l.knee, foot: from.l.foot }, r: { knee: from.r.knee, foot: from.r.foot } } } : { ...STROLL[i], legs: scaled(STROLL[i].legs) }
        const b = { ...STROLL[(i + 1) % STROLL.length], legs: scaled(STROLL[(i + 1) % STROLL.length].legs) }
        let w = { legs: mixLegs(a.legs, b.legs, v), arms: mixArms(a.arms, b.arms, v), lift: lerp(a.lift, b.lift, v) }
        if (dir < 0) { w = mirrorX(w); w = { ...w, legs: { l: w.legs.r, r: w.legs.l } } } // mirrored, the front leg (key r) is the one on the left: name it l, so each leg keeps its own side of the body
        // travel: the planted foot's own way back along the ground (78 then 82 drawing units a key; the first from where
        // that foot stood), so it stays put
        const n = Math.floor(K), d = j => (j % 2 ? 82 : 78) * k
        let along = d(n) * smooth(K - n)
        for (let m = 0; m < n; m++) along += d(m)
        return { w, f, x: o.travel ? p.x + dir * along * s : p.x }
      }
      const e = Math.min(elapsed, o.seconds), { w, f, x } = walk(e)
      const turnIn = isNum(o.turnIn) ? o.turnIn : 0.2, turn = turnIn > 0 ? smooth(Math.min(1, e / turnIn)) : 1
      const walking = {
        ...p, x, legs: w.legs, lift: p.lift + w.lift, turn, facing: dir, lean: (p.lean ?? 0) + dir * 3 * turn, pupils: walkPupils(p, dir, turn),
        arms: { l: { ...p.arms.l, ...w.arms.l, path: null, hook: false }, r: { ...p.arms.r, ...w.arms.r, path: null, hook: false } },
        tieTilt: Math.round(((p.tieTilt ?? 0) - dir * swing * Math.sin(Math.PI * f / 2)) * 100) / 100,
      }
      if (!isNum(o.settle) || elapsed <= o.seconds) return walking
      // settle: he stops. Seen side on the legs can be either way round; front on the left one must be on the left, so
      // they are named over (the hips are side by side seen side on: no jump). The back foot steps up beside the front
      // one, the front one sets down where it stands, and he turns front on; arms, lean, lift and tie as they were
      const g = clamp((elapsed - o.seconds) / o.settle), stand = standing()
      if (u >= 1) return { ...p, x, legs: stand, turn: 0, facing: dir }
      let legs = copy(walking.legs)
      if (legs.l.foot.x > legs.r.foot.x) legs = { l: legs.r, r: legs.l }
      const back = dir > 0 ? 'l' : 'r', front = back === 'l' ? 'r' : 'l'
      const stepTo = (side, a, b, up) => {
        const w2 = clamp((g - a) / (b - a)), e2 = smooth(w2), arc = Math.sin(Math.PI * w2) * up
        return { knee: P(lerp(legs[side].knee.x, stand[side].knee.x, e2), lerp(legs[side].knee.y, stand[side].knee.y, e2) - arc * 0.6),
          foot: P(lerp(legs[side].foot.x, stand[side].foot.x, e2), lerp(legs[side].foot.y, stand[side].foot.y, e2) - arc) }
      }
      const t = smooth(g)
      return { ...walking, legs: { [back]: stepTo(back, 0, 0.6, 30), [front]: stepTo(front, 0.45, 1, 14) }, turn: 1 - t,
        lean: lerp(walking.lean, p.lean ?? 0, t), lift: lerp(walking.lift, p.lift, t), pupils: walkPupils(p, dir, 1 - t),
        arms: { l: armTo(walking.arms.l, p.arms.l, t), r: armTo(walking.arms.r, p.arms.r, t) },
        tieTilt: Math.round(lerp(walking.tieTilt, p.tieTilt ?? 0, t) * 100) / 100 }
    },
  },

  // the trip (ref-8): his eyes go wide and look down, the top pitches forward, arms fly up and out (flailing), the front
  // foot caught, the back one kicked up, the tie flying forward. Side on, facing the way he walked; held until the fall
  trip: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.8), parts: ['lids', 'radii', 'pupils', 'brows', 'mouth', 'arms', 'legs', 'lean', 'lift', 'tieTilt', 'grips', 'turn'],
    apply(p, u, o, elapsed) {
      const dir = p.facing ?? 1, e = Math.min(elapsed, isNum(o.seconds) ? o.seconds : 0.8)
      const k = easeOut(clamp(e / 0.17)), j = e > 0.17 ? flip(e) : 0
      const face = withFace(p, 'shocked')
      const pupils = {}
      for (const side of ['l', 'r']) {
        const c = CANON.eyes[side], reach = face.radii[side] - c.pupil.r - 3
        pupils[side] = { dx: c.cx + dir * 0.45 * reach - c.pupil.x, dy: c.cy + 0.85 * reach - c.pupil.y }
      }
      const fl = (pt, s) => P(pt.x, pt.y + 10 * j * s)
      let arms = { l: { elbow: fl(TRIP.arms.l.elbow, 0.5), hand: fl(TRIP.arms.l.hand, 1) }, r: { elbow: fl(TRIP.arms.r.elbow, -0.5), hand: fl(TRIP.arms.r.hand, -1) } }
      let legs = copy(TRIP.legs)
      if (dir < 0) { arms = mirrorX(arms); legs = mirrorX(legs) }
      return {
        ...face, pupils, turn: 1, facing: dir, lean: lerp(p.lean ?? 0, dir * TRIP.lean, k), lift: lerp(p.lift ?? 0, TRIP.lift, k),
        tieTilt: lerp(p.tieTilt ?? 0, dir * TRIP.tie + j * 6, k),
        arms: { l: armTo(p.arms.l, arms.l, k), r: armTo(p.arms.r, arms.r, k) },
        legs: { l: { ...p.legs.l, knee: lp(p.legs.l.knee, legs.l.knee, k), foot: lp(p.legs.l.foot, legs.l.foot, k) }, r: { ...p.legs.r, knee: lp(p.legs.r.knee, legs.r.knee, k), foot: lp(p.legs.r.foot, legs.r.foot, k) } },
        grips: { ...p.grips, l: 'flat', r: 'flat' },
      }
    },
  },
  // the fall, face first: the whole figure turns 90 degrees about the feet (faster and faster), limbs going out along
  // the ground, raised as it turns so the body never goes into the ground; lands and bounces once (the last quarter).
  // Once past halfway he is seen face down (view down: no face). After it he lies there
  fall: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5) + (isNum(o.settle) ? o.settle : 0), parts: ['spin', 'arms', 'legs', 'lean', 'lift', 'view', 'x', 'y', 'tieTilt', 'flatten', 'dome', 'shoulders', 'armsFront'],
    problems: o => [
      ...(o.land === undefined || (isNum(o.land?.x) && isNum(o.land?.y)) ? [] : ['fall land is a design point { x, y }: where the lowest point of his body comes down']),
      ...(o.flat === undefined || (isNum(o.flat) && o.flat >= 0.3 && o.flat < 1) ? [] : ['fall flat is the share of his height he is squashed to lying there (0.3 to under 1)']),
      ...(o.settle === undefined || (isNum(o.settle) && o.settle > 0) ? [] : ['fall settle is seconds (above 0)']),
      ...(o.dome === undefined || (isNum(o.dome) && o.dome >= 20 && o.dome <= 110) ? [] : ['fall dome is how far from his middle his body is pressed flat on the ground (drawing units, 20 to 110)']),
    ],
    apply(p, uAll, o, elapsed) {
      // the fall itself over `seconds`; then `settle` seconds of the squash springing back to `flat`
      const n = isNum(o.seconds) ? o.seconds : 0.5, u = clamp(elapsed / n), after = isNum(o.settle) && elapsed > n ? clamp((elapsed - n) / o.settle) : 0
      const dir = p.facing ?? 1, s = p.size / 216, v = clamp(u / 0.75), e = v * v
      // where the figure is put for a share k of the turn: about the caught foot, raised off the ground (design px)
      const placed = k => {
        const spin = dir * 90 * k, lean = lerp(p.lean ?? 0, 0, k), lift = lerp(p.lift ?? 0, 0, k)
        // he turns about the foot caught on the stone (the trip's front foot): the figure turns about its feet point, so
        // it is moved back by where that turn takes the caught foot
        const caught = dir < 0 ? P(610 - TRIP.legs.r.foot.x, TRIP.legs.r.foot.y) : TRIP.legs.r.foot
        const turned = rotAbout(caught, FEET, spin), shift = P(caught.x - turned.x, caught.y - turned.y)
        // and raised if the body would go into the ground: its middle (leaned and lifted, then turned) plus its half width
        const mid = rotAbout(P(rotAbout(BODY_MID, LEAN_AT, lean).x, rotAbout(BODY_MID, LEAN_AT, lean).y + lift), FEET, spin)
        const raise = Math.max(0, mid.y + shift.y + BODY_HALF - FEET.y)
        const x = p.x + shift.x * s, y = p.y + (shift.y - raise) * s
        return { spin, lean, lift, x, y, low: P(x + (mid.x - FEET.x) * s, y + (mid.y + BODY_HALF - FEET.y) * s) }
      }
      const at = placed(e)
      // land: the whole fall carried to that point (off the kerb, onto the road), more and more as he goes down
      if (o.land) { const end = placed(1); at.x += (o.land.x - end.low.x) * e; at.y += (o.land.y - end.low.y) * e }
      // dome: on the impact his underside presses flat, BODY_HALF to `dome` from his middle; the figure goes down by as
      // much, so the flat bottom stays on the ground
      const C = isNum(o.dome) ? o.dome : null, cut = C !== null && u >= 0.75 ? lerp(BODY_HALF, C, smooth(clamp((u - 0.75) / 0.25))) : null
      if (cut !== null) at.y += (BODY_HALF - cut) * s
      const bounce = u > 0.75 && u < 1 ? 14 * Math.sin(Math.PI * (u - 0.75) / 0.25) : 0
      at.y -= bounce * s
      let lying = copy(C !== null ? DOME_LYING : LYING)
      if (dir < 0) lying = mirrorX(lying)
      const arms = { l: armTo(p.arms.l, lying.arms.l, e), r: armTo(p.arms.r, lying.arms.r, e) }
      // the dome's arms and hips start from where it says, moved there from the drawing's own as he goes down
      // (from where the drawing puts them as he starts to fall: turned side on and leaned, as draw.js does)
      const side = (front, right) => { const w = p.turn ?? 0; return P(front.x + ((dir < 0 ? 610 - right.x : right.x) - front.x) * w, front.y + (right.y - front.y) * w) }
      const shoulders = lying.shoulders && Object.fromEntries(['l', 'r'].map(k => [k, lp(p.shoulders?.[k] ?? rotAbout(side(CANON.arms[k].from, CANON.side.arms[k]), LEAN_AT, p.lean ?? 0), lying.shoulders[k], e)]))
      const hip = k => (lying.legs[k].hip ? { hip: lp(p.legs[k].hip ?? side(CANON.legs[k].from, CANON.side.hips[k]), lying.legs[k].hip, Math.sqrt(e)) } : {})
      const toe = k => (C !== null ? P(dir * DOME_TOE.x, DOME_TOE.y) : lying.legs[k].toe)
      // the legs get to the ground pose sooner than the turn, so a foot never swings through the ground
      const g = Math.sqrt(e)
      const legs = { l: { ...hip('l'), knee: lp(p.legs.l.knee, lying.legs.l.knee, g), foot: lp(p.legs.l.foot, lying.legs.l.foot, g), ...(g > 0.5 ? { toe: toe('l') } : {}) },
        // the caught foot stays on the stone, the point he turns about, until he is down
        r: { ...hip('r'), knee: lp(p.legs.r.knee, lying.legs.r.knee, g), foot: lp(p.legs.r.foot, lying.legs.r.foot, e * e), ...(g > 0.5 ? { toe: toe('r') } : {}) } }
      const down = Math.abs(at.spin) > 45
      // on landing he squashes down onto the ground (to 0.7 of his height) and settles at 0.8 (pose sheet 08 #6), about
      // his body's lowest point
      const mid = rotAbout(BODY_MID, FEET, at.spin)
      const K = isNum(o.flat) ? o.flat : 0.8
      const k = isNum(o.settle)
        // with settle: down past it on the impact, then springing back up a touch and settling on it
        ? (u < 0.75 ? 1 : u < 1 ? lerp(1, K - 0.12, smooth((u - 0.75) / 0.25)) : uAll >= 1 ? K : Math.round((K - 0.12 * (1 - smooth(after)) + 0.05 * Math.sin(Math.PI * after)) * 1000) / 1000)
        : (u < 0.75 ? 1 : u >= 1 ? K : Math.round((K - 0.1 * Math.sin(Math.PI * (u - 0.75) / 0.25) + (1 - K) * (1 - (u - 0.75) / 0.25) ** 4) * 1000) / 1000)
      const flatten = k < 1 ? { x: mid.x, y: mid.y + (cut ?? BODY_HALF), k: Math.min(k, 0.99) } : null
      return { ...p, spin: at.spin, lean: at.lean, lift: at.lift, x: at.x, y: at.y, arms, legs, flatten,
        ...(shoulders ? { shoulders } : {}), ...(cut !== null ? { dome: Math.round(cut * 100) / 100 } : {}),
        ...(down ? { view: 'down', props: { fill: '', ink: '', line: '' } } : {}), tieTilt: lerp(p.tieTilt ?? 0, 0, e) }
    },
  },
  // lying face down along the ground (after fall), he turns over onto his back: a little hop, the face showing from
  // halfway (with `expression`, default exhausted: dazed), the arms and legs flopping out splayed; lying on the same spot
  rollOver: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['view', 'props', 'y', 'turn', 'lean', 'lift', 'arms', 'legs', 'lids', 'radii', 'pupils', 'brows', 'mouth', 'grips', 'tieTilt'],
    problems: o => (o.expression === undefined || typeof o.expression === 'string' ? [] : ['rollOver expression is a face name']),
    apply(p, u, o) {
      const s = p.size / 216, hop = 34 * Math.sin(Math.PI * clamp(u))
      let back = copy(ON_BACK)
      if ((p.facing ?? 1) < 0) back = mirrorX(back)
      const k = smooth(clamp((u - 0.3) / 0.5))
      const arms = { l: armTo(p.arms.l, back.arms.l, k), r: armTo(p.arms.r, back.arms.r, k) }
      const legs = { l: { knee: lp(p.legs.l.knee, back.legs.l.knee, k), foot: lp(p.legs.l.foot, back.legs.l.foot, k), toe: back.legs.l.toe },
        r: { knee: lp(p.legs.r.knee, back.legs.r.knee, k), foot: lp(p.legs.r.foot, back.legs.r.foot, k), toe: back.legs.r.toe } }
      // the hop is straight up the screen, off the ground he lies on
      const out = u < 0.5 ? p : { ...withFace(p, o.expression ?? 'exhausted'), view: 'front', props: { fill: '', ink: '', line: '' } }
      // turning over, he comes front on (the face in his middle), no longer side on as he walked
      const flat = u < 0.5 ? {} : { turn: 0, lean: 0, lift: 0 }
      return { ...out, ...flat, y: p.y - hop * s, arms, legs, grips: { ...p.grips, l: 'flat', r: 'flat' }, tieTilt: 0 }
    },
  },


  // real steps to design (x, y) and `size` over `seconds` (each left out: where it is), front on, or from behind with
  // away (into the picture): the feet take turns, each planted on the ground (the same design point) until it lifts,
  // swings up and over and lands ahead; the body goes along between them, bobbing; the arms swing a little. Both feet
  // down at the end, standing there
  steps: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x', 'y', 'size', 'legs', 'arms', 'lift', 'away', 'turn', 'lean'],
    problems: o => [
      ...(isNum(o.seconds) && o.seconds > 0 ? [] : ['steps needs seconds (above 0)']),
      ...(['x', 'y', 'size'].every(k => o[k] === undefined || isNum(o[k])) && (o.size === undefined || o.size > 0) ? [] : ['steps x, y and size are numbers (design px; size above 0)']),
      ...(o.lead === undefined || o.lead === 'l' || o.lead === 'r' ? [] : ['steps lead is "l" or "r"']),
    ],
    apply(p, u, o) { return stepping(p, u, o, !!o.away) },
  },
  // walking away into the picture (through a doorway): his back to us, real steps (steps with away) to design (x, y)
  // and `size` over `seconds`; after it he stands there from behind
  walkAway: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x', 'y', 'size', 'legs', 'arms', 'lift', 'away', 'turn', 'lean'],
    problems: o => [
      ...(isNum(o.seconds) && o.seconds > 0 ? [] : ['walkAway needs seconds (above 0)']),
      ...(['x', 'y', 'size'].every(k => o[k] === undefined || isNum(o[k])) && (o.size === undefined || o.size > 0) ? [] : ['walkAway x, y and size are numbers (design px; size above 0)']),
    ],
    apply(p, u, o) { return stepping(p, u, o, true) },
  },

  // one step down a stair, front on: the `lead` leg (l default) lifts off the upper tread, reaches down and lands on the
  // next one at design y (and x, size: nearer the camera, bigger) while the other knee bends to let the body down; the
  // weight drops onto it (the body dips `dip` drawing units, default 14, and comes back up), then the trail foot comes
  // down beside it. Feet stay put while they bear weight; the bones keep their length (the knees bend, the legs never
  // stretch); the arms swing a little for balance. Both feet down at the end
  stepDown: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['x', 'y', 'size', 'legs', 'arms', 'turn'],
    problems: o => [
      ...(isNum(o.y) ? [] : ['stepDown needs y (design px: where the feet land)']),
      ...(['x', 'size', 'dip'].every(k => o[k] === undefined || isNum(o[k])) ? [] : ['stepDown x, size and dip are numbers']),
      ...(o.lead === undefined || o.lead === 'l' || o.lead === 'r' ? [] : ['stepDown lead is "l" or "r"']),
    ],
    apply(p, u, o) {
      const to = { x: o.x ?? p.x, y: o.y, size: o.size ?? p.size }
      if (u >= 1) return { ...p, ...to, legs: standing(), turn: 0 }
      const lead = o.lead === 'r' ? 'r' : 'l', trail = lead === 'l' ? 'r' : 'l', dip = isNum(o.dip) ? o.dip : 14
      // the body: down to the new tread by the time the lead foot lands (u 0.6), dipping past it and back up
      const k = smooth(clamp((u - 0.1) / 0.5))
      const bump = u > 0.35 && u < 0.95 ? Math.sin(Math.PI * (u - 0.35) / 0.6) ** 2 : 0
      const at = { x: lerp(p.x, to.x, k), size: lerp(p.size, to.size, k) }
      at.y = lerp(p.y, to.y, k) + dip * bump * at.size / 216
      // the feet in design px: each from where it stood to where it stands at the end, up in an arc on the way
      const place = (q, w) => ({ x: w.x + (q.x - 305) * w.size / 216, y: w.y + (q.y - CANON.feet) * w.size / 216 })
      const from = side => place(CANON.legs[side].to, p), dest = side => place(CANON.legs[side].to, to)
      const swingFoot = (side, a, b, up) => {
        const w = clamp((u - a) / (b - a)), f0 = from(side), f1 = dest(side), e = smooth(w)
        return P(lerp(f0.x, f1.x, e), lerp(f0.y, f1.y, e) - up * Math.sin(Math.PI * w) * at.size / 216)
      }
      const feet = { [lead]: swingFoot(lead, 0.08, 0.6, 22), [trail]: swingFoot(trail, 0.62, 0.92, 14) }
      const s = at.size / 216, legs = {}
      for (const side of ['l', 'r']) {
        const g = CANON.legs[side], hip = g.from, a = Math.hypot(g.bend.x - hip.x, g.bend.y - hip.y), b = Math.hypot(g.to.x - g.bend.x, g.to.y - g.bend.y)
        let foot = P(305 + (feet[side].x - at.x) / s, CANON.feet + (feet[side].y - at.y) / s)
        // out of reach: the leg straight, the foot as far as it goes
        const dx = foot.x - hip.x, dy = foot.y - hip.y, dist = Math.hypot(dx, dy), reach = a + b - 0.01
        if (dist > reach) foot = P(hip.x + dx / dist * reach, hip.y + dy / dist * reach)
        const n = Math.min(Math.hypot(foot.x - hip.x, foot.y - hip.y), reach)
        // the knee: the two bones meeting, bent out to his side (front on)
        const along = (a * a - b * b + n * n) / (2 * n), off = Math.sqrt(Math.max(0, a * a - along * along))
        const ux = (foot.x - hip.x) / n, uy = (foot.y - hip.y) / n, out = side === 'l' ? -1 : 1
        let nx = -uy, ny = ux
        if (nx * out < 0) { nx = -nx; ny = -ny }
        legs[side] = { knee: P(hip.x + ux * along + nx * off, hip.y + uy * along + ny * off), foot }
      }
      // the arms: the lead side's hand out for balance, the other's in, a little up, back by the end
      const sw = Math.sin(Math.PI * u), arm = (side, dx, dy) => ({ ...p.arms[side], path: null, hook: false,
        elbow: P(p.arms[side].elbow.x + dx * sw * 0.5, p.arms[side].elbow.y + dy * sw * 0.5), hand: P(p.arms[side].hand.x + dx * sw, p.arms[side].hand.y + dy * sw) })
      const outX = side => (side === 'l' ? -1 : 1)
      return { ...p, ...at, legs, turn: 0, arms: { ...p.arms, [lead]: arm(lead, 12 * outX(lead), -10), [trail]: arm(trail, -8 * outX(trail), -6) } }
    },
  },

})
