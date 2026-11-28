// Dot rig, scenes 7 and 8 (the hallway and the street, 2026-11-26): the tie turned about its knot (crooked, swinging,
// flying), both hands at the knot, a hand reaching a design point, the "Hmm" mouth beat, a lazy walk in place for a
// tracking shot, the trip and the face-down fall, walking away into depth through a doorway, and stepping down stairs.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { drawDot, placeOf } from '../hf/Dot/draw.js'
import { EXPRESSIONS } from '../hf/Dot/expressions.js'
import { MOVES } from '../hf/Dot/moves.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'
import { KNOT, STREET_MOVES, strollSpeed } from '../hf/Dot/street-moves.js'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 432, hands: 'glove', holding: 'nothing', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const s = 432 / 216
const drawing = (x, y) => ({ x: (x - 600) / s + 305, y: (y - 900) / s + CANON.feet })
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}
const near = (p, q, d) => Math.hypot(p.x - q.x, p.y - q.y) <= d

test('the street moves are in MOVES and every one passes the props check', () => {
  for (const name of Object.keys(STREET_MOVES)) assert.equal(MOVES[name], STREET_MOVES[name], name)
  assert.deepEqual(Object.keys(STREET_MOVES).sort(), ['fall', 'fixTie', 'hmm', 'reach', 'rollOver', 'stepDown', 'steps', 'stroll', 'tieTilt', 'trip', 'walkAway'])
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'tieTilt' }])] }, 5).join('\n'), /tieTilt needs to/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'reach', side: 'x', x: 1, y: 1 }])] }, 5).join('\n'), /reach side/)
})

test('smirk: half-shut lids with the pupils under them, a small smile', () => {
  const e = EXPRESSIONS.smirk
  assert.ok(e, 'the smirk face exists')
  for (const side of ['l', 'r']) {
    const eye = CANON.eyes[side], py = eye.pupil.y + e.pupils[side].dy
    assert.ok(e.lids[side] > eye.cy - eye.r + 8, `${side} lid half down`)
    assert.ok(py - eye.pupil.r * 0.4 > e.lids[side], `${side} pupil shows under the lid`)
  }
  assert.equal(e.mouth, 'smile')
})

test('draw: the tie turns about its knot by tieTilt; no tilt draws it as before', () => {
  const plain = drawn(at(dot([], { tie: true }), 0))
  assert.equal(plain['dot-tie'].transform, '')
  const p = at(dot([{ at: 0, do: 'tieTilt', to: 12, seconds: 0.01 }], { tie: true }), 0.5)
  assert.equal(p.tieTilt, 12)
  assert.equal(drawn(p)['dot-tie'].transform, `rotate(12 ${KNOT.x} ${KNOT.y})`)
})

test('draw: spin turns the whole figure about its feet; no spin places it as before', () => {
  const p = at(dot([]), 0)
  assert.equal(placeOf({ ...p, spin: 0 }), placeOf(p))
  assert.equal(placeOf({ ...p, spin: 90 }), `${placeOf(p)} rotate(90 305 ${CANON.feet})`)
})

test('draw: flatten squashes the figure down onto the ground line (after the spin): lower by k, wider, about the point given', () => {
  const p = at(dot([]), 0)
  assert.equal(placeOf({ ...p, flatten: null }), placeOf(p))
  assert.equal(placeOf({ ...p, spin: 90, flatten: { x: 576, y: 898, k: 0.8 } }), `${placeOf(p)} translate(576 898) scale(1.1 0.8) translate(-576 -898) rotate(90 305 ${CANON.feet})`)
})

test('tieTilt eases to its angle; swing overshoots, wobbles back and settles on it', () => {
  const d = dot([{ at: 1, do: 'tieTilt', to: 10, seconds: 0.5 }])
  assert.equal(at(d, 0.5).tieTilt ?? 0, 0)
  assert.ok(at(d, 1.25).tieTilt > 0 && at(d, 1.25).tieTilt < 10)
  assert.equal(at(d, 2).tieTilt, 10)
  const w = dot([{ at: 1, do: 'tieTilt', to: 10, seconds: 0.8, swing: true }])
  const tilts = Array.from({ length: 10 }, (_, i) => at(w, 1 + i / 12).tieTilt)
  assert.ok(Math.max(...tilts) > 11, `overshoots: ${tilts}`)
  assert.equal(at(w, 2).tieTilt, 10)
})

