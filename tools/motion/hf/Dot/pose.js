// Dot's pose at a time: a pure function of the Dot's props (position, size, expression, timed actions) and the seek
// time, stepped to `step` fps, so a frame rendered alone and the same frame in an in-order render draw the same Dot.
// Plain ES module, bundled into the page (vendor/dot.js) and imported by the tests.
import { CANON } from './parts.mjs'
import { EXPRESSIONS, holdItem, withBody, withFace } from './expressions.js'
import { MOVES } from './moves.js'

/** The time a pose is drawn at: `t` stepped down to the last step boundary. */
export const stepped = (t, step) => Math.floor(t * step + 1e-6) / step

// 16 turbulence seeds for the line boil, picked so no two neighbours are equal. The boil is subtle (owner notes
// 2026-11-25): it changes BOIL_RATE times a second by default (the boilRate prop), at half the canonical wobble.
const BOIL = Object.freeze([7, 23, 11, 31, 5, 19, 29, 13, 3, 37, 17, 41, 2, 43, 47, 53])
export const BOIL_RATE = 8

/** The pose before any action: the canonical figure with the Dot's starting expression, where the shot puts it. */
export function basePose(dot) {
  const name = EXPRESSIONS[dot.expression] ? dot.expression : 'neutral'
  const { arms, legs } = CANON
  const pose = withBody(withFace({
    x: dot.x, y: dot.y, size: dot.size,
    arms: {
      l: { path: null, elbow: { ...arms.l.bend }, hand: { ...arms.l.to }, hook: true },
      r: { path: null, elbow: { ...arms.r.bend }, hand: { ...arms.r.to }, hook: false },
    },
    legs: { l: { knee: { ...legs.l.bend }, foot: { ...legs.l.to } }, r: { knee: { ...legs.r.bend }, foot: { ...legs.r.to } } },
    /** how far body, face and tie sit above (negative) or below the canonical place, in drawing units */
    lift: 0,
    /** how far body, face and tie lean right (positive) or left, in degrees about the body's foot (a walk's lean) */
    lean: 0,
    /** 0 drawn from the front, 1 the side view (walking); facing 1 right, -1 left */
    turn: 0, facing: 1,
    /** front: drawn over the face (the sip) instead of behind the body */
    mug: { visible: true, held: true, dx: 0, dy: 0, rot: 0, steam: true, front: false },
    /** extra ink strokes an expression's sheet pose draws (the shocked mug's motion lines) */
    extras: '',
    melt: 0,
    boil: BOIL[0],
    holding: 'mug',
    /** the tie is worn unless the Dot starts without it (tie: false) */
    tie: dot.tie !== false,
    /** front, rear or edge (paper thin), and the props a sheet pose draws in front; set by withBody */
    view: 'front', props: { fill: '', ink: '', line: '' }, sheetLegs: false,
    /** hands with fingers (glove or lines; left out: the hook), their line weight, and what each hand does */
    hands: dot.hands ?? null, line: dot.line ?? 1, grips: {},
    /** the remote is a picture (the remote prop), drawn along the forearm in place of the drawn one */
    remotePic: !!dot.remote,
    /** drawn as a mirror reflection of another Dot (a move that shows differently to us than in the glass checks this) */
    reflected: !!dot.reflection,
  }, name), name)
  return dot.holding && dot.holding !== 'mug' ? withBody(holdItem(pose, dot.holding), name) : pose
}

