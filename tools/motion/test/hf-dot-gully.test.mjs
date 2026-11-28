// Dot rig, scene 9 (the road gully, 2026-11-27): lying on the grate as scene 8's fall leaves him (domeDown), the same
// seen from above (proneAbove), getting up off the ground (getUp), dusting himself off (dustOff), the grate giving
// under his step (giveWay, plateTilt) and the drop into the pit (dropIn); the handAngle pose field; the helpers.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LEAN_AT, drawDot } from '../hf/Dot/draw.js'
import { ARM, DUST_TIMES, GULLY_MOVES, LEG, bendOf, placeMid, plateTilt, toLocal, toScreen, track } from '../hf/Dot/gully-moves.js'
import { MOVES } from '../hf/Dot/moves.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const SIZE = 330, S = SIZE / 216, LAND = { x: 1222, y: 1000 }, MID = { x: 305, y: 512 }
const dot = (actions, o = {}) => ({ id: 'dot', x: 808, y: 920.6, size: SIZE, tie: true, hands: 'glove', holding: 'nothing', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const st = n => n / 12
const lying = { at: 0, do: 'domeDown', land: LAND, dome: 52, flat: 0.97 }
const middle = p => toScreen(p, MID)
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}
// a limb's length as drawn: the quadratic curve from a through the bend to b
const curve = (a, c, b) => {
  let len = 0, prev = a
  for (let i = 1; i <= 40; i++) {
    const u = i / 40, q = { x: (1 - u) ** 2 * a.x + 2 * u * (1 - u) * c.x + u * u * b.x, y: (1 - u) ** 2 * a.y + 2 * u * (1 - u) * c.y + u * u * b.y }
    len += Math.hypot(q.x - prev.x, q.y - prev.y); prev = q
  }
  return len
}
// the scene's own run of moves
const GET_UP = st(10), DUST = 3, STEP = st(63), LANDS = STEP + 0.5, GO = LANDS + st(8), HINGE = 850
const scene = () => dot([
  lying, { at: GET_UP, do: 'getUp', seconds: 2 }, { at: DUST, do: 'dustOff', seconds: st(23) },
  { at: STEP, do: 'stroll', seconds: 0.5, pace: 3, travel: true, stride: 0.8, turnIn: 0.15, swing: 9 },
  { at: LANDS, do: 'giveWay', hinge: HINGE, seconds: GO - LANDS }, { at: GO, do: 'dropIn', seconds: 1.2 },
])

test('the gully moves are in MOVES and the scene\'s run of them passes the props check', () => {
  for (const name of Object.keys(GULLY_MOVES)) assert.equal(MOVES[name], GULLY_MOVES[name], name)
  assert.deepEqual(Object.keys(GULLY_MOVES).sort(), ['domeDown', 'dropIn', 'dustOff', 'getUp', 'giveWay', 'proneAbove'])
  assert.deepEqual(dotPropProblems({ dots: [scene()] }, 10), [])
})

test('the options are checked', () => {
  const problems = a => dotPropProblems({ dots: [dot([{ at: 0, ...a }])] }, 10).join('\n')
  assert.match(problems({ do: 'proneAbove' }), /proneAbove needs mid/)
  assert.match(problems({ do: 'getUp', seconds: 0.5 }), /getUp seconds must be 1 or more/)
  assert.match(problems({ do: 'getUp', expression: 3 }), /getUp expression/)
  assert.match(problems({ do: 'dustOff', seconds: 1 }), /dustOff seconds must be 1.2 or more/)
  assert.match(problems({ do: 'dustOff', brushes: 1 }), /dustOff brushes/)
  assert.match(problems({ do: 'giveWay' }), /giveWay needs hinge/)
  assert.match(problems({ do: 'giveWay', hinge: 850, seconds: 0.1 }), /giveWay seconds/)
  assert.match(problems({ do: 'dropIn', g: -1 }), /dropIn g/)
  assert.match(problems({ do: 'dropIn', seconds: 0 }), /dropIn seconds/)
})

test('the helpers: toScreen and toLocal undo each other, placeMid puts the middle there, bendOf keeps the limb\'s length, track hits its keys', () => {
  const fig = { x: 700, y: 900, size: SIZE, spin: 37 }
  const q = { x: 250, y: 600 }, back = toLocal(fig, toScreen(fig, q))
  assert.ok(Math.hypot(back.x - q.x, back.y - q.y) < 1e-6)
  assert.deepEqual(toScreen({ x: 700, y: 900, size: 216 }, { x: 305, y: CANON.feet }), { x: 700, y: 900 })
  for (const spin of [0, 90, 200]) {
    const m = middle(placeMid({ x: 1000, y: 500 }, SIZE, spin))
    assert.ok(Math.hypot(m.x - 1000, m.y - 500) < 0.01, `spin ${spin}`)
  }
  for (const d of [40, 90, 130, 150]) {
    const a = { x: 100, y: 100 }, b = { x: 100 + d, y: 100 }, c = bendOf(a, b, ARM, { x: 0, y: 1 })
    assert.ok(c.y > 100, 'bowed the way asked')
    if (d >= 90) assert.ok(Math.abs(curve(a, c, b) - ARM) < ARM * 0.05, `chord ${d}: ${curve(a, c, b)}`)
  }
  const far = bendOf({ x: 0, y: 0 }, { x: 300, y: 0 }, ARM, { x: 0, y: 1 })
  assert.ok(Math.abs(far.y) < 1e-6, 'out of reach the limb is straight')
  const f = track([[0, 5], [0.5, 5], [1, 9]])
  assert.equal(f(-1), 5); assert.equal(f(0.25), 5); assert.equal(f(1), 9); assert.equal(f(2), 9)
  assert.ok(f(0.75) > 5 && f(0.75) < 9)
})

test('domeDown: at once, the pose scene 8\'s trip and fall end on', () => {
  const fell = dot([{ at: 0, do: 'trip', seconds: 0.5 }, { at: 0.5, do: 'fall', seconds: 0.45, land: LAND, dome: 52, flat: 0.97, settle: 0.35 }], { x: 300, y: 900 })
  const a = at(fell, 5), b = at(dot([lying], { x: 300, y: 900 }), 0)
  for (const k of ['spin', 'dome', 'view', 'turn']) assert.equal(b[k], a[k], k)
  for (const k of ['x', 'y']) assert.ok(Math.abs(b[k] - a[k]) < 0.05, `${k}: ${b[k]} against ${a[k]}`)
  assert.deepEqual(b.flatten, a.flatten)
  assert.deepEqual(b.arms, a.arms)
  assert.deepEqual(b.legs, a.legs)
  assert.equal(b.spin, 90)
  // his lowest point is on the land point: the dome's flat side, `dome` under his middle
  const low = toScreen(b, { x: MID.x + 52, y: MID.y })
  assert.ok(Math.abs(low.y * 0.97 + 1000 * 0.03 - 1000) < 4 || Math.abs(low.y - 1000) < 4, `flat side at ${low.y}`)
})

test('proneAbove: from the first frame he lies seen from above, his middle on the point, limbs out both ways', () => {
  const p = at(dot([{ at: 0, do: 'proneAbove', mid: { x: 1000, y: 910 } }], { size: 247.5 }), 0)
  assert.equal(p.view, 'down'); assert.equal(p.spin, 90)
  const m = middle(p)
  assert.ok(Math.hypot(m.x - 1000, m.y - 910) < 0.01)
  const hand = side => toScreen(p, p.arms[side].hand), foot = side => toScreen(p, p.legs[side].foot)
  assert.ok(hand('l').x > 1000 + 117 * 247.5 / 216, 'one hand out past his head')
  assert.ok(foot('l').x < 1000 - 117 * 247.5 / 216 && foot('r').x < 1000 - 117 * 247.5 / 216, 'both feet out behind him')
})

test('getUp: from the lying pose to standing side on, hands and feet planted while they bear weight', () => {
  const d = dot([lying, { at: 1, do: 'getUp', seconds: 2 }])
  const start = at(d, 1), down = at(d, 0)
  for (const k of ['x', 'y', 'spin', 'dome']) assert.equal(start[k], down[k], `starts as he lay: ${k}`)
  // the hands press where they are from the pull's end until they leave the ground; the far foot from when it sets
  const hand = (t, side) => toScreen(at(d, t), at(d, t).arms[side].hand)
  for (const side of ['l', 'r']) {
    const a = hand(1 + 2 * 0.14, side)
    for (let t = 1 + 2 * 0.14; t < 1 + 2 * 0.56; t += st(1)) {
      const b = hand(t, side)
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2.5, `${side} hand stays put at ${t.toFixed(2)}: ${JSON.stringify(a)} ${JSON.stringify(b)}`)
    }
  }
  const toe = t => { const p = at(d, t); return toScreen(p, p.legs.r.foot) }
  const planted = [toe(1 + 2 * 0.62), toe(1 + 2 * 0.8), toe(2.99)]
  // his body comes off the ground: round again, its middle climbing to standing height
  const mid = [1, 1.5, 2, 2.5, 3].map(t => middle(at(d, t)).y)
  assert.ok(mid[1] < mid[0] - 40 && mid[4] < mid[2] - 40, `middle rises: ${mid.map(Math.round)}`)
  assert.ok(planted.every(q => Math.abs(q.y - planted[0].y) < 14), `a foot on the ground as he rises: ${planted.map(q => Math.round(q.y))}`)
  const up = at(d, 3.2)
  assert.equal(up.spin, 0); assert.equal(up.turn, 1); assert.equal(up.dome, 0); assert.equal(up.flatten, null); assert.equal(up.handAngle, null)
  assert.equal(up.y, 1000, 'standing on the ground he lay on')
  assert.deepEqual(up.legs.l.foot, CANON.legs.l.to)
  // he presses down a little before the push (the dome's cut dips, never far), then his underside fills out round
  const cuts = []
  for (let t = 1; t < 1.7; t += st(1)) { const p = at(d, t); if (p.dome > 0) cuts.push(p.dome) }
  assert.ok(Math.min(...cuts) >= 46 && Math.min(...cuts) < 52, `the press: ${cuts}`)
  assert.ok(cuts.at(-1) > 100, `filling out: ${cuts}`)
  const low = cuts.indexOf(Math.min(...cuts))
  for (let i = low + 1; i < cuts.length; i++) assert.ok(cuts[i] >= cuts[i - 1], `after the press the cut only grows: ${cuts}`)
  // his arms keep their length while they push (drawing units)
  for (let t = 1.3; t < 2.1; t += st(1)) {
    const p = at(d, t)
    for (const side of ['l', 'r']) {
      const len = curve(p.shoulders[side], p.arms[side].elbow, p.arms[side].hand)
      assert.ok(len > ARM * 0.7 && len < ARM * 1.2, `${side} arm ${len.toFixed(0)} long at ${t.toFixed(2)}`)   // folded tight under him it draws a little short
    }
  }
})