test('fixTie: both gloved fists at the knot, in front of the body, jiggling; the arms go back after', () => {
  const d = dot([{ at: 1, do: 'fixTie', seconds: 1.2 }])
  const before = at(d, 0.9), mid = at(d, 1.5)
  assert.deepEqual(mid.grips, { ...mid.grips, l: 'grip', r: 'grip' })
  assert.deepEqual([mid.armsFront.l, mid.armsFront.r], [true, true])
  for (const side of ['l', 'r']) assert.ok(near(mid.arms[side].hand, KNOT, 40), `${side} hand at the knot: ${JSON.stringify(mid.arms[side].hand)}`)
  assert.ok(mid.arms.l.hand.x < KNOT.x && mid.arms.r.hand.x > KNOT.x, 'one either side')
  assert.notDeepEqual(at(d, 1.5).arms.l.hand, at(d, 1.5 + 2 / 12).arms.l.hand, 'the hands jiggle')
  assert.deepEqual(at(d, 2.4).arms, before.arms)
  assert.deepEqual(at(d, 2.4).armsFront ?? {}, before.armsFront ?? {})
})

test('fixTie reach 0.5: the hands come up only half way, then go back', () => {
  const full = at(dot([{ at: 0, do: 'fixTie', seconds: 1.5 }]), 0.7), half = at(dot([{ at: 0, do: 'fixTie', seconds: 1.5, reach: 0.5 }]), 0.7)
  const rest = at(dot([]), 0.7)
  const dist = p => Math.hypot(p.arms.r.hand.x - KNOT.x, p.arms.r.hand.y - KNOT.y)
  assert.ok(dist(half) > dist(full) + 20 && dist(half) < dist(rest) - 20, `${dist(full)} < ${dist(half)} < ${dist(rest)}`)
  assert.notEqual(half.grips.r, 'grip', 'the hand never closes on the knot')
})

test('reach: the hand travels to the design point and stays; left out, the arm hangs at the side again', () => {
  const d = dot([{ at: 1, do: 'reach', side: 'l', x: 300, y: 600, seconds: 0.4, grip: 'pinch' }, { at: 3, do: 'reach', side: 'l', seconds: 0.3 }])
  const pt = drawing(300, 600)
  assert.ok(near(at(d, 1.4).arms.l.hand, pt, 1))
  assert.ok(near(at(d, 2.5).arms.l.hand, pt, 1), 'stays')
  assert.equal(at(d, 2.5).grips.l, 'pinch')
  const hung = at(d, 3.5).arms.l
  assert.ok(hung.hand.y > 640 && hung.hand.x < 200, `hangs: ${JSON.stringify(hung.hand)}`)
  assert.equal(at(d, 3.5).grips.l ?? 'rest', 'rest')
})

test('hmm: the mouth presses shut and slides to one side, then is as it was', () => {
  const d = dot([{ at: 1, do: 'hmm', seconds: 0.6 }])
  const mouths = Array.from({ length: 7 }, (_, i) => at(d, 1 + i / 12).mouth)
  assert.ok(mouths.includes('closed') && mouths.includes('sceptical'), mouths.join())
  assert.equal(at(d, 2).mouth, at(dot([]), 2).mouth)
})

