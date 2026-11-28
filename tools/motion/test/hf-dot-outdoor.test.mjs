// Dot rig, scenes 11 and 12 (the stream bank and the grass, 2026-11-27): glide, slide, standUp, shake, lieDown, pat.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MOVES } from '../hf/Dot/moves.js'
import { OUTDOOR_MOVES } from '../hf/Dot/outdoor-moves.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 216, hands: 'glove', holding: 'nothing', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)

test('the outdoor moves are in MOVES and bad options are caught', () => {
  for (const name of Object.keys(OUTDOOR_MOVES)) assert.equal(MOVES[name], OUTDOOR_MOVES[name], name)
  assert.deepEqual(Object.keys(OUTDOOR_MOVES).sort(), ['glide', 'idle', 'limbs', 'pat', 'shake', 'slide', 'standUp', 'turnFront'])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'glide', seconds: 1 }])] }, 5).join('\n'), /glide needs a path/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'standUp', seconds: 1 }])] }, 5).join('\n'), /standUp needs x and y/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'slide', seconds: 1 }])] }, 5).join('\n'), /slide needs dx/)
})

test('glide goes along its path and stays at the end; slide moves by dx', () => {
  const d = dot([{ at: 1, do: 'glide', seconds: 2, path: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 50 }] }, { at: 0, do: 'slide', seconds: 1, dx: 40 }])
  assert.equal(at(d, 1).x, 640)
  assert.ok(Math.abs(at(d, 2).x - 740) < 1, 'the middle waypoint')
  assert.ok(Math.abs(at(d, 3).x - 840) < 1 && Math.abs(at(d, 3).y - 950) < 1)
  assert.equal(at(d, 9).x, 840)
})

test('standUp ends standing upright, the feet at (x, y), whatever he was doing', () => {
  const d = dot([{ at: 0, do: 'lieBack', seconds: 0.01, lean: -12, bob: 6 }, { at: 1, do: 'standUp', seconds: 1, x: 700, y: 880 }])
  const p = at(d, 2.5)
  assert.equal(p.spin, 0)
  assert.equal(p.x, 700); assert.equal(p.y, 880)
  assert.equal(p.legs.l.foot.x, CANON.legs.l.to.x)
  assert.equal(p.legs.l.toe, undefined)
  const mid = at(d, 1.5)
  assert.ok(mid.spin < 0 && mid.spin > -12, 'between the lean and upright')
})

test('standUp to sit: the seat on the ground, legs out to the right, toes up; hands: head keeps them behind the head', () => {
  const d = dot([{ at: 0, do: 'standUp', seconds: 1, to: 'sit', x: 600, y: 900, hands: 'head', lean: -10 }])
  const p = at(d, 2), s = 1
  assert.equal(p.spin, -10)
  assert.ok(p.legs.l.foot.x > 450 && p.legs.l.toe.y < 0)
  assert.deepEqual(p.arms.l.hand, { x: 236, y: 418 })
  assert.ok(p.y > 900 && p.y < 900 + 140 * s, 'the seat is on the ground line')
})

test('turnFront takes a walker side on back to facing us, standing', () => {
  const d = dot([{ at: 0, do: 'stroll', seconds: 2 }, { at: 1, do: 'turnFront', seconds: 0.5 }])
  const p = at(d, 2)
  assert.equal(p.turn, 0); assert.equal(p.lean, 0); assert.equal(p.legs.l.foot.x, CANON.legs.l.to.x)
  assert.ok(at(d, 1).turn > 0.9)
})

test('shake alternates the twist every step and leaves the pose as it was after', () => {
  const d = dot([{ at: 0, do: 'shake', seconds: 1.5, amp: 9 }])
  const a = at(d, 0.5), b = at(d, 0.5 + 1 / 12)
  assert.ok(Math.sign(a.spin) !== Math.sign(b.spin) && a.spin !== 0)
  assert.ok(a.props.line.length > 0, 'the water lines show')
  const end = at(d, 2)
  assert.equal(end.spin ?? 0, 0)
  assert.equal(end.props.line, '')
})

test('pat taps with both hands in front of the body and lets go', () => {
  const d = dot([{ at: 0, do: 'pat', seconds: 1 }])
  const p = at(d, 0.5)
  assert.equal(p.armsFront.l, true)
  assert.ok(p.arms.l.hand.x > 250)
  assert.deepEqual(at(d, 3).armsFront, at(dot([]), 0).armsFront)
})

test('limbs puts the hands and feet on their targets, blends between frames and holds the last', () => {
  const F = [
    { t: 0, c: { x: 600, y: 650 }, spin: 0, hl: { x: 480, y: 880 }, hr: { x: 720, y: 880 }, fl: { x: 560, y: 900 }, fr: { x: 640, y: 900 } },
    { t: 1, c: { x: 620, y: 700 }, spin: 5, hl: { x: 500, y: 890 }, hr: { x: 740, y: 890 }, fl: { x: 580, y: 900 }, fr: { x: 660, y: 900 } },
  ]
  const d = dot([{ at: 0, do: 'limbs', frames: F }], { size: 170 })
  const a = at(d, 0), b = at(d, 0.5), e = at(d, 3)
  assert.notDeepEqual(a.arms.l.hand, b.arms.l.hand)
  assert.notDeepEqual(b.arms.l.hand, e.arms.l.hand)
  assert.deepEqual(at(d, 1).arms.l.hand, e.arms.l.hand)
  assert.equal(e.spin, 5)
  assert.equal(e.legs.l.toe, undefined)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'limbs', frames: [{ t: 0 }] }])] }, 5).join('\n'), /limbs needs frames/)
})

test('idle breathes the body and wiggles the feet while it runs, then stops', () => {
  const d = dot([{ at: 0, do: 'idle', seconds: 4, breathe: 4, period: 4, wiggle: 14, wigglePeriod: 1 }])
  const y0 = at(d, 0).y, y1 = at(d, 1.2).y, y3 = at(d, 2.6).y
  assert.ok(Math.abs(y1 - y0) > 1, 'the body moves with the breath')
  assert.ok(Math.abs(y3 - y1) > 1)
  const feet = [0.1, 0.2, 0.3, 0.4, 0.6, 0.7].map(t => at(d, t).legs.l.foot.y)
  assert.ok(Math.max(...feet) - Math.min(...feet) > 1, 'the foot lifts')
  assert.equal(at(d, 9).y, at(dot([]), 9).y)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'idle' }])] }, 5).join('\n'), /needs seconds/)
})
