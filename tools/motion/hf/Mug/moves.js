// The Mug's moves (sheets/moves.png and sheets/expressions.png, owner-approved 2026-12-03). Each: { seconds(a),
// parts, problems?(a), apply(pose, u, a, t, { step }) } with u from 0 to 1 over the move and t the (stepped) seconds
// since it started. poseAt applies them in start order; a finished move leaves its last pose (u = 1).
// Plain ES module, bundled into the page.
import { EXPRESSIONS } from './expressions.js'
import { CANON } from './parts.mjs'
import { withExpression } from './pose.js'

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
/** 0 at the ends, up to 1 by `a`, held to `b`, back to 0 at the end: the shape of a move that returns to rest */
const env = (u, a, b) => (u <= 0 || u >= 1 ? 0 : u < a ? u / a : u < b ? 1 : (1 - u) / (1 - b))
const addMark = (pose, m) => (pose.extraMarks.includes(m) ? pose : { ...pose, extraMarks: [...pose.extraMarks, m] })
const withMug = (pose, o) => ({ ...pose, mugAt: { ...pose.mugAt, ...o } })
const heavier = (lids, by) => ({ l: isNum(lids.l) ? Math.round(lids.l + by) : lids.l, r: isNum(lids.r) ? Math.round(lids.r + by) : lids.r })

// the walk's four poses, a quarter second each (moves sheet: contact, passing, contact, passing), drawing units
const CYCLE = [
  { l: { knee: { x: 150, y: 850 }, foot: { x: 120, y: 975 } }, r: { knee: { x: 310, y: 850 }, foot: { x: 360, y: 975 } }, front: 'l', bob: 0 },
  { l: { knee: { x: 190, y: 850 }, foot: { x: 196, y: 975 } }, r: { knee: { x: 330, y: 850 }, foot: { x: 318, y: 935 } }, front: 'l', bob: -10 },
  { l: { knee: { x: 150, y: 850 }, foot: { x: 120, y: 975 } }, r: { knee: { x: 310, y: 850 }, foot: { x: 360, y: 975 } }, front: 'r', bob: 0 },
  { l: { knee: { x: 160, y: 850 }, foot: { x: 170, y: 935 } }, r: { knee: { x: 300, y: 850 }, foot: { x: 300, y: 975 } }, front: 'r', bob: -10 },
]
/** a walk pose turned to face left: mirrored about the point between the feet, the legs swapped */
const mirrorX = p => ({ x: 2 * CANON.feetX - p.x, y: p.y })
const facingLeft = c => ({ l: { knee: mirrorX(c.r.knee), foot: mirrorX(c.r.foot) }, r: { knee: mirrorX(c.l.knee), foot: mirrorX(c.l.foot) }, front: c.front === 'l' ? 'r' : 'l', dir: -1 })