test('stroll: walks in place (x stays), side on, legs and arms moving every step, the tie swinging both ways', () => {
  const d = dot([{ at: 0, do: 'stroll', seconds: 4 }])
  const ps = Array.from({ length: 24 }, (_, i) => at(d, 1 + i / 12))
  assert.ok(ps.every(p => p.x === 600))
  assert.ok(ps.every(p => p.turn === 1 && p.facing === 1))
  for (let i = 1; i < ps.length; i++) assert.notDeepEqual(ps[i].legs, ps[i - 1].legs, `legs move on step ${i}`)
  const tilts = ps.map(p => p.tieTilt)
  assert.ok(Math.min(...tilts) < -3 && Math.max(...tilts) > 3, tilts.join())
  // turnIn 0: already side on from the first step (a shot that picks up a walk)
  assert.equal(at(dot([{ at: 0, do: 'stroll', seconds: 4, turnIn: 0 }]), 0).turn, 1)
  assert.ok(at(d, 0).turn < 1, 'by default he turns into the walk')
  // travel: he goes along the ground at the stroll's own speed (the feet don't skate), left with facing -1
  const go = dot([{ at: 0, do: 'stroll', seconds: 4, travel: true }]), back = dot([{ at: 0, do: 'stroll', seconds: 4, travel: true, facing: -1 }])
  assert.ok(Math.abs(at(go, 2).x - (600 + strollSpeed(432, 3) * 2)) < 1e-6)
  assert.ok(Math.abs(at(back, 2).x - (600 - strollSpeed(432, 3) * 2)) < 1e-6)
  assert.ok(Math.abs(at(go, 5).x - (600 + strollSpeed(432, 3) * 4)) < 1e-6, 'and stays where the walk ended')
  // the ground speed is the planted foot's: one stride (160 drawing units) every two keys
  assert.equal(strollSpeed(216, 3), 320)
  assert.equal(strollSpeed(432, 2), 960)
})

test('stroll travel: the planted foot stays put while he goes along; stride scales the steps and the distance', () => {
  const d = dot([{ at: 0.2, do: 'stroll', seconds: 2, pace: 2, travel: true, turnIn: 0 }])
  plantedOrUp({ ...d, actions: d.actions }, 2.2)
  const half = dot([{ at: 0, do: 'stroll', seconds: 4, travel: true, stride: 0.5 }])
  assert.ok(Math.abs(at(half, 2).x - (600 + strollSpeed(432, 3) * 2 * 0.5)) < 1e-6)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'stroll', seconds: 1, stride: 3 }])] }, 5).join('\n'), /stroll stride/)
})

test('stroll settle: after the walk the back foot steps up, the front one sets down, he turns front on; no crossed legs, no sliding', () => {
  for (const facing of [1, -1]) {
    for (const seconds of [1, 4 / 3]) {
      const d = dot([{ at: 0.2, do: 'stroll', seconds, pace: 2, travel: true, turnIn: 0, facing, settle: 0.3 }])
      plantedOrUp(d, seconds + 0.5)
      const end = at(d, 0.2 + seconds + 0.4)
      assert.equal(end.turn, 0)
      assert.deepEqual(end.legs, { l: { knee: { ...CANON.legs.l.bend }, foot: { ...CANON.legs.l.to } }, r: { knee: { ...CANON.legs.r.bend }, foot: { ...CANON.legs.r.to } } })
      assert.ok(Math.abs(end.x - (600 + facing * strollSpeed(432, 2) * seconds)) < 1e-6, `${facing} ${seconds}: x ${end.x}`)
      for (let i = 0; i <= 4; i++) {
        const p = at(d, 0.2 + seconds + i * 0.3 / 4)
        if (p.turn < 0.6) assert.ok(p.legs.l.foot.x < p.legs.r.foot.x, `${facing} ${seconds} settle ${i}: legs crossed`)
      }
    }
  }
  // the tie swings about the angle it had (crooked stays crooked) and is back on it after
  const t = dot([{ at: 0, do: 'tieTilt', to: 10, seconds: 0.1 }, { at: 0.2, do: 'stroll', seconds: 1, pace: 2, travel: true, settle: 0.3 }])
  const tilts = Array.from({ length: 12 }, (_, i) => at(t, 0.2 + i / 12).tieTilt)
  assert.ok(Math.min(...tilts) < 6 && Math.max(...tilts) > 14, tilts.join())
  assert.equal(at(t, 2).tieTilt, 10)
})

