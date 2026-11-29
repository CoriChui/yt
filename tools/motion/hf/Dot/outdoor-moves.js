// Dot's moves for scenes 11 and 12 (the stream bank and the grass, 2026-11-27), spread into MOVES by moves.js. Same shape
// as moves.js: { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }. Points are in the
// canonical drawing's units; whole-figure turns use pose.spin through spinAbout (sewer-moves.js).
import { CANON } from './parts.mjs'
import { EXPRESSIONS } from './expressions.js'
import { MIDDLE, POSES, spinAbout } from './sewer-moves.js'

const STEP = 12
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const lerp = (a, b, u) => a + (b - a) * u
const P = (x, y) => ({ x, y })
const lp = (p, q, u) => P(lerp(p.x, q.x, u), lerp(p.y, q.y, u))
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = u => u * u * (3 - 2 * u)
const r2 = v => Math.round(v * 100) / 100
const armTo = (arm, t, u) => ({ ...arm, path: null, hook: false, elbow: lp(arm.elbow, t.elbow, u), hand: lp(arm.hand, t.hand, u) })
const legTo = (leg, t, u) => ({ ...leg, knee: lp(leg.knee, t.knee, u), foot: lp(leg.foot, t.foot, u) })
const needsSeconds = o => (isNum(o.seconds) && o.seconds > 0 ? [] : ['needs seconds (above 0)'])
const isPoint = v => v && isNum(v.x) && isNum(v.y)

/** how far down the drawing the body's bottom and the legs lie, sitting on the ground (drawing units) */
const SIT_BOTTOM = 650

export const HANG = Object.freeze({ l: { elbow: P(150, 590), hand: P(146, 670) }, r: { elbow: P(452, 590), hand: P(446, 668) } })
const STAND = Object.freeze({
  l: { knee: P(CANON.legs.l.bend.x, CANON.legs.l.bend.y), foot: P(CANON.legs.l.to.x, CANON.legs.l.to.y) },
  r: { knee: P(CANON.legs.r.bend.x, CANON.legs.r.bend.y), foot: P(CANON.legs.r.to.x, CANON.legs.r.to.y) },
})
// sitting on the ground, legs stretched out to the right, toes up; hands on the ground beside him
const SIT = Object.freeze({
  // knees a little up, ankles crossed: loose, not ruler-straight
  legs: { l: { knee: P(388, 596), foot: P(522, 640), toe: P(8, -16) }, r: { knee: P(410, 576), foot: P(480, 646), toe: P(8, -16) } },
  arms: { l: { elbow: P(168, 612), hand: P(158, 668) }, r: { elbow: P(446, 612), hand: P(440, 650) } },
})
const SHAKE = EXPRESSIONS.shakingOff.body

/** the pose with its spin taken out: the x, y it would have at spin 0 (spinAbout's `base`) */
function unspun(p) {
  const a = (p.spin ?? 0) * Math.PI / 180, s = p.size / 216, dx = 305 - 305, dy = 512 - CANON.feet
  const tx = 305 + dx * Math.cos(a) - dy * Math.sin(a), ty = CANON.feet + dx * Math.sin(a) + dy * Math.cos(a)
  return { x: p.x - (305 - tx) * s, y: p.y - (512 - ty) * s }
}

/** a smooth path through offsets (a cubic spline), u from 0 to 1 */
function along(path, u) {
  const n = path.length, t = clamp(u) * (n - 1), i = Math.min(n - 2, Math.floor(t)), f = t - i
  const q = k => path[clamp(k, 0, n - 1)]
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f ** 3)
  return P(cr(q(i - 1).x, q(i).x, q(i + 1).x, q(i + 2).x), cr(q(i - 1).y, q(i).y, q(i + 1).y, q(i + 2).y))
}


// ---- limbs: a figure posed by where its hands and feet are (design px), for swimming and crawling
const SHOULDER = { l: P(200, 535), r: P(410, 520) }, HIP = { l: P(262, 612), r: P(346, 606) }
const ARM_BONES = [67, 71], LEG_BONES = [90, 80]
/** two-bone reach in the drawing: the middle joint for a chain from `a` that ends on `t` (it stops short rather than stretch);
 *  side (+1 or -1) picks which way the joint bends */