test('getUp stand: he ends up standing on the point, feet planted there before he rises, arms never longer than an arm', () => {
  const stand = { x: 1139, y: 933 }
  const d = dot([lying, { at: 1, do: 'getUp', seconds: 2, stand }])
  assert.match(dotPropProblems({ dots: [dot([lying, { at: 1, do: 'getUp', stand: 5 }])] }, 10).join('\n'), /getUp stand is/)
  const up = at(d, 3.2)
  assert.equal(up.x, stand.x); assert.equal(up.y, stand.y); assert.equal(up.spin, 0)
  const foot = (t, side) => { const p = at(d, t); return toScreen(p, p.legs[side].foot) }
  for (const side of ['l', 'r']) {
    const end = foot(3.2, side)
    assert.ok(Math.abs(end.y - (stand.y - 3 * S)) < 0.01, 'on the stand point\'s ground line')
    for (let t = 1 + 2 * 0.6; t < 3; t += st(1)) {
      const q = foot(t, side)
      assert.ok(Math.hypot(q.x - end.x, q.y - end.y) < 2.5, `${side} foot planted where he will stand at ${t.toFixed(2)}: ${JSON.stringify(q)}`)
    }
  }
  // without it he stands over his hips on the ground he lay on; with it nothing else of the start changes
  const plain = dot([lying, { at: 1, do: 'getUp', seconds: 2 }])
  assert.equal(at(plain, 3.2).y, 1000)
  assert.deepEqual(at(plain, 1.3), at(d, 1.3))
  for (let t = 1; t < 3; t += st(1)) {
    const p = at(d, t)
    if (!p.shoulders) continue
    for (const side of ['l', 'r']) {
      const len = curve(p.shoulders[side], p.arms[side].elbow, p.arms[side].hand)
      assert.ok(len < ARM * 1.2, `${side} arm ${len.toFixed(0)} long at ${t.toFixed(2)}`)
    }
    for (const side of ['l', 'r']) {
      const len = curve(p.legs[side].hip ?? CANON.side.hips[side], p.legs[side].knee, p.legs[side].foot)
      assert.ok(len < LEG * 1.12, `${side} leg ${len.toFixed(0)} long at ${t.toFixed(2)}`)
    }
  }
})