test('trip: eyes wide, top pitched forward, both arms thrown forward to break the fall (pose sheet 08 #4), the tie flying', () => {
  const d = dot([{ at: 0, do: 'stroll', seconds: 1 }, { at: 1, do: 'trip', seconds: 0.8 }])
  const p = at(d, 1.4)
  assert.ok(p.radii.l > CANON.eyes.l.r, 'wide eyes')
  assert.equal(p.lids.l, null)
  assert.ok(p.lean >= 15, `lean ${p.lean}`)
  assert.ok(p.arms.l.hand.x > 500 && p.arms.r.hand.x > 560, 'both hands out in front')
  assert.ok(p.arms.l.hand.y > 500 && p.arms.r.hand.y > 500, 'about shoulder height, not up over his head')
  assert.deepEqual([p.grips.l, p.grips.r], ['flat', 'flat'])
  assert.ok(p.tieTilt <= -40, `tie ${p.tieTilt}`)
  assert.ok(p.legs.r.foot.x > p.legs.l.foot.x + 80, 'front foot forward, back foot behind')
  assert.ok(p.legs.l.foot.y < 760, 'the back foot kicked up')
})

// a drawing point where the page draws it (design px): the top's lift and lean, then the whole figure's spin about the feet
const rot = (q, c, deg) => { const a = deg * Math.PI / 180, dx = q.x - c.x, dy = q.y - c.y; return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) } }
const onPage = (p, q, top = false) => {
  let r = top ? rot(q, { x: 305, y: 612 }, p.lean ?? 0) : q
  if (top) r = { x: r.x, y: r.y + (p.lift ?? 0) }
  r = rot(r, { x: 305, y: CANON.feet }, p.spin ?? 0)
  const k = p.size / 216
  return { x: p.x + (r.x - 305) * k, y: p.y + (r.y - CANON.feet) * k }
}
test('fall: about the caught foot, from the trip to lying face down along the ground, never under it; no face once down', () => {
  const d = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.5 }])
  const trip = at(d, 0.45), foot = onPage(trip, trip.legs.r.foot)
  for (let i = 0; i <= 12; i++) {
    const p = at(d, 0.5 + i / 24)
    // the body's lowest point: its middle, drawn, plus its half width
    const low = onPage(p, { x: 305, y: 512 }, true).y + 115 * s
    assert.ok(low <= 900 + 2, `step ${i}: the body under the ground (${low})`)
  }
  const end = at(d, 1.5)
  assert.equal(end.spin, 90)
  assert.equal(end.view, 'down')
  // squashed down onto the ground (pose sheet 08 #6), about the body's lowest point
  assert.equal(end.flatten.k, 0.8)
  assert.deepEqual([Math.round(end.flatten.x), Math.round(end.flatten.y)], [576, 898])
  assert.equal(at(d, 0.5 + 0.2).flatten ?? null, null, 'round until he lands')
  const rest = onPage(end, { x: 305, y: 512 }, true).y + 115 * s
  assert.ok(Math.abs(rest - 900) < 2, `lying on the ground: ${rest}`)
  // he turns about the foot on the stone, so he lands ahead of it, head first
  const mid = onPage(end, { x: 305, y: 512 }, true)
  assert.ok(mid.x > foot.x + 150 * s, `lands ahead of the stone: ${mid.x} vs ${foot.x}`)
  assert.equal(drawn(end)['dot-face'].visibility, 'hidden')
  // face down along the ground, the tie is under him: no tie end drawn (the faceDown sheet pose, seen from above, keeps its peek)
  assert.equal(drawn(end)['dot-tie-flat'].d, '')
  assert.notEqual(drawn(at(dot([{ at: 0, do: 'setExpression', name: 'faceDown' }]), 1))['dot-tie-flat'].d, '')
})

test('fall land: he comes down off the kerb, his body landing on the design point given (its lowest point), never past it', () => {
  const d = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.5, land: { x: 1300, y: 1100 } }])
  for (let i = 0; i <= 12; i++) {
    const p = at(d, 0.5 + i / 24), low = onPage(p, { x: 305, y: 512 }, true).y + 115 * s
    assert.ok(low <= 1100 + 2, `step ${i}: under the landing (${low})`)
  }
  const end = at(d, 1.5), mid = onPage(end, { x: 305, y: 512 }, true)
  assert.ok(Math.abs(mid.x - 1300) < 1 && Math.abs(mid.y + 115 * s - 1100) < 1, `landed at ${mid.x}, ${mid.y + 115 * s}`)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'fall', land: { x: 1 } }])] }, 5).join('\n'), /fall land/)
})