function reach(a, t, [l1, l2], side) {
  let dx = t.x - a.x, dy = t.y - a.y, d = Math.hypot(dx, dy) || 1e-6
  const far = l1 + l2 - 0.5, near = Math.abs(l1 - l2) + 0.5
  if (d > far) { dx *= far / d; dy *= far / d; d = far }
  if (d < near) { dx *= near / d; dy *= near / d; d = near }
  const x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), ux = dx / d, uy = dy / d
  return { elbow: P(a.x + ux * x - uy * h * side, a.y + uy * x + ux * h * side), hand: P(a.x + dx, a.y + dy) }
}
/** where a figure placed at ball centre c, turned `spin`, has its drawing's points (design px), and the way back */
function placement(p, c, spin) {
  const s = p.size / 216, q = spinAbout(p, { x: c.x, y: c.y + (CANON.feet - MIDDLE.y) * s }, spin)
  const a = spin * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a)
  const fwd = d => { const x = d.x - 305, y = d.y - CANON.feet; return P(q.x - 305 * s + s * (305 + x * cs - y * sn), q.y - CANON.feet * s + s * (CANON.feet + x * sn + y * cs)) }
  const back = d => { const x = (d.x - (q.x - 305 * s)) / s - 305, y = (d.y - (q.y - CANON.feet * s)) / s - CANON.feet; return P(305 + x * cs + y * sn, CANON.feet - x * sn + y * cs) }
  return { q, s, fwd, back }
}
/** a target is a point, or { r, deg }: r from the joint's root at deg (0 right, 90 down, y down) */
const aim = (root, t) => (t.deg === undefined ? t : P(root.x + t.r * Math.cos(t.deg * Math.PI / 180), root.y + t.r * Math.sin(t.deg * Math.PI / 180)))
/** a frame's joints in design px: the elbows and hands, the knees and feet */
function frameJoints(f, p) {
  const { fwd, back } = placement(p, f.c, f.spin)
  const out = {}
  for (const [k, side, root, target] of [['l', f.bend.hl ?? 1, SHOULDER.l, f.hl], ['r', f.bend.hr ?? -1, SHOULDER.r, f.hr]]) {
    if (!target) continue
    const r = reach(root, back(aim(fwd(root), target)), ARM_BONES, side)
    out['e' + k] = fwd(r.elbow); out['h' + k] = fwd(r.hand)
  }
  for (const [k, root, target, side] of [['l', HIP.l, f.fl, f.bend.fl ?? 1], ['r', HIP.r, f.fr, f.bend.fr ?? -1]]) {
    if (!target) continue
    const r = reach(root, back(aim(fwd(root), target)), LEG_BONES, side)
    out['k' + k] = fwd(r.elbow); out['f' + k] = fwd(r.hand)
  }
  return out
}
const mixPt = (a, b, u) => (a && b ? lp(a, b, u) : a ?? b)
/** the frames either side of t and how far between them */
function bracket(frames, t) {
  let i = 0
  while (i < frames.length - 2 && frames[i + 1].t <= t) i++
  const a = frames[i], b = frames[Math.min(i + 1, frames.length - 1)]
  return [a, b, b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 1]
}
const norm = f => ({ ...f, bend: f.bend ?? {}, front: f.front ?? {}, spin: f.spin ?? 0, tie: f.tie ?? 0 })

