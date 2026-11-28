// Dot's moves for scenes 13-15 (the realization, back home and the ending, 2026-11-27), spread into MOVES by moves.js.
// Same shape as moves.js: { seconds(options), parts, problems?(options), apply(pose, u, options, elapsed) }.
import { browsAt } from './expressions.js'
import { CANON } from './parts.mjs'

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const P = (x, y) => ({ x, y })
const lerp = (a, b, u) => a + (b - a) * u
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = u => u * u * (3 - 2 * u)
const lp = (p, q, u) => P(lerp(p.x, q.x, u), lerp(p.y, q.y, u))
const toDrawing = (pose, x, y) => { const s = pose.size / 216; return P((x - pose.x) / s + 305, (y - pose.y) / s + CANON.feet) }
// a world foot point -> a leg (hip, knee, foot): the bones keep their length, the knee bends out to his side
function legTo(side, p, at, foot) {
  const g = CANON.legs[side], hip = g.from, a = Math.hypot(g.bend.x - hip.x, g.bend.y - hip.y), b = Math.hypot(g.to.x - g.bend.x, g.to.y - g.bend.y)
  let f = toDrawing(at, foot.x, foot.y)
  const dx = f.x - hip.x, dy = f.y - hip.y, dist = Math.hypot(dx, dy), reach = a + b - 0.01
  if (dist > reach) f = P(hip.x + dx / dist * reach, hip.y + dy / dist * reach)
  const n = Math.max(Math.min(Math.hypot(f.x - hip.x, f.y - hip.y), reach), Math.abs(a - b) + 0.01)
  const along = (a * a - b * b + n * n) / (2 * n), off = Math.sqrt(Math.max(0, a * a - along * along))
  const ux = (f.x - hip.x) / n, uy = (f.y - hip.y) / n, out = side === 'l' ? -1 : 1
  let nx = -uy, ny = ux
  if (nx * out < 0) { nx = -nx; ny = -ny }
  return { knee: P(hip.x + ux * along + nx * off, hip.y + uy * along + ny * off), foot: f }
}
// a world hand point -> an arm from the shoulder, the elbow bent out and down
function armTo(side, at, hw) {
  const hand = toDrawing(at, hw.x, hw.y), sh = CANON.arms[side].from
  const mid = lp(sh, hand, 0.5), dx = hand.x - sh.x, dy = hand.y - sh.y, len = Math.hypot(dx, dy) || 1
  let nx = -dy / len, ny = dx / len
  if (ny < 0) { nx = -nx; ny = -ny }
  const bend = Math.max(12, 60 - len * 0.25)
  return { elbow: P(mid.x + nx * bend, mid.y + ny * bend), hand }
}
// a point along a list of [u, point] keys, eased between them
function along(keys, u) {
  if (u <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) if (u <= keys[i][0]) return lp(keys[i - 1][1], keys[i][1], smooth((u - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
  return keys[keys.length - 1][1]
}

// the arms straight down inside the body's width, and the normal hang (outdoor-moves' HANG)
const TUCK = { l: { elbow: P(203, 595), hand: P(205, 665) }, r: { elbow: P(408, 590), hand: P(406, 662) } }
const FREE = { l: { elbow: P(150, 590), hand: P(146, 670) }, r: { elbow: P(452, 590), hand: P(446, 668) } }
export const HOME_MOVES = Object.freeze({
  // a burp (scene 14b, after the cold coffee, owner note 2026-11-28): the body jolts up fast and drops back, the mouth an
  // "oh" while it lasts; `seconds` default 0.5. After it the lift and the mouth are as they were
  burp: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['lift', 'mouth'],
    problems: o => (o.seconds === undefined || (isNum(o.seconds) && o.seconds > 0) ? [] : ['burp seconds is above 0']),
    apply(p, u) {
      if (u >= 1) return p
      const k = u < 0.2 ? smooth(u / 0.2) : 1 - smooth((u - 0.2) / 0.8)
      return { ...p, lift: (p.lift ?? 0) - 10 * k, mouth: u < 0.7 ? 'oh' : p.mouth }
    },
  },
  // the eyes widen a little (scene 13, "Coffee."): the lids go up, both eyes a few units bigger, the brows lift; the
  // pupils stay where they were (`mouth` sets one too). It stays until a face move sets another. `by` is the growth (default 5 units)
  eyesWiden: {
    seconds: () => 0, parts: ['lids', 'radii', 'brows'],
    problems: o => [...(o.by === undefined || (isNum(o.by) && o.by > 0 && o.by <= 12) ? [] : ['eyesWiden by is a growth in drawing units, above 0 up to 12']), ...(o.mouth === undefined || typeof o.mouth === 'string' ? [] : ['eyesWiden mouth is a mouth name'])],
    apply(p, u, o) {
      const by = o.by ?? 5
      return { ...p, lids: { l: null, r: null }, radii: { l: p.radii.l + by, r: p.radii.r + by }, brows: browsAt(-5, -5), ...(o.mouth ? { mouth: o.mouth } : {}) }
    },
  },
  // the eyes narrow (scene 14, "Nope."): the lids come down to half the eye (a hard look), which tilt in, and the mouth
  // goes flat. It stays. The lids slide down over `seconds` (default 0.5) in whole steps
  eyesNarrow: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['lids', 'brows', 'browTilt', 'mouth'],
    problems: o => (o.seconds === undefined || (isNum(o.seconds) && o.seconds > 0) ? [] : ['eyesNarrow seconds must be above 0']),
    apply(p, u) {
      const k = Math.min(1, Math.max(0, u)), narrow = s => CANON.eyes[s].cy + p.radii[s] * 0.15
      const lid = s => { const open = p.lids[s]; const from = open === null || open === undefined ? CANON.eyes[s].cy - p.radii[s] : open; return from + (narrow(s) - from) * k }
      return { ...p, lids: { l: lid('l'), r: lid('r') }, brows: browsAt(6 * k, 6 * k), browTilt: { l: 8 * k, r: 8 * k }, mouth: k > 0.5 ? 'flat' : p.mouth }
    },
  },
  // through a narrow door (scene 14): both arms hang straight down from the shoulders, inside the width of the body, so
  // nothing sticks out past a door frame. Instant; it stays until another arm move
  tuckArms: {
    seconds: () => 0, parts: ['arms', 'armsFront', 'grips'],
    apply: p => ({ ...p, arms: { l: { ...p.arms.l, path: null, hook: false, ...TUCK.l }, r: { ...p.arms.r, path: null, hook: false, ...TUCK.r } } }),
  },
  // and out again: the arms ease from where they are to the normal hang over `seconds` (default 0.5), in whole steps
  freeArms: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 0.5), parts: ['arms'],
    problems: o => (o.seconds === undefined || (isNum(o.seconds) && o.seconds > 0) ? [] : ['freeArms seconds must be above 0']),
    apply(p, u) {
      const e = smooth(clamp(u)), arm = (side, t) => ({ ...p.arms[side], path: null, hook: false, elbow: lp(p.arms[side].elbow, t.elbow, e), hand: lp(p.arms[side].hand, t.hand, e) })
      return { ...p, arms: { l: arm('l', FREE.l), r: arm('r', FREE.r) } }
    },
  },
  // thinking (scene 13): one glove comes up from his side to his chin (the elbow out and down), stays there while he thinks,
  // a fingertip tapping now and then, then drops back to hang. `side` is 'r' (default, the screen-right arm) or 'l';
  // `seconds` is the whole move (default 2.4), the arm takes `up` (default 0.55) to rise and 0.5 to drop
  thinkChin: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 2.4), parts: ['arms', 'armsFront'],
    problems: o => [...(o.side === undefined || o.side === 'l' || o.side === 'r' ? [] : ['thinkChin side is "r" or "l"']), ...(o.seconds === undefined || (isNum(o.seconds) && o.seconds > 1.2) ? [] : ['thinkChin seconds must be above 1.2 (it rises, holds and drops)'])],
    apply(p, u, o, elapsed) {
      const side = o.side === 'l' ? 'l' : 'r', total = isNum(o.seconds) ? o.seconds : 2.4, up = o.up ?? 0.55, down = 0.5
      if (u >= 1) return p
      const e = elapsed < up ? smooth(elapsed / up) : elapsed > total - down ? smooth((total - elapsed) / down) : 1
      const g = CANON.arms[side], sx = side === 'r' ? 1 : -1
      // the chin: just below the mouth, on his own side; a fingertip tap every 0.6 s while it is held
      const tap = e === 1 ? Math.max(0, Math.sin((elapsed - up) / 0.6 * 2 * Math.PI)) ** 4 * 4 : 0
      const hand = P(305 + sx * 52, 592 - tap), sh = g.from
      const mid = lp(sh, hand, 0.5), dx = hand.x - sh.x, dy = hand.y - sh.y, len = Math.hypot(dx, dy) || 1
      let nx = -dy / len, ny = dx / len
      if (nx * sx < 0) { nx = -nx; ny = -ny }
      const elbow = P(mid.x + nx * 40, mid.y + ny * 40)
      const cur = p.arms[side]
      return { ...p, arms: { ...p.arms, [side]: { ...cur, path: null, hook: false, elbow: lp(cur.elbow, elbow, e), hand: lp(cur.hand, hand, e) } }, armsFront: { ...p.armsFront, [side]: true } }
    },
  },
  // climbing into bed from its left side (scene 15, owner rule 2026-11-27: every move is done by the limbs). The hands
  // take the bed's edge, the near foot goes up on it, the body leans in and rises with the feet planted, the far foot
  // follows, then he crawls hand over hand and knee after knee along the blanket to `to` (where he sits up in the bed).
  // `edge` {x, y} is where the hands grip the side of the bed; `to` {x, y} is where he ends, over the bed.
  climbOnto: {
    seconds: o => (isNum(o.seconds) ? o.seconds : 2.4), parts: ['x', 'y', 'legs', 'arms', 'armsFront', 'grips', 'lean', 'turn'],
    problems: o => ['edge', 'to'].flatMap(k => (isNum(o[k]?.x) && isNum(o[k]?.y) ? [] : [`climbOnto needs ${k} { x, y } (a design point)`])),
    apply(p, u, o) {
      const e = o.edge, to = o.to, s = p.size / 216, crawl0 = 0.55
      // the body (the point between his feet): leans in, rises up the side, over the edge, then crawls to `to` with a bob
      const base = along([[0, P(p.x, p.y)], [0.14, P(lerp(p.x, e.x, 0.3), p.y)], [0.36, P(e.x - 110, p.y - 70)], [crawl0, P(e.x + 20, e.y + 70)], [1, P(to.x, to.y)]], u)
      const cyc = clamp((u - crawl0) / (1 - crawl0)) * 4, half = Math.floor(Math.min(cyc, 3.999)), f = cyc - half
      const bob = u > crawl0 && u < 1 ? Math.sin(Math.PI * f) * 14 * s : 0
      const at = { ...p, x: base.x, y: base.y - bob }
      const lean = u < 0.36 ? lerp(0, 12, smooth(u / 0.36)) : u < crawl0 ? 12 : lerp(12, 0, smooth((u - crawl0) / (1 - crawl0))) + (half % 2 ? 3 : -3) * Math.sin(Math.PI * f)
      // the feet: the near one (r) up on the edge by 0.4, the far one (l) by 0.62, then they drag behind in the bed
      const up = (a, b, w) => Math.sin(Math.PI * clamp((u - a) / (b - a))) * w * s
      const stand = side => ({ x: p.x + (CANON.legs[side].to.x - 305) * s, y: p.y })
      const f1 = P(e.x - 20, e.y + 120), f2 = P(e.x + 10, e.y + 150)
      const lift = (from, to2, a, b, w) => { const k = smooth(clamp((u - a) / (b - a))); return P(lerp(from.x, to2.x, k), lerp(from.y, to2.y, k) - (k > 0 && k < 1 ? up(a, b, w) : 0)) }
      let fr = lift(stand('r'), f1, 0.14, 0.4, 70), fl = lift(stand('l'), f2, 0.38, 0.62, 70)
      if (u > crawl0) { fr = P(base.x + 40 * s, base.y); fl = P(base.x - 60 * s, base.y) }
      const legs = { l: legTo('l', p, at, fl), r: legTo('r', p, at, fr) }
      // the hands: both take the edge (by 0.2), hold it while he climbs, then pass over the blanket one after the other
      const reachK = smooth(clamp(u / 0.2))
      const hand0 = side => ({ x: p.x + (CANON.arms[side].to.x - 305) * s, y: p.y - (CANON.feet - CANON.arms[side].to.y) * s })
      const edgeH = side => P(e.x + (side === 'l' ? -30 : 30), e.y - (side === 'l' ? 0 : 10))
      let hl, hr
      if (u < crawl0) { hl = lp(hand0('l'), edgeH('l'), reachK); hr = lp(hand0('r'), edgeH('r'), reachK) }
      else {
        const step = k => lerp(e.x, to.x + 110, k / 4), hy = e.y - 20
        const place = (k, w) => P(lerp(step(k - 1), step(k), smooth(w)), hy - Math.sin(Math.PI * w) * 40 * s)
        // hand r moves in cycle halves 0 and 2, hand l in 1 and 3
        const hand = (mine, prevK) => (half === mine || half === mine + 2) ? place(half + 1, f) : place(half + (half > mine ? 1 : 0), 1)
        hr = half % 2 === 0 ? place(half + 1, f) : place(half, 1)
        hl = half % 2 === 1 ? place(half + 1, f) : place(Math.max(1, half), 1)
        void hand
      }
      const arms = { l: { ...p.arms.l, path: null, hook: false, ...armTo('l', at, hl) }, r: { ...p.arms.r, path: null, hook: false, ...armTo('r', at, hr) } }
      return { ...p, x: at.x, y: at.y, legs, arms, lean: (p.lean ?? 0) + lean, turn: 0, grips: { ...p.grips, l: 'flat', r: 'flat' }, armsFront: { l: true, r: true } }
    },
  },
})