test('fall flat: lands lying on the ground, squashed to the given share of his height and wide, every limb flat along the ground either side, nothing up in the air', () => {
  const d = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.5, land: { x: 1300, y: 1100 }, flat: 0.47, settle: 0.3 }])
  const end = at(d, 1.5), f = end.flatten
  assert.equal(f.k, 0.47)
  // a drawing point where the page draws it, in drawing units (spin about the feet, then the squash about f)
  const shown = q => { const r = rot(q, { x: 305, y: CANON.feet }, end.spin); return { x: f.x + (r.x - f.x) * (1 + (1 - f.k) / 2), y: f.y - (f.y - r.y) * f.k } }
  const pts = ['l', 'r'].flatMap(side => [end.arms[side].elbow, end.arms[side].hand, end.legs[side].knee, end.legs[side].foot])
  for (const q of pts) {
    const p = shown(q)
    assert.ok(p.y > f.y - 50 && p.y < f.y + 25, `a limb point off the ground: ${JSON.stringify(q)} drawn at y ${p.y.toFixed(1)} (ground ${f.y})`)
  }
  const hands = ['l', 'r'].map(side => shown(end.arms[side].hand).x - f.x).sort((a, b) => a - b)
  assert.ok(hands[0] < -150 && hands[1] > 150, `a glove out on each side: ${hands}`)
  for (const side of ['l', 'r']) assert.ok(shown(end.legs[side].foot).x < f.x - 150, `${side} leg behind him`)
  // the impact squashes him flatter than he settles
  const ks = Array.from({ length: 6 }, (_, i) => at(d, 0.5 + 0.375 + i / 12).flatten?.k ?? 1)
  assert.ok(Math.min(...ks) < 0.47 - 0.05, ks.join())
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'fall', flat: 2 }])] }, 5).join('\n'), /fall flat/)
})

test('draw: dome cuts the body flat along its side on the ground (after the spin), the rest of it round', () => {
  const p = at(dot([]), 0)
  assert.equal(drawn({ ...p, dome: null })['dot-body'].d, CANON.body)
  const d = drawn({ ...p, spin: 90, view: 'down', dome: 52 })['dot-body'].d
  // from the chord's top end, the long way round through the far side, and straight back along the chord
  assert.match(d, /^M357 \d+(\.\d+)? A117 113 0 1 0 357 \d+(\.\d+)? Z$/)
  assert.match(drawn({ ...p, spin: -90, view: 'down', dome: 52 })['dot-body'].d, /^M253 [\d.]+ A117 113 0 1 1 253 [\d.]+ Z$/)
})

