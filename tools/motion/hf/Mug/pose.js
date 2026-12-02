// The Mug's pose at a time: a pure function of the Mug's props (place, size, expression, mug, timed actions) and the
// seek time, stepped to `step` fps, so a frame rendered alone and the same frame of an in-order render draw the same
// Mug. Plain ES module, bundled into the page (vendor/mug.js) and imported by the tests.
import { EXPRESSIONS } from './expressions.js'
import { MOVES } from './moves.js'
import { CANON } from './parts.mjs'

/** The time a pose is drawn at: `t` stepped down to the last step boundary. */
export const stepped = (t, step) => Math.floor(t * step + 1e-6) / step

// 16 turbulence seeds for the line boil, no two neighbours equal (the list Dot uses)
const BOIL = Object.freeze([7, 23, 11, 31, 5, 19, 29, 13, 3, 37, 17, 41, 2, 43, 47, 53])
export const BOIL_RATE = 8

const copy = o => JSON.parse(JSON.stringify(o))

/** The pose's face set to expression `name`: lids, pupils, brows, marks and the mug drop. */
export function withExpression(pose, name) {
  const e = EXPRESSIONS[name] ?? EXPRESSIONS.deadpan
  return { ...pose, expression: EXPRESSIONS[name] ? name : 'deadpan', lids: { ...e.lids }, pupils: copy(e.pupils), pupilR: e.pupilR ?? 7, brows: { ...e.brows }, marks: [...e.marks], mugDrop: e.mugDrop ?? 0 }
}

/** The pose before any action: the canonical Mug with its starting expression and mug, where the shot puts it. */
export function basePose(mug) {
  return withExpression({
    x: mug.x, y: mug.y, size: mug.size,
    mugState: mug.mug === 'lowered' ? 'lowered' : 'up',
    /** the mug's offset from its place (drawing units) and its turn about CANON.mugAt (degrees) */
    mugAt: { dx: 0, dy: 0, rot: 0 },
    /** how far the shoulders rise (negative) or drop, and the head with them (lift: how far the head sinks) */
    shoulders: 0, lift: 0,
    /** how far the brows rise above the expression's (negative is up), a talk beat or a shrug */
    browLift: 0,
    /** the whole figure's bob (a walk's passing pose), drawing units */
    bob: 0,
    /** null standing (the canonical block legs), or the walk's { l: { knee, foot }, r, front } */
    legs: null,
    /** marks a move adds on top of the expression's */
    extraMarks: [],
    steam: { phase: 0, puff: 0 },
    /** where lookAt has turned the pupils, on top of the expression's (drawing units) */
    look: { dx: 0, dy: 0 },
    boil: BOIL[0],
  }, mug.expression)
}

/** Where the arms go: from the shoulders, bending out, to the hands on the mug (which moves them). */
export function armsOf(pose) {
  const out = {}
  const low = pose.mugState === 'lowered'
  for (const s of ['l', 'r']) {
    const a = CANON.arms[s], base = low ? CANON.armsLowered[s] : a
    const out1 = s === 'l' ? 1 : -1
    const { dx, dy } = pose.mugAt, drop = pose.mugDrop
    out[s] = {
      from: { x: a.from.x, y: a.from.y + pose.shoulders },
      elbow: { x: base.bend.x + dx * 0.5 + out1 * pose.shoulders * 0.9, y: base.bend.y + (dy + drop) * 0.5 + pose.shoulders * 2.5 },
      hand: { x: base.to.x + dx, y: base.to.y + dy + drop },
    }
  }
  return out
}

/** The Mug's pose at seek time `t`. */
export function poseAt(mug, t, { step = 12, boilRate = BOIL_RATE } = {}) {
  const ts = stepped(t, step)
  let pose = basePose(mug)
  const actions = (mug.actions ?? []).map((a, i) => ({ a, i })).sort((x, y) => x.a.at - y.a.at || x.i - y.i).map(x => x.a)
  // a move that holds the mug (sip, lower, raise) running now: talk's bob gives way to it
  pose.mugBusy = actions.some(a => {
    const m = MOVES[a.do]
    return m && a.do !== 'talk' && m.parts.includes('mug') && ts >= a.at && ts < a.at + m.seconds(a)
  })
  for (const a of actions) {
    const move = MOVES[a.do]
    if (!move || ts < a.at) continue
    const len = move.seconds(a)
    const u = len > 0 ? Math.min(1, (ts - a.at) / len) : 1
    pose = move.apply(pose, u, a, ts - a.at, { step })
  }
  // the look (lookAt) is kept apart from the expression's pupils, so a new look replaces the last and a new face keeps it
  const look = p => ({ dx: p.dx + pose.look.dx, dy: p.dy + pose.look.dy })
  pose.pupils = { l: look(pose.pupils.l), r: look(pose.pupils.r) }
  // talk's puff sits on whichever wisp shows
  if (pose.steam.puff > 0) pose.extraMarks = [...pose.extraMarks, pose.mugState === 'lowered' ? 'puffLow' : 'puff']
  pose.mouth = pose.mugState === 'lowered' ? pose.expression : null
  pose.arms = armsOf(pose)
  pose.steam = { ...pose.steam, phase: ts }
  pose.boil = BOIL[Math.floor(t * Math.min(boilRate, step) + 1e-6) % BOIL.length]
  delete pose.mugBusy
  return pose
}