test('getUp: propped on his arms he shakes with the effort, his hands still planted', () => {
  const d = dot([lying, { at: 1, do: 'getUp', seconds: 2 }])
  const ys = []
  // his body's turn is a smooth way down through the hold; the shake rocks it a step one way, a step the other
  for (let j = 0; j < 6; j++) ys.push(at(d, 1 + 2 * 0.375 + st(j) + 0.001).spin)
  // (a zigzag on a smooth curve: its bend changes side every step)
  const bend = ys.slice(2).map((y, j) => y - 2 * ys[j + 1] + ys[j])
  for (let j = 1; j < bend.length; j++) assert.ok(bend[j] * bend[j - 1] < 0 && Math.abs(bend[j]) > 1, `his body rocks step by step: ${ys} (${bend})`)
  assert.ok(Math.max(...ys) - Math.min(...ys) < 12, `a small shake: ${ys}`)
  const hand = t => { const p = at(d, t); return toScreen(p, p.arms.l.hand) }
  const a = hand(1 + 2 * 0.36), b = hand(1 + 2 * 0.36 + st(3))
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2.5, 'the hand does not shake with him')
})

test('getUp sets handAngle while the palms press, and draw.js turns the glove by it', () => {
  const d = dot([lying, { at: 1, do: 'getUp', seconds: 2 }])
  const p = at(d, 1.6)
  assert.equal(typeof p.handAngle.l, 'number'); assert.equal(typeof p.handAngle.r, 'number')
  const a = drawn(p), b = drawn({ ...p, handAngle: { l: p.handAngle.l + 60, r: p.handAngle.r } }), c = drawn({ ...p, handAngle: null })
  const hands = o => JSON.stringify(Object.entries(o).filter(([k]) => /hand|palm|finger/i.test(k)))
  assert.notEqual(hands(a), hands(b), 'another angle draws another hand')
  assert.notEqual(hands(a), hands(c), 'without it the hand lies along the arm')
})