test('fall dome: lands face down as a dome (pose sheet 08 #6): flat bottom pressed on the landing point, round top, legs back bent, near glove down in front, far glove out past him', () => {
  const d = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.5, land: { x: 1300, y: 1100 }, dome: 52, flat: 0.97, settle: 0.3 }])
  const end = at(d, 1.5), f = end.flatten
  assert.equal(end.dome, 52)
  assert.equal(f.k, 0.97)
  assert.deepEqual([Math.round(f.x), Math.round(f.y)], [576, 835], 'squashed about the middle of the flat bottom')
  // the flat bottom on the landing point
  const bottom = onPage(end, { x: 305 + 52, y: 512 }, true)
  assert.ok(Math.abs(bottom.x - 1300) < 1 && Math.abs(bottom.y - 1100) < 1, `bottom at ${bottom.x}, ${bottom.y}`)
  // drawn where the page draws it, in drawing units
  const shown = q => { const r = rot(q, { x: 305, y: CANON.feet }, end.spin); return { x: f.x + (r.x - f.x) * (1 + (1 - f.k) / 2), y: f.y - (f.y - r.y) * f.k } }
  // a dome about 0.7 as tall as wide
  const tall = (117 + 52) * f.k, wide = 226 * (1 + (1 - f.k) / 2)
  assert.ok(Math.abs(tall / wide - 0.7) < 0.04, `height share ${tall / wide}`)
  for (const side of ['l', 'r']) {
    const hip = shown(end.legs[side].hip), knee = shown(end.legs[side].knee), foot = shown(end.legs[side].foot)
    assert.ok(hip.x < f.x - 95, `${side} hip on his back side`)
    assert.ok(foot.x < hip.x - 80 && foot.y < f.y && foot.y > f.y - 60, `${side} foot back and low, just off the ground: ${JSON.stringify(foot)}`)
    assert.ok(knee.y > f.y - 75, `${side} knee low, not up in the air (${knee.y})`)
    // bent: the knee off the straight line from hip to foot
    const cross = ((foot.x - hip.x) * (knee.y - hip.y) - (foot.y - hip.y) * (knee.x - hip.x)) / Math.hypot(foot.x - hip.x, foot.y - hip.y)
    assert.ok(Math.abs(cross) > 12, `${side} knee bent (${cross})`)
  }
  const near = shown(end.arms.r.hand), far = shown(end.arms.l.hand)
  // the near arm out from under his bottom-left rim (its shoulder hidden behind him), not across the dome
  const sh = shown(end.shoulders.r)
  assert.notEqual(end.armsFront?.r, true)
  assert.ok(sh.x < f.x - 70 && sh.y > f.y - 20, `near shoulder at the bottom-left rim: ${JSON.stringify(sh)}`)
  assert.ok(near.x < f.x - 100 && near.y > f.y && near.y < f.y + 20, `near glove down in front on the grate: ${JSON.stringify(near)}`)
  assert.ok(far.x > f.x + 113 + 60 && Math.abs(far.y - f.y) < 15, `far glove out past him on the ground: ${JSON.stringify(far)}`)
  // before he lands he is round; the impact squashes him lower than he settles
  assert.equal(at(d, 0.5 + 0.2).dome ?? null, null)
  const ks = Array.from({ length: 6 }, (_, i) => at(d, 0.5 + 0.375 + i / 12).flatten?.k ?? 1)
  assert.ok(Math.min(...ks) < 0.97 - 0.08, ks.join())
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'fall', dome: 200 }])] }, 5).join('\n'), /fall dome/)
})

test('rollOver: from face down onto his back, a little hop, the face showing, arms and legs splayed, lying where he was', () => {
  const d = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.5 }, { at: 1.2, do: 'rollOver', seconds: 0.5, expression: 'exhausted' }])
  const before = at(d, 1.15), hop = at(d, 1.45), end = at(d, 2)
  const low = p => onPage(p, { x: 305, y: 512 }, true).y + 115 * s
  assert.equal(before.view, 'down')
  assert.ok(low(hop) < low(before) - 10 * s, 'he bounces up as he turns over')
  assert.equal(end.view, 'front')
  assert.equal(end.spin, 90)
  // front on (the face in the middle of him, facing up out of the ground), not side on as he walked
  assert.deepEqual([end.turn, end.lean, end.lift], [0, 0, 0])
  assert.ok(Math.abs(low(end) - low(before)) < 1, 'lying on the same spot')
  assert.notEqual(drawn(end)['dot-face'].visibility, 'hidden')
  assert.deepEqual(end.lids, EXPRESSIONS.exhausted.lids)
  for (const side of ['l', 'r']) assert.ok(Math.abs(end.arms[side].hand.x - 305) > 190, `${side} arm out to the side`)
  assert.ok(Math.abs(end.legs.l.foot.x - end.legs.r.foot.x) > 150, 'legs apart')
})

test('walkAway: from behind, walking into the picture: smaller and higher at the end, legs taking turns', () => {
  const d = dot([{ at: 0, do: 'walkAway', x: 700, y: 800, size: 300, seconds: 1 }])
  const mid = at(d, 0.5), end = at(d, 1.2)
  assert.equal(mid.view, 'rear')
  assert.ok(mid.size < 432 && mid.size > 300 && mid.y < 900 && mid.y > 800)
  assert.deepEqual([end.x, end.y, end.size], [700, 800, 300])
  const lifts = Array.from({ length: 12 }, (_, i) => { const p = at(d, i / 12); return p.legs.l.foot.y - p.legs.r.foot.y })
  assert.ok(Math.min(...lifts) < -10 && Math.max(...lifts) > 10, lifts.join())
  // real steps: the feet don't glide into the picture
  plantedOrUp(d, 1)
})