/** The pose of `dot` at seek time `t`, stepped to `step` fps; the boil changes `boilRate` times a second. */
export function poseAt(dot, t, step = 12, { boilRate = BOIL_RATE } = {}) {
  // a TV Dot runs its delay behind its Dot
  const ts = stepped(Math.max(0, t - (dot.reflection?.delay ?? 0)), step)
  let pose = basePose(dot)
  const acts = (dot.actions ?? []).map((a, i) => ({ a, i })).sort((p, q) => p.a.at - q.a.at || p.i - q.i)
  for (const { a } of acts) {
    const move = MOVES[a.do]
    if (!move || ts < a.at) continue
    const len = move.seconds(a)
    const u = len > 0 ? Math.min(1, (ts - a.at) / len) : 1
    pose = move.apply(pose, u, a, ts - a.at)
  }
  // a lip-synced line keeps the mouth to its end, over any face change that starts during it (owner note 2026-11-28)
  for (const { a } of acts) {
    if (a.do !== 'talk' || !a.mouths || ts < a.at || ts >= a.at + MOVES.talk.seconds(a)) continue
    pose = { ...pose, mouth: MOVES.talk.apply(pose, (ts - a.at) / MOVES.talk.seconds(a), a, ts - a.at).mouth }
  }
  // the boil counts in its own rate, read at the stepped time, so it only changes on a step
  pose.boil = BOIL[Math.floor(ts * boilRate + 1e-6) % BOIL.length]
  // river mud: from the start (mud: true) or from the time given (mud: seconds, the plunge)
  pose.mud = dot.mud === true || (typeof dot.mud === 'number' && ts >= dot.mud)
  // a reflection shows the side its Dot hides: his back to us, the mirror shows his face
  const r = dot.reflection
  if (r?.tv) {
    // a Dot on a TV: the side its Dot shows, not flipped, every move scaled from where its Dot starts
    const k = r.size / dot.size
    Object.assign(pose, { x: r.x + (pose.x - dot.x) * k, y: r.y + (pose.y - dot.y) * k, size: pose.size * k, mirror: false,
      hidden: r.show ? !r.show.some(w => stepped(t, step) >= w.at - 1e-6 && stepped(t, step) < w.until - 1e-6) : false })
    return r.srcBehind || pose.away === true ? fromBehind(pose) : pose
  }
  const away = r ? !(r.srcBehind || pose.away) : dot.from === 'behind' || pose.away === true
  // walking, it is not flipped, so it faces the way it goes (owner note 2026-11-26)
  if (r) Object.assign(pose, { x: pose.x + r.dx, y: r.y, size: r.size, mirror: !(pose.turn > 0) })
  return away ? fromBehind(pose) : pose
}

const flipX = pt => ({ ...pt, x: 610 - pt.x })
const flipArm = a => ({ ...a, path: null, hook: false, elbow: flipX(a.elbow), hand: flipX(a.hand) })
/** The same pose seen from the back: the face, tie and props hidden (props on top of the head, the comb, stay, mirrored
 *  with the arms), the left and right limbs swapped over and mirrored. */
function fromBehind(p) {
  const keep = p.propsBehind === true
  const leg = g => ({ ...g, knee: flipX(g.knee), foot: flipX(g.foot), ...(g.hip && { hip: flipX(g.hip) }), ...(g.toe && { toe: { ...g.toe, x: -g.toe.x } }) })
  return {
    ...p, view: 'rear', props: keep ? p.props : { fill: '', ink: '', line: '' }, propsMirror: keep,
    propsShift: keep && p.propsShift ? { dx: -p.propsShift.dx, dy: p.propsShift.dy } : null, extras: '', marks: '', lean: -(p.lean ?? 0), armsFront: {},
    arms: { l: flipArm(p.arms.r), r: flipArm(p.arms.l) },
    legs: { l: leg(p.legs.r), r: leg(p.legs.l) },
    mug: { ...p.mug, visible: false },
  }
}

/** The Dot a reflection draws: its Dot's props and actions; poseAt places it where the mirror shows it, mirrored. */
export function reflectionOf(dots, d) {
  const src = dots.find(x => x.id === d.reflect.of)
  // it walks with its Dot along the wall, reflect.x - its Dot's x to the side (x left out: right behind it)
  const r = d.reflect
  if (r.mirror === false) return { ...src, id: d.id, from: undefined, reflection: { tv: true, x: r.x ?? src.x, y: r.y, size: r.size ?? src.size, delay: r.delay ?? 0, show: r.show ?? null, srcBehind: src.from === 'behind' } }
  return { ...src, id: d.id, from: undefined, reflection: { dx: (r.x ?? src.x) - src.x, y: r.y, size: r.size ?? src.size, srcBehind: src.from === 'behind' } }
}

const EASES = { out: u => 1 - (1 - u) ** 3, in: u => u ** 3, inOut: u => u * u * (3 - 2 * u), linear: u => u }
/**
 * The camera at time `t` (not stepped: a move is smooth), as screen = scale x design + (ox, oy). `camera` is one move
 * or a list; each goes from where the last left it to its scale, holding design (x, y) still, or bringing it to the
 * frame's centre (center: true), over `seconds` (0: a cut to it) with its ease (out by default).
 */
export function cameraAt(camera, t) {
  let s = 1, ox = 0, oy = 0
  for (const m of [camera ?? []].flat().slice().sort((a, b) => a.at - b.at)) {
    if (t < m.at) break
    const u = m.seconds > 0 ? Math.min(1, (t - m.at) / m.seconds) : 1
    const e = EASES[m.ease ?? 'out'](u)
    const tx = m.center ? 960 - m.scale * m.x : m.x * (1 - m.scale), ty = m.center ? 540 - m.scale * m.y : m.y * (1 - m.scale)
    s += (m.scale - s) * e; ox += (tx - ox) * e; oy += (ty - oy) * e
  }
  return { scale: s, ox, oy }
}
