// Dot rig: the sewer moves (scenes 9 and 10): lie flat, rock, roll to the edge view and back, slip through a slot,
// plunge, flail, go limp, drift, lie back; the squeeze pose field; the linear camera ease.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { placeOf } from '../hf/Dot/draw.js'
import { MOVES } from '../hf/Dot/moves.js'
import { cameraAt, poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'
import { MIDDLE, respin, spinAbout } from '../hf/Dot/sewer-moves.js'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 300, actions, ...o })
const at = (d, t) => poseAt(d, t, 12)

test('every sewer move is in MOVES', () => {
  for (const m of ['lieFlat', 'rock', 'roll', 'slip', 'plunge', 'flail', 'goLimp', 'drift', 'lieBack', 'pressed', 'pushUp', 'faceDownEnd']) assert.ok(MOVES[m], m)
})

test('the scenes\' dot props pass the checks', () => {
  const actions = [
    { at: 0, do: 'lieFlat' }, { at: 1, do: 'rock', seconds: 1, amp: 10 }, { at: 2, do: 'roll', seconds: 0.5, to: 'edge' },
    { at: 3, do: 'roll', seconds: 0.5, to: 'front' }, { at: 4, do: 'slip', seconds: 1, depth: 400, turn: 0 },
    { at: 5, do: 'plunge', seconds: 1, turns: 360, depth: 300 }, { at: 6, do: 'flail', seconds: 1, roll: 20, drift: 50 },
    { at: 7, do: 'goLimp', seconds: 0.5 }, { at: 7.5, do: 'drift', seconds: 1, dx: 10, dy: 5 }, { at: 8.5, do: 'lieBack', seconds: 1 },
  ]
  assert.deepEqual(dotPropProblems({ dots: [dot(actions)] }, 10), [])
})

test('spinAbout keeps the middle of the body fixed', () => {
  const base = { x: 600, y: 900 }, p = spinAbout({ x: 600, y: 900, size: 216 }, base, 90)
  assert.equal(p.spin, 90)
  const k = 216 / 216, rad = Math.PI / 2, dx = MIDDLE.x - 305, dy = MIDDLE.y - 783
  const mx = p.x + (305 + dx * Math.cos(rad) - dy * Math.sin(rad) - 305) * k, my = p.y + (783 + dx * Math.sin(rad) + dy * Math.cos(rad) - 783) * k
  assert.ok(Math.abs(mx - (base.x + dx * k)) < 0.5 && Math.abs(my - (base.y + dy * k)) < 0.5, `middle at ${mx},${my}`)
})

test('roll: the edge end is the thin view with its own shoulders, the front end is the front again', () => {
  const d = dot([{ at: 0, do: 'roll', seconds: 0.5, to: 'edge' }, { at: 2, do: 'roll', seconds: 0.5, to: 'front' }])
  const mid = at(d, 0.2), edge = at(d, 1.5), front = at(d, 3)
  assert.ok(mid.squeeze > 0 && mid.squeeze < 1, `squeezing on the way (${mid.squeeze})`)
  assert.ok(edge.shoulders?.l && edge.shoulders?.r, 'edge shoulders set')
  assert.ok(!front.shoulders)
  assert.notEqual(edge.view, front.view)
})

test('placeOf narrows the figure about its middle line when squeezed', () => {
  const t = pose => placeOf({ x: 600, y: 900, size: 216, ...pose })
  assert.ok(!t({}).includes('scale(1 1)'))
  assert.ok(t({ squeeze: 0.3 }).includes('scale(0.3 1)'))
})

test('slip turn: 0 goes feet first, 180 head first', () => {
  const feet = at(dot([{ at: 0, do: 'slip', seconds: 1, depth: 400, turn: 0 }]), 1.5)
  const head = at(dot([{ at: 0, do: 'slip', seconds: 1, depth: 400, turn: 180 }]), 1.5)
  assert.notDeepEqual(feet.spin, head.spin)
})

test('drift: moves the dot and holds the end', () => {
  const d = dot([{ at: 1, do: 'drift', seconds: 2, dx: 100, dy: -40, ease: 'linear' }])
  const mid = at(d, 2), end = at(d, 3), later = at(d, 9)
  assert.ok(Math.abs(mid.x - 650) < 1e-6 && Math.abs(mid.y - 880) < 1e-6, `linear mid ${mid.x},${mid.y}`)
  assert.equal(end.x, 700)
  assert.equal(later.x, 700)
  assert.equal(later.y, 860)
})

test('camera ease linear is accepted and linear', () => {
  const c = cameraAt({ at: 0, seconds: 4, scale: 2, x: 960, y: 540, ease: 'linear' }, 2)
  assert.ok(Math.abs(c.scale - 1.5) < 1e-6, `scale ${c.scale}`)
})

const mid = (p) => { const s = p.size / 216, a = (p.spin ?? 0) * Math.PI / 180, dx = MIDDLE.x - 305, dy = MIDDLE.y - 783
  return { x: p.x + (dx * Math.cos(a) - dy * Math.sin(a)) * s, y: p.y + (dx * Math.sin(a) + dy * Math.cos(a)) * s } }

test('respin keeps the middle where it is on screen', () => {
  const p = { x: 600, y: 900, size: 300, spin: 90 }, q = respin(p, 130)
  assert.equal(q.spin, 130)
  const a = mid(p), b = mid(q)
  assert.ok(Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5, `${a.x},${a.y} vs ${b.x},${b.y}`)
})

test('pushUp needs to; rises from the current spin and holds', () => {
  assert.ok(dotPropProblems({ dots: [dot([{ at: 0, do: 'pushUp' }])] }, 5).length > 0)
  const d = dot([{ at: 0, do: 'lieFlat' }, { at: 0, do: 'pushUp', to: 130, seconds: 1, from: 90 }])
  assert.ok(Math.abs(at(d, 3).spin - 130) < 1e-6)
})

test('slip from a lying spin drops the middle and turns to the given spin', () => {
  const d = dot([{ at: 0, do: 'pushUp', to: 90, seconds: 0.1, from: 90 }, { at: 1, do: 'slip', seconds: 1, depth: 500, turn: 180 }])
  const a = at(d, 1), b = at(d, 2)
  assert.equal(b.spin, 180)
  assert.ok(mid(b).y - mid(a).y > 400, `dropped ${mid(b).y - mid(a).y}`)
})

test('pressed folds the legs up and puts the hands out flat', () => {
  const p = at(dot([{ at: 0, do: 'pressed' }]), 1)
  assert.ok(p.legs.l.foot.y < 700 && p.arms.l.hand.x < 305 && p.arms.r.hand.x > 305)
})

test('lieBack stroke moves the arms around, no stroke holds them', () => {
  const still = dot([{ at: 0, do: 'lieBack', seconds: 1, lean: 60, period: 1.8 }]), stroke = dot([{ at: 0, do: 'lieBack', seconds: 1, lean: 60, period: 1.8, stroke: 70 }])
  const a = at(still, 3), b = at(stroke, 3)
  assert.notDeepEqual(a.arms.l.hand, b.arms.l.hand)
})