// a drawing point where the page draws it (design px), for a pose with no spin or lean
const design = (p, q) => ({ x: p.x + (q.x - 305) * p.size / 216, y: p.y + (q.y - CANON.feet) * p.size / 216 })
const LEN = side => { const g = CANON.legs[side]; return [Math.hypot(g.bend.x - g.from.x, g.bend.y - g.from.y), Math.hypot(g.to.x - g.bend.x, g.to.y - g.bend.y)] }
// each foot, frame by frame: planted (the same design point for a run of frames), then a short swing (at most 4 frames)
// up off the line between where it stood and where it lands, then planted again. Never sliding along the ground
function plantedOrUp(d, seconds) {
  // (from two frames before it starts, standing, to two after it ends)
  const frames = Array.from({ length: Math.round(seconds * 12) + 5 }, (_, i) => at(d, (i - 2) / 12))
  // the two feet followed frame to frame by where they are (a walk may name its legs over when it stops: seen side on
  // the hips are side by side, so which is which does not show)
  const track = { l: [], r: [] }
  frames.forEach((p, i) => {
    const a = design(p, p.legs.l.foot), b = design(p, p.legs.r.foot)
    if (!i) { track.l.push(a); track.r.push(b); return }
    const pl = track.l[i - 1], pr = track.r[i - 1], d = (x, y) => Math.hypot(x.x - y.x, x.y - y.y)
    if (d(a, pl) + d(b, pr) <= d(a, pr) + d(b, pl)) { track.l.push(a); track.r.push(b) } else { track.l.push(b); track.r.push(a) }
  })
  const swings = {}
  for (const side of ['l', 'r']) {
    const f = track[side], runs = []
    let k = 0
    while (k < f.length) {
      let e = k
      while (e + 1 < f.length && near(f[e + 1], f[k], 1.5)) e++
      if (e > k) runs.push([k, e])
      k = e + 1
    }
    for (let r = 1; r < runs.length; r++) {
      const [, a] = runs[r - 1], [b] = runs[r]
      assert.ok(b - a - 1 <= 4, `${side}: a swing of ${b - a - 1} frames (from frame ${a})`)
      for (let m = a + 1; m < b; m++) {
        const v = (m - a) / (b - a), line = f[a].y + (f[b].y - f[a].y) * v
        assert.ok(f[m].y < line - 3, `${side} frame ${m}: the foot slides along the ground (${f[m].y} vs ${line})`)
      }
    }
    assert.ok(runs.length && runs[0][0] === 0 && runs.at(-1)[1] === f.length - 1, `${side}: planted at the start and the end`)
    swings[side] = runs.length - 1
  }
  return swings
}
test('steps: real steps to a design point (front on, or from behind with away): a foot is planted or lifted, never sliding', () => {
  const side = dot([{ at: 0, do: 'steps', x: 760, seconds: 1 }])
  const sw = plantedOrUp(side, 1)
  assert.ok(sw.l > 0 && sw.r > 0, 'both feet step')
  const end = at(side, 1.1)
  assert.deepEqual([end.x, end.y, end.size, end.turn ?? 0], [760, 900, 432, 0])
  assert.deepEqual(end.legs.l.foot, CANON.legs.l.to)
  // lead r: the right foot goes first (stepping right)
  const right = dot([{ at: 0, do: 'steps', x: 760, seconds: 1, lead: 'r' }])
  plantedOrUp(right, 1)
  const r0 = at(right, 0), r1 = at(right, 1 / 12)
  assert.ok(!near(design(r1, r1.legs.r.foot), design(r0, CANON.legs.r.to), 3), 'the right foot is up first')
  assert.ok(near(design(r1, r1.legs.l.foot), design(r0, CANON.legs.l.to), 1), 'the left one still planted')
  const away = dot([{ at: 0, do: 'steps', x: 700, y: 800, size: 300, seconds: 1, away: true }])
  plantedOrUp(away, 1)
  assert.equal(at(away, 0.5).view, 'rear')
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'steps', x: 5 }])] }, 5).join('\n'), /steps needs/)
})