export const OUTDOOR_MOVES = Object.freeze({
  // posed by frames: [{ t, c: the ball's centre, spin, hl, hr: the hands, fl, fr: the feet (all design px, hands and feet are where
  // they touch water or ground), bend: { hl, hr, fl, fr: +1 or -1 }, front: { l, r } arms drawn over the body, tie: degrees }],
  // blended between frames; after the last he stays in it. Hands and feet that do not reach stop short.
  limbs: {
    seconds: o => (Array.isArray(o.frames) && o.frames.length ? o.frames[o.frames.length - 1].t : 0), parts: ['arms', 'legs', 'spin', 'x', 'y', 'armsFront', 'tieTilt', 'grips'],
    problems: o => (Array.isArray(o.frames) && o.frames.length >= 2 && o.frames.every((f, i) => isNum(f.t) && isPoint(f.c) && (i === 0 || f.t >= o.frames[i - 1].t))
      ? [] : ['limbs needs frames: at least two { t (rising), c: {x, y}, spin, hl, hr, fl, fr }']),
    apply(p, u, o, elapsed) {
      const t = clamp(elapsed, 0, o.frames[o.frames.length - 1].t)
      const [fa, fb, w] = bracket(o.frames, t).map((v, i) => (i < 2 ? norm(v) : v))
      const ja = frameJoints(fa, p), jb = frameJoints(fb, p)
      const c = lp(fa.c, fb.c, w), spin = lerp(fa.spin, fb.spin, w)
      const { q, back } = placement(p, c, spin)
      const j = k => back(mixPt(ja[k], jb[k], w))
      const has = k => ja[k] || jb[k]
      const arm = (old, k) => (has('h' + k) ? { ...old, path: null, hook: false, elbow: j('e' + k), hand: j('h' + k) } : old)
      const legOf = (old, k) => { if (!has('f' + k)) return old; const o2 = { ...old, knee: j('k' + k), foot: j('f' + k) }; delete o2.toe; return o2 }
      const front = fa.front
      return { ...q, arms: { l: arm(p.arms.l, 'l'), r: arm(p.arms.r, 'r') }, legs: { l: legOf(p.legs.l, 'l'), r: legOf(p.legs.r, 'r') },
        armsFront: { l: !!front.l, r: !!front.r }, grips: {}, tieTilt: r2(lerp(fa.tie, fb.tie, w)),
        ...(isNum(o.handScale) ? { handScale: o.handScale } : {}), ...(isNum(o.footScale) ? { footScale: o.footScale } : {}) }
    },
  },

  // asleep or waiting, but alive: a slow breath (the body rises and falls `breathe` design px every `period` s) and a foot wiggle
  // (the feet's toes tip `wiggle` drawing units every `wigglePeriod` s, the two a half beat apart)
  idle: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['y', 'legs'], problems: needsSeconds,
    apply(p, u, o, elapsed) {
      const br = o.breathe ?? 3, per = o.period ?? 3.2, wg = o.wiggle ?? 6, wp = o.wigglePeriod ?? 1.1
      const sec = isNum(o.seconds) ? o.seconds : 0, env = Math.max(0, Math.min(1, elapsed / 0.4, (sec - elapsed) / 0.4)) // eases in and out so it ends where it began
      const wave = env * Math.sin(elapsed * 2 * Math.PI / per), wig = side => env * Math.max(0, Math.sin(elapsed * 2 * Math.PI / wp + (side === 'r' ? Math.PI : 0)))
      const leg = (l, side) => ({ ...l, foot: P(l.foot.x, l.foot.y - wg * wig(side)) })
      return { ...p, y: p.y + br * wave, legs: { l: leg(p.legs.l, 'l'), r: leg(p.legs.r, 'r') } }
    },
  },

  // drifting: his x, y move along `path` (offsets in design px from where he starts, evenly spaced through the move);
  // the lieBack bob and sway ride on top of it. After it he stays at the path's end
  glide: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x', 'y'],
    problems: o => [...needsSeconds(o), ...(Array.isArray(o.path) && o.path.length >= 2 && o.path.every(isPoint) ? [] : ['glide needs a path of at least two {x, y} offsets'])],
    apply(p, u, o) {
      const d = along(o.path, clamp(u))
      return { ...p, x: p.x + d.x, y: p.y + d.y }
    },
  },
  // slide along the ground by dx design px (the walk's travel: stroll itself stays put), at a steady pace
  slide: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0), parts: ['x'],
    problems: o => [...needsSeconds(o), ...(isNum(o.dx) ? [] : ['slide needs dx (design px)'])],
    apply: (p, u, o) => ({ ...p, x: p.x + o.dx * (o.ease === 'smooth' ? smooth(clamp(u)) : clamp(u)) }),
  },
  // up (or down) from whatever he is doing to standing (to: 'stand', default) or sitting on the ground, legs out to the right
  // (to: 'sit'), the feet (or the seat) landing at design (x, y) when it is done: for 'stand' y is the feet's, for 'sit' it
  // is the ground under him. The arms drop to hang (on the ground beside him sitting); hands: 'head' puts them behind the
  // head instead (reclining, ref-11), and lean is the degrees he tips (sitting: -4 by default; -10 reclined)
  standUp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['arms', 'legs', 'spin', 'x', 'y', 'armsFront', 'tieTilt', 'grips'],
    problems: o => [
      ...(isNum(o.x) && isNum(o.y) ? [] : ['standUp needs x and y (design px)']),
      ...(o.to === undefined || o.to === 'stand' || o.to === 'sit' ? [] : ['standUp to is stand or sit']),
      ...(o.hands === undefined || o.hands === 'head' ? [] : ['standUp hands is "head" (or left out)']),
    ],
    apply(p, u, o) {
      const e = smooth(clamp(u)), sit = o.to === 'sit', s = p.size / 216
      const arms = o.hands === 'head' ? POSES.FLOAT.arms : sit ? SIT.arms : HANG
      // spread (drawing units) lets the legs fall away down and right, for a view from above where there is no ground line
      const sp = sit && isNum(o.spread) ? o.spread : 0
      const legs = sit ? { l: { ...SIT.legs.l, knee: P(SIT.legs.l.knee.x, SIT.legs.l.knee.y + sp * 0.5), foot: P(SIT.legs.l.foot.x, SIT.legs.l.foot.y + sp) }, r: { ...SIT.legs.r, knee: P(SIT.legs.r.knee.x, SIT.legs.r.knee.y + sp * 0.5), foot: P(SIT.legs.r.foot.x, SIT.legs.r.foot.y + sp * 0.8) } } : STAND
      const tipped = sit ? (o.lean ?? -4) : 0
      const target = { x: o.x, y: sit ? o.y + (CANON.feet - SIT_BOTTOM) * s : o.y }
      const b0 = unspun(p)
      const base = { x: lerp(b0.x, target.x, e), y: lerp(b0.y, target.y, e) }
      const q = spinAbout(p, base, lerp(p.spin ?? 0, tipped, e))
      const out = {
        ...q, armsFront: {}, grips: {}, tieTilt: r2(lerp(p.tieTilt ?? 0, 0, e)),
        arms: { l: armTo(p.arms.l, arms.l, e), r: armTo(p.arms.r, arms.r, e) },
        legs: { l: legTo(p.legs.l, legs.l, e), r: legTo(p.legs.r, legs.r, e) },
      }
      if (sit) { if (e > 0.5) { out.legs.l.toe = legs.l.toe; out.legs.r.toe = legs.r.toe } } else { delete out.legs.l.toe; delete out.legs.r.toe }
      return out
    },
  },
  // the wet-dog shake: the hands up and out, the legs apart, the body twisting `amp` degrees (default 9) to one side and
  // the other on every step, the tie flailing; the sheet's water lines show while it lasts. After it, the pose before it
  shake: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1.5), parts: ['arms', 'legs', 'spin', 'x', 'y', 'tieTilt', 'props', 'armsFront', 'grips'],
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const env = Math.sin(Math.PI * clamp(u)) ** 0.5
      const k = Math.floor(elapsed * STEP + 1e-6), j = k % 2 ? 1 : -1
      const up = SHAKE.arms, wob = j * 14 * env
      const arms = {
        l: armTo(p.arms.l, { elbow: P(up.l.elbow.x, up.l.elbow.y + wob), hand: P(up.l.hand.x - j * 8 * env, up.l.hand.y + wob) }, env),
        r: armTo(p.arms.r, { elbow: P(up.r.elbow.x, up.r.elbow.y - wob), hand: P(up.r.hand.x + j * 8 * env, up.r.hand.y - wob) }, env),
      }
      const legs = { l: legTo(p.legs.l, SHAKE.legs.l, env), r: legTo(p.legs.r, SHAKE.legs.r, env) }
      const q = spinAbout(p, { x: p.x + j * (o.jitter ?? 9) * env * p.size / 216, y: p.y }, j * (o.amp ?? 9) * env)
      return { ...q, arms, legs, armsFront: {}, grips: {}, tieTilt: r2(-j * (o.flail ?? 32) * env), props: { ...p.props, ...SHAKE.props } }
    },
  },
  // from walking side on back to facing us: the turn, lean and lift ease out, the legs to standing, the arms to hang
  turnFront: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['turn', 'facing', 'lean', 'lift', 'legs', 'arms', 'tieTilt', 'pupils'],
    apply(p, u) {
      const e = smooth(clamp(u))
      return { ...p, turn: lerp(p.turn ?? 0, 0, e), lean: lerp(p.lean ?? 0, 0, e), lift: lerp(p.lift ?? 0, 0, e), tieTilt: r2(lerp(p.tieTilt ?? 0, 0, e)),
        legs: { l: legTo(p.legs.l, STAND.l, e), r: legTo(p.legs.r, STAND.r, e) },
        arms: { l: armTo(p.arms.l, HANG.l, e), r: armTo(p.arms.r, HANG.r, e) } }
    },
  },
  // patting himself over: each hand taps the body in turn (`at` points in the drawing, the chest and the belly by default)
  pat: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 1), parts: ['arms', 'armsFront', 'grips'],
    problems: needsSeconds,
    apply(p, u, o, elapsed) {
      if (u >= 1) return p
      const k = Math.floor(elapsed * STEP / 2 + 1e-6), env = Math.sin(Math.PI * clamp(u)) ** 0.4
      const tap = k % 2 ? 1 : 0
      const l = { elbow: P(176, 590), hand: P(268, 572 + tap * 6) }, r = { elbow: P(438, 600), hand: P(344, 596 - (1 - tap) * 6) }
      return { ...p, armsFront: { l: true, r: true }, arms: { l: armTo(p.arms.l, l, env), r: armTo(p.arms.r, r, env) } }
    },
  },
})
