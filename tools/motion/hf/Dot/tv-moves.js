// Dot's sofa moves (scenes 5 and 6, "Just Another Morning", 2026-11-26): sit, stand, pickUp, click, putDown, play, sigh
// and react, spread into MOVES (moves.js). Same contract as moves.js: { seconds(options), parts, problems?(options),
// apply(pose, u, options, elapsed) }. Seated legs are pose values, not a sheet: thighs forward over the seat edge toward
// the TV (+x), knees close, shins down, feet on the floor (owner rule: never a splayed frog squat); stretch puts the near
// leg out toward the TV (owner ref04).
import { PAD_HOLD, browsAt } from './expressions.js'
import { CANON, REMOTE_PIC } from './parts.mjs'

const STEP = 12
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, u) => a + (b - a) * u
const lp = (p, q, u) => ({ x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u) })
const easeOut = u => 1 - (1 - u) ** 3
const smooth = u => u * u * (3 - 2 * u)
const copy = v => JSON.parse(JSON.stringify(v))
const P = (x, y) => ({ x, y })
const armTo = (arm, target, u) => ({ ...arm, path: null, hook: false, elbow: lp(arm.elbow, target.elbow, u), hand: lp(arm.hand, target.hand, u) })
/** A design point in the canonical drawing's units, for a Dot at pose.x, pose.y, pose.size. */
const toDrawing = (pose, x, y) => { const s = pose.size / 216; return { x: (x - pose.x) / s + 305, y: (y - pose.y) / s + CANON.feet } }
const needsXY = name => o => (isNum(o.x) && isNum(o.y) ? [] : [`${name} needs x and y (a design point)`])

/** seated legs: down (both feet on the floor) and stretch (the near leg out toward the TV, the foot tipped up) */
export const SIT_LEGS = Object.freeze({
  down: Object.freeze({ l: { knee: P(318, 656), foot: P(322, 738), toe: P(30, 3) }, r: { knee: P(388, 648), foot: P(394, 732), toe: P(30, 3) } }),
  stretch: Object.freeze({ l: { knee: P(318, 656), foot: P(322, 738), toe: P(30, 3) }, r: { knee: P(432, 650), foot: P(522, 694), toe: P(20, -16) } }),
})
/** the hands resting on the seat either side of him */
export const SIT_ARMS = Object.freeze({ l: { elbow: P(168, 584), hand: P(174, 634) }, r: { elbow: P(444, 580), hand: P(442, 632) } })
/** the remote held low in his lap, pointing ahead (toward the TV) */
const REMOTE_HOLD = { elbow: P(446, 594), hand: P(482, 570) }
const STANDING = () => ({ l: { knee: { ...CANON.legs.l.bend }, foot: { ...CANON.legs.l.to } }, r: { knee: { ...CANON.legs.r.bend }, foot: { ...CANON.legs.r.to } } })
/** pickUp takes the item this share of the way through; putDown lets go of it this share through */
export const PICK_GRAB = 0.45
export const PUT_RELEASE = 0.55

/** the fling: arms up and out, legs kicked up in front (drawing units) */
const FLING = Object.freeze({
  arms: { l: { elbow: P(110, 500), hand: P(40, 400) }, r: { elbow: P(500, 500), hand: P(570, 400) } },
  legs: { l: { knee: P(340, 610), foot: P(410, 650), toe: P(18, -10) }, r: { knee: P(410, 600), foot: P(488, 628), toe: P(18, -10) } },
})
const legsOf = o => (o.legs && typeof o.legs === 'object' ? o.legs : SIT_LEGS[o.legs ?? 'down'])
const toeOf = (g, side) => g.toe ?? CANON.legs[side].toe
function legsTo(from, to, u) {
  const out = {}
  for (const k of ['l', 'r']) {
    const a = from[k], b = to[k]
    out[k] = { knee: lp(a.knee, b.knee, u), foot: lp(a.foot, b.foot, u), ...(b.toe || a.toe ? { toe: lp(toeOf(a, k), toeOf(b, k), u) } : {}) }
  }
  return out
}
// a hand reaching a drawing point, the elbow out to its side
const reach = (side, hand) => { const sh = CANON.arms[side].from, dir = side === 'l' ? -1 : 1; return { elbow: P((sh.x + hand.x) / 2 + dir * 22, (sh.y + hand.y) / 2 + 12), hand } }
// the remote arm stretched at a drawing point: straight out from the shoulder, the elbow sagging a little
function aimed(p, o) {
  const sh = CANON.arms.r.from, pt = toDrawing(p, o.x, o.y)
  const dx = pt.x - sh.x, dy = pt.y - sh.y, len = Math.hypot(dx, dy) || 1, d = P(dx / len, dy / len)
  const n = d.x >= 0 ? P(-d.y, d.x) : P(d.y, -d.x), L = 104
  return { d, arm: { elbow: P(sh.x + d.x * L / 2 + n.x * 7, sh.y + d.y * L / 2 + n.y * 7), hand: P(sh.x + d.x * L, sh.y + d.y * L) } }
}
/** the click's burst: two arcs ahead of the remote's tip, opening along d */
function burst(hand, d) {
  const ahead = REMOTE_PIC.length * (1 - REMOTE_PIC.grip) + 6, tip = P(hand.x + d.x * ahead, hand.y + d.y * ahead)
  const rot = (deg, r) => { const a = deg * Math.PI / 180; return P(tip.x + r * (d.x * Math.cos(a) - d.y * Math.sin(a)), tip.y + r * (d.x * Math.sin(a) + d.y * Math.cos(a))) }
  const f = n => Math.round(n * 10) / 10, pt = q => `${f(q.x)} ${f(q.y)}`
  return [9, 18].map(r => `M${pt(rot(-42, r))} Q${pt(P(tip.x + d.x * r * 1.35, tip.y + d.y * r * 1.35))} ${pt(rot(42, r))}`).join(' ')
}
const armDeg = a => Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI
// the shortest turn from angle a to b, `u` of the way
const turnTo = (a, b, u) => { let d = ((b - a) % 360 + 540) % 360 - 180; return a + d * u }
const flipStep = elapsed => (Math.floor(elapsed * STEP + 1e-6) % 2 ? 1 : -1)