test('stepDown: a real stair step, front on: knees bend, the lead foot reaches down and lands, the body dips and rises, feet never slide', () => {
  const d = dot([{ at: 0, do: 'stepDown', y: 960, x: 590, size: 440, seconds: 1, lead: 'l' }])
  const frames = Array.from({ length: 13 }, (_, i) => at(d, i / 12))
  const start = frames[0], end = at(d, 1.1)
  const trail0 = design(start, CANON.legs.r.to)
  let landed = null, bent = 0, dipped = false
  frames.forEach((p, i) => {
    const u = i / 12
    for (const side of ['l', 'r']) {
      const hip = CANON.legs[side].from, { knee, foot } = p.legs[side], [a, b] = LEN(side)
      // bones keep their length: the knee bends, the leg never stretches
      assert.ok(Math.abs(Math.hypot(knee.x - hip.x, knee.y - hip.y) - a) < 1, `frame ${i} ${side} thigh length`)
      assert.ok(Math.abs(Math.hypot(foot.x - knee.x, foot.y - knee.y) - b) < 1, `frame ${i} ${side} shin length`)
      if (Math.hypot(foot.x - hip.x, foot.y - hip.y) < 0.9 * (a + b)) bent++
    }
    // the trail foot stays on the upper tread until it lifts
    if (u <= 0.6) assert.ok(near(design(p, p.legs.r.foot), trail0, 1.5), `frame ${i}: the trail foot slid`)
    // once down, the lead foot stays where it landed: on the new tread
    if (u >= 0.6 && u < 1) {
      const f = design(p, p.legs.l.foot)
      if (!landed) { landed = f; assert.ok(Math.abs(f.y - design({ x: 590, y: 960, size: 440 }, CANON.legs.l.to).y) < 1.5, `lands on the tread: ${f.y}`) }
      else assert.ok(near(f, landed, 1.5), `frame ${i}: the lead foot slid`)
    }
    // the body drops below where it ends, then comes back up
    if (u > 0.5 && u < 1 && p.y > 960 + 4) dipped = true
  })
  assert.ok(bent >= 8, `the knees bend (${bent} bent leg frames)`)
  assert.ok(dipped, 'the body dips on landing')
  // on the way the lead foot is up off both treads
  const air = at(d, 4 / 12), lf = design(air, air.legs.l.foot)
  assert.ok(lf.y < trail0.y - 10, `the lead foot lifts first (${lf.y} vs ${trail0.y})`)
  // the arms swing a little, then hang as they were
  const mid = at(d, 6 / 12)
  const moved = side => Math.hypot(mid.arms[side].hand.x - start.arms[side].hand.x, mid.arms[side].hand.y - start.arms[side].hand.y)
  assert.ok(moved('l') > 3 && moved('l') < 30 && moved('r') > 3 && moved('r') < 30, 'the arms swing a little')
  assert.deepEqual([end.x, end.y, end.size], [590, 960, 440])
  assert.equal(end.legs.l.foot.y, CANON.legs.l.to.y)
  assert.deepEqual(end.arms.l.hand, start.arms.l.hand)
  assert.equal(end.turn ?? 0, 0)
})

test('stroll facing left: the feet stay under the body (the gait is not shifted behind it) and each leg keeps its own side at the start', async () => {
  const { poseAt } = await import('../hf/Dot/pose.js')
  const d = { id: 'dot', x: 900, y: 900, size: 400, actions: [{ at: 0, do: 'stroll', seconds: 2, travel: true, facing: -1, turnIn: 0.2, swing: 0 }] }
  const first = poseAt(d, 0, 12)
  assert.ok(first.legs.l.foot.x < first.legs.r.foot.x, 'left leg still on the left at the first frame')
  for (let t = 0.5; t <= 2; t += 0.25) {
    const p = poseAt(d, t, 12), mid = (p.legs.l.foot.x + p.legs.r.foot.x) / 2
    assert.ok(Math.abs(mid - 305) < 70, `feet centred under the hips at ${t}: ${mid}`)
  }
})
