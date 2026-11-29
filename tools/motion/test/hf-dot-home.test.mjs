// Dot rig, scenes 13-15 (the realization, back home and the ending, 2026-11-27): eyesWiden, eyesNarrow.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MOVES } from '../hf/Dot/moves.js'
import { HOME_MOVES } from '../hf/Dot/home-moves.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 216, hands: 'glove', holding: 'nothing', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)

test('the home moves are in MOVES and bad options are caught', () => {
  for (const name of Object.keys(HOME_MOVES)) assert.equal(MOVES[name], HOME_MOVES[name], name)
  assert.deepEqual(Object.keys(HOME_MOVES).sort(), ['burp', 'climbOnto', 'eyesNarrow', 'eyesWiden', 'freeArms', 'thinkChin', 'tuckArms'])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'eyesWiden', by: 40 }])] }, 5).join('\n'), /eyesWiden by/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'eyesNarrow', seconds: -1 }])] }, 5).join('\n'), /eyesNarrow seconds/)
})

test('eyesWiden opens the lids and grows the eyes, and stays', () => {
  const d = dot([{ at: 1, do: 'eyesWiden' }])
  const before = at(d, 0.5), after = at(d, 3)
  assert.equal(after.lids.l, null)
  assert.equal(after.radii.l, before.radii.l + 5)
  assert.equal(at(d, 9).radii.r, after.radii.r)
})

test('eyesNarrow brings the lids down to half the eye by its end, the mouth flat, and stays', () => {
  const d = dot([{ at: 1, do: 'eyesNarrow', seconds: 0.5 }])
  const p = at(d, 3), r = p.radii.l
  assert.ok(Math.abs(p.lids.l - (CANON.eyes.l.cy + r * 0.15)) < 0.01, 'the lid is a little below the eye middle')
  assert.equal(p.mouth, 'flat')
  assert.deepEqual(at(d, 9).lids, p.lids)
  assert.ok(at(d, 1.25).lids.l < p.lids.l && at(d, 1.25).lids.l > at(d, 0.5).lids.l, 'half way down at the middle')
})

test('eyesWiden can set a mouth with it', () => {
  assert.equal(at(dot([{ at: 0, do: 'eyesWiden', by: 2, mouth: 'flat' }]), 1).mouth, 'flat')
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'eyesWiden', mouth: 5 }])] }, 5).join('\n'), /mouth/)
})

test('climbOnto: hands on the edge, a foot up, then over the bed, ending at the bed with every limb placed', () => {
  const edge = { x: 800, y: 800 }, to = { x: 1100, y: 700 }
  const d = dot([{ at: 0, do: 'climbOnto', edge, to, seconds: 2.4 }], { x: 600, y: 900, size: 400 })
  assert.deepEqual(dotPropProblems({ dots: [d] }, 5), [])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'climbOnto', to }])] }, 5).join('\n'), /climbOnto needs edge/)
  const start = at(d, 0), mid = at(d, 0.9), end = at(d, 2.6)
  assert.ok(mid.y < start.y - 40, 'he rises up the side')
  assert.ok(mid.x > start.x + 60, 'and leans in')
  assert.deepEqual([end.x, end.y], [to.x, to.y])
  // the near hand is on the edge (the drawn hand, back in world px) while he climbs
  const s = mid.size / 216, hand = mid.arms.r.hand, world = { x: mid.x + (hand.x - 305) * s, y: mid.y + (hand.y - CANON.feet) * s }
  assert.ok(Math.hypot(world.x - (edge.x + 30), world.y - (edge.y - 10)) < 30, `hand on the edge (${Math.round(world.x)}, ${Math.round(world.y)})`)
  // legs keep their bone length (no stretching)
  const g = CANON.legs.r, a = Math.hypot(g.bend.x - g.from.x, g.bend.y - g.from.y)
  for (const t of [0.5, 1.0, 1.5, 2.0]) { const l = at(d, t).legs.r; assert.ok(Math.abs(Math.hypot(l.knee.x - g.from.x, l.knee.y - g.from.y) - a) < 0.5, `thigh at ${t}`) }
})

test('thinkChin: the glove rises to the chin, stays, drops back, and bad options are caught', () => {
  const d = dot([{ at: 0, do: 'thinkChin', seconds: 2.4 }])
  assert.deepEqual(dotPropProblems({ dots: [d] }, 5), [])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'thinkChin', side: 'x' }])] }, 5).join('\n'), /thinkChin side/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'thinkChin', seconds: 1 }])] }, 5).join('\n'), /thinkChin seconds/)
  const rest = at(d, 3).arms.r.hand, mid = at(d, 0.25).arms.r.hand, hold = at(d, 1.2).arms.r.hand
  assert.ok(Math.abs(hold.x - (305 + 52)) < 1 && Math.abs(hold.y - 592) < 5, 'the hand is at the chin')
  assert.ok(Math.hypot(mid.x - rest.x, mid.y - rest.y) > 10 && Math.hypot(mid.x - hold.x, mid.y - hold.y) > 10, 'on its way up, no pop')
  assert.equal(at(d, 1.2).armsFront.r, true)
  assert.deepEqual(at(d, 3).arms.r.hand, at(dot([]), 3).arms.r.hand)
})

test('tuckArms keeps both hands inside the body width, freeArms eases them out to the normal hang', () => {
  const d = dot([{ at: 0, do: 'tuckArms' }, { at: 1, do: 'freeArms', seconds: 0.5 }])
  assert.deepEqual(dotPropProblems({ dots: [d] }, 5), [])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'freeArms', seconds: 0 }])] }, 5).join('\n'), /freeArms seconds/)
  const t = at(d, 0.5), mid = at(d, 1.25), end = at(d, 2)
  for (const s of ['l', 'r']) assert.ok(Math.abs(t.arms[s].hand.x - 305) < 105 && Math.abs(t.arms[s].elbow.x - 305) < 105, `${s} inside the body`)
  assert.ok(mid.arms.l.hand.x < t.arms.l.hand.x && mid.arms.l.hand.x > end.arms.l.hand.x, 'half way out')
  assert.equal(end.arms.l.hand.x, 146)
  assert.equal(end.arms.r.hand.x, 446)
})

// owner note 2026-11-28: after the coffee at home he burps. A quick jolt up, the mouth an "oh", then back as he was
test('burp: the body jolts up with the mouth open, then is as before', () => {
  const d = dot([{ at: 0, do: 'setExpression', name: 'sceptical', faceOnly: true }, { at: 1, do: 'burp' }])
  const before = at(d, 0.9), mid = at(d, 1.17), after = at(d, 1.7)
  assert.ok(mid.lift < before.lift - 4, `the body jolts up (${mid.lift} vs ${before.lift})`)
  assert.equal(mid.mouth, 'oh')
  assert.equal(after.lift, before.lift)
  assert.equal(after.mouth, before.mouth)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'burp', seconds: -1 }])] }, 5).join('\n'), /burp seconds/)
})
