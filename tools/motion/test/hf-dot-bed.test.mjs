// Dot rig: what scene 1 needs (the bed, 2026-11-26): an arm out from under the blanket slaps the alarm clock off (slap),
// and the Dot moves to a design point (moveTo: sitting up in bed, the hop out of it).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { handShape } from '../hf/Dot/hands.js'
import { MOVES, SLAP } from '../hf/Dot/moves.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, hands: 'glove', tucked: true, holding: 'nothing', expression: 'exhausted', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const s = 400 / 216
const drawing = (x, y) => ({ x: (x - 600) / s + 305, y: (y - 900) / s + CANON.feet })
const problems = actions => dotPropProblems({ dots: [dot(actions)] }, 20).join('\n')
// the drawn hand's points (palm and fingers), in drawing units
const handPoints = (p, side) => {
  const a = p.arms[side], angle = Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI
  const sh = handShape('glove', p.grips[side] ?? 'rest', a.hand, angle, side === 'l')
  const n = `${sh.palm} ${sh.fingers}`.match(/-?[\d.]+/g).map(Number)
  return Array.from({ length: n.length / 2 }, (_, i) => ({ x: n[2 * i], y: n[2 * i + 1] }))
}
const box = pts => ({ x0: Math.min(...pts.map(q => q.x)), x1: Math.max(...pts.map(q => q.x)), y0: Math.min(...pts.map(q => q.y)), y1: Math.max(...pts.map(q => q.y)) })

test('slap: the hand comes down flat on the design point at the hit, out in front of the body', () => {
  const d = dot([{ at: 1, do: 'slap', x: 900, y: 700 }])
  const hit = at(d, 1 + SLAP.reach), pt = drawing(900, 700)
  assert.equal(hit.grips.r, 'flat')
  assert.equal(hit.armsFront.r, true, 'drawn over the body and the clock')
  const b = box(handPoints(hit, 'r'))
  assert.ok(pt.x > b.x0 + 5 && pt.x < b.x1 - 5, `the point under the hand: ${pt.x} in ${b.x0}..${b.x1}`)
  assert.ok(Math.abs(b.y1 - pt.y) <= 3, `the hand's underside on the point: ${b.y1} vs ${pt.y}`)
  // it stays a beat
  assert.deepEqual(at(d, 1 + SLAP.reach + 0.3).arms.r, hit.arms.r)
})

test('slap: before the hit the hand is above the point, coming down', () => {
  const d = dot([{ at: 1, do: 'slap', x: 900, y: 700 }])
  const pt = drawing(900, 700), before = at(d, 1 + SLAP.reach - 1 / 12)
  assert.ok(box(handPoints(before, 'r')).y1 < pt.y - 8, 'lifted before the hit')
  assert.notEqual(before.grips.r, 'flat', 'the hand opens flat on the hit')
})

test('slap: the hand pulls back to where it came from and the arm is as before once it is over', () => {
  const from = { x: 760, y: 1000 }
  const d = dot([{ at: 1, do: 'slap', x: 900, y: 700, from, hold: 0.5 }])
  const n = MOVES.slap.seconds({ hold: 0.5 })
  assert.equal(n, SLAP.reach + 0.5 + SLAP.back)
  const start = at(d, 1), end = at(d, 1 + n), after = at(d, 1 + n + 0.5), none = at(dot([]), 1 + n + 0.5)
  const f = drawing(from.x, from.y)
  assert.ok(Math.abs(start.arms.r.hand.x - f.x) < 1 && Math.abs(start.arms.r.hand.y - f.y) < 1, 'starts at from')
  assert.ok(Math.hypot(end.arms.r.hand.x - f.x, end.arms.r.hand.y - f.y) < 5, 'back by the last step')
  assert.deepEqual(after.arms, none.arms)
  assert.deepEqual(after.armsFront ?? {}, none.armsFront ?? {})
})

test('slap with the left hand reaches the point from the left side', () => {
  const d = dot([{ at: 0, do: 'slap', x: 300, y: 700, side: 'l' }])
  const p = at(d, SLAP.reach), pt = drawing(300, 700), b = box(handPoints(p, 'l'))
  assert.equal(p.grips.l, 'flat')
  assert.ok(pt.x > b.x0 + 5 && pt.x < b.x1 - 5 && Math.abs(b.y1 - pt.y) <= 3, JSON.stringify({ pt, b }))
})

test('slap: the problems say what is missing', () => {
  assert.equal(problems([{ at: 1, do: 'slap', x: 900, y: 700 }]), '')
  assert.match(problems([{ at: 1, do: 'slap' }]), /slap needs x and y/)
  assert.match(problems([{ at: 1, do: 'slap', y: 700 }]), /slap needs x and y/)
  assert.match(problems([{ at: 1, do: 'slap', x: 900, y: 700, side: 'up' }]), /side/)
  assert.match(problems([{ at: 1, do: 'slap', x: 900, y: 700, from: { x: 1 } }]), /from/)
  assert.match(problems([{ at: 1, do: 'slap', x: 900, y: 700, hold: -1 }]), /hold/)
})

test('moveTo: the Dot goes to a design point over seconds (an arc lifts it on the way), or jumps there with 0', () => {
  const d = dot([{ at: 1, do: 'moveTo', x: 400, y: 800, seconds: 1, arc: 100 }])
  assert.deepEqual([at(d, 0.5).x, at(d, 0.5).y], [600, 900])
  const mid = at(d, 1.5), end = at(d, 3)
  assert.ok(mid.x < 600 && mid.x > 400)
  assert.ok(mid.y < 850 - 90, `lifted by the arc: ${mid.y}`)
  assert.deepEqual([end.x, end.y], [400, 800])
  const jump = dot([{ at: 1, do: 'moveTo', x: -500, y: 900, seconds: 0 }])
  assert.equal(at(jump, 1).x, -500)
  // a walk after it starts from there
  const walk = at(dot([{ at: 0, do: 'moveTo', x: 400, y: 800, seconds: 0 }, { at: 1, do: 'walkTo', x: 0, seconds: 1 }]), 3)
  assert.deepEqual([walk.x, walk.y], [0, 800])
  assert.equal(problems([{ at: 1, do: 'moveTo', x: 1, y: 2, seconds: 0 }]), '')
  assert.match(problems([{ at: 1, do: 'moveTo', x: 1, seconds: 1 }]), /moveTo needs x, y and seconds/)
  assert.match(problems([{ at: 1, do: 'moveTo', x: 1, y: 2, seconds: 1, arc: 'big' }]), /arc/)
})