export const MOVES = {
  blink: {
    seconds: a => a.seconds ?? 0.15, parts: ['lids'],
    apply: (pose, u) => (u > 0 && u < 1 ? { ...pose, lids: { l: 'closed', r: 'closed' } } : pose),
  },
  lookAt: {
    seconds: () => 0.2, parts: ['pupils'],
    problems: a => (isNum(a.x) && isNum(a.y) ? [] : ['lookAt needs x and y (the design point he looks at)']),
    apply: (pose, u, a) => {
      const s = pose.size / CANON.height, eyeY = pose.y - (CANON.feet - CANON.eyes.l.cy) * s
      // from the last look toward this one: a new look replaces it, and a point in front brings the pupils back
      const to = { dx: clamp((a.x - pose.x) / 60, -10, 10), dy: clamp((a.y - eyeY) / 60, -6, 6) }, from = pose.look
      return { ...pose, look: { dx: from.dx + (to.dx - from.dx) * u, dy: from.dy + (to.dy - from.dy) * u } }
    },
  },
  setExpression: {
    seconds: () => 0, parts: ['face'],
    problems: a => (EXPRESSIONS[a.name] ? [] : [`unknown expression "${a.name}" (known: ${Object.keys(EXPRESSIONS).join(', ')})`]),
    apply: (pose, u, a) => withExpression(pose, a.name),
  },
  sip: {
    seconds: a => a.seconds ?? 1.6, parts: ['mug', 'lids'],
    apply: (pose, u) => {
      const e = env(u, 0.2, 0.8)
      if (e <= 0) return pose
      const p = withMug(pose, { dy: -18 * e })
      return e >= 0.5 ? { ...p, mugState: 'tip', lids: { l: 'closed', r: 'closed' } } : p
    },
  },
  lowerMug: {
    seconds: () => 0.4, parts: ['mug'],
    // already down: nothing to do (the pose passed in is the state before this move)
    apply: (pose, u) => (pose.mugState === 'lowered' ? pose : u >= 1 ? { ...pose, mugState: 'lowered' }
      : u < 0.5 ? withMug(pose, { dy: pose.mugAt.dy + 100 * u })
        : withMug({ ...pose, mugState: 'lowered' }, { dy: pose.mugAt.dy - 120 * (1 - u) })),
  },
  raiseMug: {
    seconds: () => 0.4, parts: ['mug'],
    apply: (pose, u) => (pose.mugState === 'up' ? pose : u >= 1 ? { ...pose, mugState: 'up' }
      : u < 0.5 ? withMug(pose, { dy: pose.mugAt.dy - 100 * u })
        : withMug({ ...pose, mugState: 'up' }, { dy: pose.mugAt.dy + 120 * (1 - u) })),
  },
  sigh: {
    seconds: () => 1.2, parts: ['shoulders', 'lids', 'marks'],
    apply: (pose, u) => {
      const e = env(u, 0.25, 0.7)
      if (e <= 0) return pose
      const p = { ...pose, shoulders: pose.shoulders + 14 * e, lids: heavier(pose.lids, 8 * e) }
      return e > 0.5 ? addMark(p, 'sigh') : p
    },
  },
  eyeRoll: {
    seconds: () => 0.8, parts: ['pupils'],
    apply: (pose, u) => {
      if (u <= 0 || u >= 1) return pose
      const dx = 12 * Math.cos(Math.PI * u), dy = -14 * Math.sin(Math.PI * u)
      const roll = p => ({ dx: p.dx + dx, dy: p.dy + dy })
      return { ...pose, pupils: { l: roll(pose.pupils.l), r: roll(pose.pupils.r) } }
    },
  },
  shrug: {
    seconds: () => 0.9, parts: ['shoulders', 'lift', 'brows', 'marks'],
    apply: (pose, u) => {
      const e = env(u, 0.25, 0.7)
      if (e <= 0) return pose
      const p = { ...pose, shoulders: pose.shoulders - 28 * e, lift: pose.lift + 16 * e, browLift: pose.browLift - 14 * e }
      return e > 0.5 ? addMark(p, 'shrug') : p
    },
  },
  walkTo: {
    seconds: a => a.seconds, parts: ['x', 'legs', 'bob'],
    problems: a => (isNum(a.x) && isNum(a.seconds) && a.seconds > 0 ? [] : ['walkTo needs x (design px) and seconds above 0']),
    apply: (pose, u, a, t) => {
      const x0 = pose.x, x = x0 + (a.x - x0) * u
      if (u >= 1) return { ...pose, x }
      const c = CYCLE[Math.floor(t * 4 + 1e-6) % CYCLE.length]
      const legs = a.x < x0 ? facingLeft(c) : { l: c.l, r: c.r, front: c.front, dir: 1 }
      return { ...pose, x, legs, bob: c.bob }
    },
  },
  talk: {
    seconds: a => a.seconds, parts: ['mug', 'brows', 'steam'],
    problems: a => {
      if (!(isNum(a.seconds) && a.seconds > 0)) return ['talk needs seconds above 0']
      if (!Array.isArray(a.beats) || !a.beats.every(isNum)) return ['talk needs beats: a list of seconds from its start (the stressed words)']
      return a.beats.filter(b => b < 0 || b > a.seconds).map(b => `beat ${b} s is after the talk's ${a.seconds} s (or before its start)`)
    },
    apply: (pose, u, a, t, { step = 12 } = {}) => {
      if (u >= 1) return pose
      // the beat lands on the pose step that holds it
      const hit = a.beats.map(b => t - (Math.floor((a.at + b) * step + 1e-6) / step - a.at)).find(l => l >= 0 && l < 0.25)
      if (hit === undefined) return pose
      const k = hit < 1 / 12 ? 1 : hit < 2 / 12 ? 0.6 : 0.3
      const p = { ...pose, browLift: pose.browLift - 10 * k, steam: { ...pose.steam, puff: k } }
      return pose.mugBusy ? p : withMug(p, { dy: pose.mugAt.dy - 8 * k })
    },
  },
}