test('dustOff: he turns front, brushes his flanks below the eyes, shakes, and stands easy', () => {
  const d = dot([lying, { at: 0.5, do: 'getUp', seconds: 2 }, { at: 3, do: 'dustOff', seconds: st(23) }])
  const T = DUST_TIMES({ seconds: st(23) })
  assert.equal(T.brushes, 4); assert.ok(Math.abs(T.turn + 4 * T.stroke - T.dip) < 1e-9); assert.ok(T.dip < T.shake && T.shake < T.rest && T.rest < T.end)
  assert.equal(DUST_TIMES({ brushes: 6 }).brushes, 6)
  assert.equal(at(d, 2.9).turn, 1)
  assert.equal(at(d, 3 + T.turn + 0.05).turn, 0)
  const eyes = Math.max(CANON.eyes.l.cy + CANON.eyes.l.r, CANON.eyes.r.cy + CANON.eyes.r.r)
  const seen = { l: new Set(), r: new Set() }
  for (let t = 3 + T.turn; t < 3 + T.dip; t += st(1)) {
    const p = at(d, t)
    for (const side of ['l', 'r']) {
      assert.ok(p.arms[side].hand.y > eyes, `${side} hand under the eyes at ${t.toFixed(2)} (${p.arms[side].hand.y})`)
      seen[side].add(Math.round(p.arms[side].hand.y))
    }
    assert.ok(p.armsFront.l && p.armsFront.r, 'hands in front of the body')
  }
  assert.ok(seen.l.size >= 3 && seen.r.size >= 3, 'both hands sweep')
  const leans = []
  for (let t = 3 + T.shake; t < 3 + T.rest; t += st(1)) leans.push(at(d, t).lean)
  assert.ok(Math.max(...leans) > 4 && Math.min(...leans) < -4, `the shake goes both ways: ${leans}`)
  const end = at(d, 3 + st(23) + 0.2)
  assert.equal(end.lean, 0); assert.equal(end.tieTilt, 0); assert.deepEqual(end.armsFront, {})
  assert.deepEqual(end.legs.l.foot, CANON.legs.l.to)
})

test('plateTilt: nothing, the drop, the jolt back, then it hangs creaking', () => {
  assert.equal(plateTilt(0), 0)
  assert.ok(plateTilt(st(1)) > plateTilt(st(2)) && plateTilt(st(2)) > 3)
  for (let j = 3; j < 12; j++) assert.ok(Math.abs(plateTilt(st(j)) - 4.2) <= 0.3 && plateTilt(st(j)) !== plateTilt(st(j + 1)), `step ${j}`)
})