export const TV_MOVES = Object.freeze({
  // down onto a seat: to the design point (x, y: where the feet line would stand; left out, he sits where he is) with a
  // little hop and a drop into the cushion, the legs folding to seated (legs: down, stretch or { l, r }), turned `turn`
  // toward his right (0 front-on to 1 side-on; left out, as he is). The hands rest on the seat unless he holds something.
  sit: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.6), parts: ['x', 'y', 'legs', 'turn', 'lift', 'arms', 'seated'],
    problems: o => [
      ...((o.x === undefined) === (o.y === undefined) && (o.x === undefined || (isNum(o.x) && isNum(o.y))) ? [] : ['sit takes x and y together (the design point he sits at)']),
      ...(o.legs === undefined || SIT_LEGS[o.legs] || (typeof o.legs === 'object' && o.legs.l && o.legs.r) ? [] : ['sit legs: down, stretch or { l, r }']),
      ...(o.turn === undefined || (isNum(o.turn) && o.turn >= 0 && o.turn <= 1) ? [] : ['sit turn is from 0 (front-on) to 1 (side-on)']),
      ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds >= 0) ? [] : ['sit seconds is 0 or more (0: sitting already)']),
    ],
    apply(p, u, o) {
      const e = smooth(u), x = o.x ?? p.x, y = o.y ?? p.y, arc = o.arc ?? 24
      const out = { ...p, seated: true, sheetLegs: false, legs: legsTo(p.legs, legsOf(o), e), turn: lerp(p.turn ?? 0, o.turn ?? p.turn ?? 0, e), facing: 1 }
      out.x = lerp(p.x, x, e)
      out.y = lerp(p.y, y, e) - arc * 4 * u * (1 - u)
      // the drop into the cushion over the last quarter
      out.lift = p.lift + (u > 0.75 && u < 1 ? 7 * Math.sin(Math.PI * (u - 0.75) / 0.25) : 0)
      const free = side => !(p.holding === 'pad' || (side === 'r' && p.holding === 'remote'))
      if (o.arms !== false) out.arms = Object.fromEntries(['l', 'r'].map(k => [k, free(k) ? armTo(p.arms[k], SIT_ARMS[k], e) : p.arms[k]]))
      // fling: dropped back onto the seat, the arms thrown up and out and the legs kicked up in front, all let go as he lands
      if (o.fling && u < 1) {
        const k = Math.sin(Math.PI * Math.min(1, u * 1.15))
        for (const s of ['l', 'r']) {
          const t = FLING.arms[s], g = FLING.legs[s], a = out.arms?.[s] ?? p.arms[s], l = out.legs[s]
          if (o.arms !== false) out.arms = { ...out.arms, [s]: { ...a, elbow: lp(a.elbow, t.elbow, k), hand: lp(a.hand, t.hand, k) } }
          out.legs = { ...out.legs, [s]: { ...l, knee: lp(l.knee, g.knee, k), foot: lp(l.foot, g.foot, k), toe: lp(toeOf(l, s), g.toe, k) } }
        }
      }
      if (u >= 1) Object.assign(out, { x, y, legs: copy(legsOf(o)) })
      return out
    },
  },
  // up off the seat: standing at the design point, the legs straight again, front-on, the sink gone
  stand: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['x', 'y', 'legs', 'turn', 'lift', 'seated'], problems: needsXY('stand'),
    apply(p, u, o) {
      if (u >= 1) return { ...p, x: o.x, y: o.y, legs: STANDING(), turn: 0, lift: 0, seated: false }
      const e = smooth(u)
      return { ...p, x: lerp(p.x, o.x, e), y: lerp(p.y, o.y, e) - (o.arc ?? 14) * Math.sin(Math.PI * u), legs: legsTo(p.legs, STANDING(), e), turn: lerp(p.turn ?? 0, 0, e), lift: lerp(p.lift, 0, e), seated: false }
    },
  },
  // the right hand (both for the pad) reaches the design point, takes the item there at PICK_GRAB, and brings it in: the
  // remote low in the lap pointing ahead, the pad held in front of him
  // the right hand reaches down to a point on the table (a design point) and stays there, open, as he leans in to take it
  reachDown: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.6), parts: ['arms', 'armsFront', 'grips'], problems: needsXY('reachDown'),
    apply(p, u, o) {
      const t = reach('r', toDrawing(p, o.x, o.y)), e = easeOut(Math.min(1, u))
      return { ...p, armsFront: { ...p.armsFront, r: true }, grips: { ...p.grips, r: 'rest' }, arms: { ...p.arms, r: armTo(p.arms.r, t, e) } }
    },
  },
  // sheet-06-fix 2: both hands on his knees (seated), ready to push himself up
  onKnees: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.4), parts: ['arms', 'armsFront', 'grips'],
    apply(p, u) {
      const e = easeOut(Math.min(1, u)), T = { l: { elbow: P(236, 596), hand: P(314, 642) }, r: { elbow: P(480, 590), hand: P(396, 634) } }, out = { ...p, arms: { ...p.arms }, armsFront: { ...p.armsFront }, grips: { ...p.grips } }
      for (const s of ['l', 'r']) { out.arms[s] = armTo(p.arms[s], T[s], e); out.armsFront[s] = true; out.grips[s] = 'rest' }
      return out
    },
  },
  pickUp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.8), parts: ['arms', 'holding', 'armsFront', 'grips', 'mug', 'remoteRot'],
    problems: o => [...(o.item === 'remote' || o.item === 'pad' ? [] : ['pickUp item is remote or pad']), ...needsXY('pickUp')(o)],
    apply(p, u, o) {
      const pt = toDrawing(p, o.x, o.y), pad = o.item === 'pad'
      const sides = pad ? ['l', 'r'] : ['r']
      const at = side => (pad ? reach(side, P(pt.x + (side === 'l' ? -30 : 30), pt.y)) : reach('r', pt))
      const hold = side => (pad ? PAD_HOLD[side] : REMOTE_HOLD)
      const out = { ...p, arms: { ...p.arms }, armsFront: { ...p.armsFront }, grips: { ...p.grips } }
      for (const s of sides) {
        out.armsFront[s] = true
        out.arms[s] = u < PICK_GRAB ? armTo(p.arms[s], at(s), easeOut(u / PICK_GRAB)) : armTo(at(s), hold(s), easeOut((u - PICK_GRAB) / (1 - PICK_GRAB)))
        out.grips[s] = u < PICK_GRAB ? 'rest' : pad ? 'wrap' : 'grip'
      }
      if (u >= PICK_GRAB) Object.assign(out, { holding: o.item, mug: { ...p.mug, visible: false } })
      // rot: the remote lay at that angle (degrees, 0 pointing right); it turns into the forearm as he brings it in
      if (isNum(o.rot) && !pad && u >= PICK_GRAB && u < 1) out.remoteRot = turnTo(o.rot, armDeg(out.arms.r), smooth((u - PICK_GRAB) / (1 - PICK_GRAB)))
      return out
    },
  },
  // the remote arm stretched at the design point (the TV), roughly level, pressed on the beat with a burst at the remote's
  // tip; it stays aimed after (channel surfing, owner ref04)
  click: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.45), parts: ['arms.r', 'armsFront', 'grips', 'extras'], problems: needsXY('click'),
    apply(p, u, o) {
      const { d, arm } = aimed(p, o)
      const out = { ...p, armsFront: { ...p.armsFront, r: true }, grips: { ...p.grips, r: 'grip' } }
      if (u >= 1) return { ...out, arms: { ...p.arms, r: armTo(p.arms.r, arm, 1) } }
      const jab = u > 0.4 && u < 0.65 ? 5 * Math.sin(Math.PI * (u - 0.4) / 0.25) : 0
      const r = armTo(p.arms.r, arm, easeOut(Math.min(1, u / 0.4)))
      r.hand = P(r.hand.x + d.x * jab, r.hand.y + d.y * jab)
      out.arms = { ...p.arms, r }
      if (u >= 0.4 && o.burst !== false) out.extras = [p.extras, burst(r.hand, d)].filter(Boolean).join(' ')
      return out
    },
  },
  // the item goes down at the design point: the hand (both for the pad) reaches it, lets go at PUT_RELEASE (the scene
  // draws it lying there from then) and comes back to rest on the seat
  putDown: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.7), parts: ['arms', 'holding', 'grips', 'remoteRot'], problems: needsXY('putDown'),
    apply(p, u, o) {
      const pt = toDrawing(p, o.x, o.y), pad = p.holding === 'pad' || o.item === 'pad'
      const sides = pad ? ['l', 'r'] : ['r']
      const at = side => (pad ? reach(side, P(pt.x + (side === 'l' ? -30 : 30), pt.y)) : reach('r', pt))
      const out = { ...p, arms: { ...p.arms }, grips: { ...p.grips } }
      for (const s of sides) {
        out.arms[s] = u < PUT_RELEASE ? armTo(p.arms[s], at(s), easeOut(u / PUT_RELEASE)) : armTo(at(s), SIT_ARMS[s], easeOut((u - PUT_RELEASE) / (1 - PUT_RELEASE)))
        out.grips[s] = u < PUT_RELEASE ? (pad ? 'wrap' : 'grip') : 'rest'
      }
      if (u >= PUT_RELEASE) out.holding = 'nothing'
      // rot: it turns from the forearm to that angle on the way down, so it lies as the scene draws it
      else if (isNum(o.rot) && !pad) out.remoteRot = turnTo(armDeg(out.arms.r), o.rot, smooth(u / PUT_RELEASE))
      return out
    },
  },
  // playing (the pad in both hands): the fingers press one after another in rolls with no pauses, the left hand half a
  // roll behind the right; hard: faster, and the hands shake on the pad
  play: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['fingerLift', 'arms'],
    problems: o => (isNum(o.seconds) && o.seconds > 0 ? [] : ['play needs seconds (above 0)']),
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const D = o.hard ? { stagger: 0.045, up: 0.11, period: 0.24 } : { stagger: 0.07, up: 0.16, period: 0.36 }
      const fingerLift = { ...p.fingerLift }
      for (const [side, off] of [['r', 0], ['l', D.period / 2]]) {
        const phase = (elapsed + off) % D.period, up = []
        ;[3, 2, 1, 0].forEach((i, n) => {
          for (const at of [n * D.stagger, n * D.stagger - D.period]) {
            const v = (phase - at) / D.up
            if (v > 0 && v < 1) up.push({ i, k: Math.sin(Math.PI * v) })
          }
        })
        if (up.length) fingerLift[side] = up
      }
      const out = { ...p, fingerLift }
      if (o.hard) {
        const j = 3 * flipStep(elapsed)
        out.arms = { l: { ...p.arms.l, hand: P(p.arms.l.hand.x, p.arms.l.hand.y + j) }, r: { ...p.arms.r, hand: P(p.arms.r.hand.x, p.arms.r.hand.y - j) } }
      }
      return out
    },
  },
  // a long sigh: he sinks `sink` drawing units (default 8) and stays sunk, the shoulders dropping with him, the mouth
  // open on the breath out
  sigh: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.2), parts: ['lift', 'arms', 'mouth'],
    apply(p, u, o) {
      const k = (o.sink ?? 8) * easeOut(Math.min(1, u / 0.6))
      const drop = a => (a.path ? a : { ...a, elbow: P(a.elbow.x, a.elbow.y + k * 0.5), hand: P(a.hand.x, a.hand.y + k * 0.5) })
      const out = { ...p, lift: p.lift + k, arms: { l: drop(p.arms.l), r: drop(p.arms.r) } }
      if (u > 0.3 && u < 0.75) out.mouth = 'small'
      return out
    },
  },
  // "Huh?": the brows go up (the right one more), the eyes open a touch, the mouth a small o, then back as he was
  react: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.6), parts: ['brows', 'browTilt', 'lids', 'mouth'],
    apply(p, u) {
      if (u >= 1) return p
      const lid = s => (p.lids[s] === null ? null : p.lids[s] - 5)
      return { ...p, brows: browsAt(-10, -16), browTilt: { l: -6, r: -8 }, lids: { l: lid('l'), r: lid('r') }, mouth: 'small' }
    },
  },
})