test('giveWay: his feet go down with the grate under them, the front foot more, and he holds there', () => {
  const d = scene(), plain = { ...d, actions: d.actions.slice(0, 4) }
  // against the same step on firm ground (the stroll's end pose)
  const before = at(plain, LANDS + 0.2), on = at(d, LANDS + st(1) + 0.01), hold = at(d, LANDS + st(5) + 0.01)
  const foot = (p, side) => toScreen({ x: p.x, y: p.y, size: p.size }, p.legs[side].foot)
  const sides = ['l', 'r'].sort((a, b) => foot(before, a).x - foot(before, b).x), [rear, front] = sides
  for (const p of [on, hold]) {
    const e = p === on ? st(1) : st(5), sin = Math.sin(plateTilt(e) * Math.PI / 180)
    for (const side of sides) {
      const want = Math.max(0, foot(before, side).x - HINGE) * sin
      assert.ok(Math.abs(foot(p, side).y - foot(before, side).y - want) < 2, `${side} foot down ${foot(p, side).y - foot(before, side).y}, the grate ${want}`)
      assert.ok(Math.abs(foot(p, side).x - foot(before, side).x) < 1, 'feet do not slide')
    }
    assert.ok(foot(p, front).y > foot(p, rear).y, 'the front foot is lower')
    assert.ok(p.y > before.y, 'his body comes down with them')
  }
  assert.ok(on.lean > 10, 'pitched forward'); assert.ok(on.arms.l.hand.y < 460 && on.arms.r.hand.y < 460, 'arms flung up')
  assert.equal(at(d, LANDS + 0.2).mouth, 'closed'); assert.equal(at(d, LANDS + 0.5).mouth, 'oh')
  // legs keep their length on the tilted grate
  for (const side of sides) {
    const hip = CANON.side.hips[side], len = curve(hip, hold.legs[side].knee, hold.legs[side].foot)
    assert.ok(len > LEG * 0.85 && len < LEG * 1.2, `${side} leg ${len.toFixed(0)} long`)
  }
})

test('dropIn: free fall from where he stood, pitching forward, never up, the tie trailing behind him', () => {
  const d = scene(), g = 3600
  // as the grate lets go: giveWay's held pose at its end
  const p0 = at({ ...d, actions: d.actions.slice(0, 5) }, GO + 0.2)
  const lean0 = p0.lean ?? 0
  // his middle as he stands leaned: the top of him is turned about the lean point (draw.js LEAN_AT)
  const turned = (q, c, deg) => { const a = deg * Math.PI / 180, x = q.x - c.x, y = q.y - c.y; return { x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) } }
  const m0 = turned(MID, LEAN_AT, lean0)
  const c0 = toScreen({ x: p0.x, y: p0.y, size: p0.size }, { x: m0.x, y: m0.y + (p0.lift ?? 0) })
  let last = c0.y, spin = -1
  for (let j = 1; j <= 7; j++) {
    const t = st(j), p = at(d, GO + t + 0.001), c = middle(p)
    assert.ok(Math.abs(c.y - (c0.y + g * t * t / 2)) < 1.5, `step ${j}: fell ${c.y - c0.y}, gravity ${g * t * t / 2}`)
    assert.ok(Math.abs(c.x - (c0.x + 50 * t)) < 1.5, `step ${j}: drifted ${c.x - c0.x}`)
    assert.ok(c.y > last, 'only down'); last = c.y
    assert.ok(p.spin > spin, 'keeps turning forward'); spin = p.spin
    assert.equal(p.lean, 0)
  }
  assert.ok(at(d, GO + st(1) + 0.001).spin - lean0 < 340 * st(1), 'the turn starts from his lean and picks up')
  assert.ok(spin > 150, `head down by the time he is under (${spin})`)
  const mid = at(d, GO + st(3) + 0.001)
  assert.ok(mid.arms.l.hand.y < 400 && mid.arms.r.hand.y < 400, 'arms up past his head')
  // the tie's end is above its knot on the screen once he falls fast
  const late = at(d, GO + st(5) + 0.001), way = ((late.tieTilt + late.spin) % 360 + 360) % 360
  assert.ok(way > 90 && way < 270, `the tie streams up (${way})`)
  // a slower fall and no turn, by the options
  const slow = dot([lying, { at: 0.5, do: 'getUp', seconds: 2 }, { at: 3, do: 'dropIn', seconds: 1, g: 1000, turn: 0, drift: 0 }])
  const a = middle(at(slow, 3.001)), b = middle(at(slow, 3.501))
  assert.ok(Math.abs(b.y - a.y - 1000 * 0.25 / 2) < 1.5 && Math.abs(b.x - a.x) < 0.5)
  assert.equal(at(slow, 3.501).spin, 0)
})
