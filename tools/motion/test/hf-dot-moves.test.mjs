// Dot rig, Task 6: the moves and expressions, from the owner-approved sheets (channels/story/dot/sheets/, 2026-11-25).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { EXPRESSIONS } from '../hf/Dot/expressions.js'
import { GULLY_MOVES } from '../hf/Dot/gully-moves.js'
import { MOVES } from '../hf/Dot/moves.js'
import { HOME_MOVES } from '../hf/Dot/home-moves.js'
import { OUTDOOR_MOVES } from '../hf/Dot/outdoor-moves.js'
import { SEWER_MOVES } from '../hf/Dot/sewer-moves.js'
import { STREET_MOVES } from '../hf/Dot/street-moves.js'
import { CANON, dotMarkup } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const S = 12
const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, actions, ...o })
const at = (d, t) => poseAt(d, t, S)
const closed = side => CANON.eyes[side].cy + CANON.eyes[side].r

test('there are the six approved expressions, the twelve episode poses and every move', () => {
  assert.deepEqual(Object.keys(EXPRESSIONS).sort(), ['annoyed', 'asleep', 'asleepSmile', 'awkward', 'brushing', 'combing', 'content', 'determined', 'edgeOn', 'exhausted', 'eyeRoll', 'faceDown', 'floating', 'neutral', 'oneEyeOpen', 'panic', 'playing', 'rear', 'sceptical', 'shakingOff', 'shocked', 'sideEye', 'sitting', 'smirk'])
  assert.deepEqual(Object.keys(MOVES).sort(), ['blink', 'brush', 'click', 'comb', 'drinkCoffee', 'eyeRoll', 'hold', 'lean', 'lookAt', 'melt', 'moveTo', 'nod', 'onKnees', 'pickUp', 'play', 'point', 'putDown', 'reachDown', 'react', 'setDown', 'setExpression', 'shrug', 'sigh', 'sit', 'slap', 'squint', 'stand', 'talk', 'tap', 'tie', 'turn', 'walkTo', 'wash', ...Object.keys(STREET_MOVES), ...Object.keys(OUTDOOR_MOVES), ...Object.keys(SEWER_MOVES), ...Object.keys(HOME_MOVES), ...Object.keys(GULLY_MOVES)].sort())
})

test('blink: lids shut in the middle, the expression lids again at the end; 0.15 s by default', () => {
  assert.equal(MOVES.blink.seconds({}), 0.15)
  const d = dot([{ at: 1, do: 'blink' }])
  const mid = at(d, 1.08)
  assert.ok(mid.lids.l >= closed('l') - 2 && mid.lids.r >= closed('r') - 2, JSON.stringify(mid.lids))
  assert.deepEqual(at(d, 1.25).lids, EXPRESSIONS.neutral.lids)
})

test('setExpression snaps at its start, with no in-between step, and holds', () => {
  const d = dot([{ at: 2, do: 'setExpression', name: 'shocked' }])
  assert.equal(at(d, 1.99).expression, 'neutral')
  assert.equal(at(d, 2).expression, 'shocked')
  assert.deepEqual(at(d, 2).brows, EXPRESSIONS.shocked.brows)
  assert.equal(at(d, 5).mouth, EXPRESSIONS.shocked.mouth)
})

test('walkTo: from x 600 to 1200 in 2 s, a foot planted on every step, back to standing at the end', () => {
  const d = dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }])
  assert.equal(at(d, 0).x, 600)
  assert.equal(at(d, 2).x, 1200)
  const poses = new Set()
  for (let k = 0; k < 24; k++) {
    const p = at(d, k / S)
    assert.ok(Math.max(p.legs.l.foot.y, p.legs.r.foot.y) >= 775, `step ${k}: no foot on the ground`)
    poses.add(JSON.stringify(p.legs))
  }
  assert.ok(poses.size >= 3, 'the walk shows its three poses')
  // in-betweens: the legs move on every step, never held while walking (owner note 2026-11-25: no hard cuts)
  for (let k = 1; k < 23; k++) assert.notDeepEqual(at(d, k / S).legs, at(d, (k - 1) / S).legs, `step ${k} holds the legs`)
  // both knees lift in a stride, not only the right one
  const lifted = side => Array.from({ length: 24 }, (_, k) => at(d, k / S).legs[side].foot.y).some(y => y < 740)
  assert.ok(lifted('l') && lifted('r'), 'each leg takes its turn')
  assert.deepEqual(at(d, 2.5).legs.l.foot, CANON.legs.l.to)
})

test('talk: the mouth never holds one shape more than 4 steps running and is closed on the last step', () => {
  const d = dot([{ at: 0, do: 'talk', seconds: 3 }])
  let run = 0, last = null
  const shapes = new Set()
  for (let k = 0; k < 36; k++) {
    const m = at(d, k / S).mouth
    shapes.add(m)
    run = m === last ? run + 1 : 1
    last = m
    assert.ok(run <= 4, `step ${k}: "${m}" ${run} steps running`)
  }
  assert.deepEqual([...shapes].sort(), ['closed', 'small', 'wide'])
  assert.equal(at(d, 35 / S).mouth, 'closed')
  assert.equal(at(d, 3.2).mouth, 'neutral', 'after talking the expression mouth is back')
})

// owner note 2026-11-28: the mouth matches the sound: a lip-sync string, one letter per step (c closed, s small, w wide, o oh)
test('talk mouths: the mouth follows the lip-sync string step by step, then the expression mouth is back', () => {
  const d = dot([{ at: 1, do: 'talk', seconds: 0.5, mouths: 'cswwoosc' }])
  const got = [0, 1, 2, 3, 4, 5].map(k => at(d, 1 + k / S).mouth)
  assert.deepEqual(got, ['closed', 'small', 'wide', 'wide', 'oh', 'oh'])
  assert.equal(at(d, 1.6).mouth, 'neutral')
})

// owner note 2026-11-28: the alarm groan outlasted the mouth, a face change mid-line took the mouth back
test('talk mouths: a face change during the line keeps the lip-sync mouth until the line ends', () => {
  const d = dot([{ at: 0, do: 'talk', seconds: 1, mouths: 'wwwwwwwwwwwc' }, { at: 0.5, do: 'setExpression', name: 'exhausted', faceOnly: true }])
  assert.equal(at(d, 0.75).mouth, 'wide')
  assert.equal(at(d, 0.75).lids.l, at(dot([{ at: 0, do: 'setExpression', name: 'exhausted', faceOnly: true }]), 0.75).lids.l, 'the rest of the face changes')
  assert.equal(at(d, 1.2).mouth, at(dot([{ at: 0, do: 'setExpression', name: 'exhausted', faceOnly: true }]), 1.2).mouth, 'after the line the new face has its mouth')
})

test('talk mouths: an unknown letter is a problem', () => {
  assert.ok(dotPropProblems({ dots: [dot([{ at: 0, do: 'talk', seconds: 1, mouths: 'csx' }])] }, 10).some(p => /talk mouths/.test(p)))
  assert.deepEqual(dotPropProblems({ dots: [dot([{ at: 0, do: 'talk', seconds: 1, mouths: 'cswo' }])] }, 10), [])
})

test('lookAt turns the pupils toward the point and holds', () => {
  const d = dot([{ at: 0.5, do: 'lookAt', x: 1800, y: 700 }])
  assert.equal(at(d, 0.4).pupils.l.dx, 0)
  assert.ok(at(d, 0.5).pupils.l.dx > 3 && at(d, 2).pupils.r.dx > 2)
})

test('point raises the free arm toward the point', () => {
  const d = dot([{ at: 0, do: 'point', x: 0, y: 500 }])
  const before = at({ ...d, actions: [] }, 1).arms.l.hand
  const p = at(d, 1).arms.l
  assert.ok(p.hand.x < before.x - 20 && p.hand.y < before.y - 40, JSON.stringify(p.hand))
  assert.equal(p.hook, false)
})

test('shrug lifts both hands and the body, then settles back', () => {
  const d = dot([{ at: 0, do: 'shrug' }])
  const still = at(dot([]), 0)
  const mid = at(d, MOVES.shrug.seconds({}) / 2)
  assert.ok(mid.arms.l.hand.y < still.arms.l.hand.y - 60 && mid.lift < 0)
  assert.deepEqual(at(d, MOVES.shrug.seconds({}) + 0.1).arms, still.arms)
})

test('eyeRoll shows the eye-roll face while it runs, then the expression comes back', () => {
  const d = dot([{ at: 1, do: 'eyeRoll' }], { expression: 'sceptical' })
  assert.deepEqual(at(d, 1.3).pupils, EXPRESSIONS.eyeRoll.pupils)
  assert.deepEqual(at(d, 1 + MOVES.eyeRoll.seconds({}) + 0.1).pupils, EXPRESSIONS.sceptical.pupils)
})

test('drinkCoffee brings the mug to the mouth with the eyes half shut, then back down', () => {
  const d = dot([{ at: 0, do: 'drinkCoffee' }])
  const n = MOVES.drinkCoffee.seconds({})
  const sip = at(d, n / 2)
  assert.ok(sip.arms.r.hand.y > 560 && sip.arms.r.hand.x < 360, JSON.stringify(sip.arms.r.hand))
  assert.ok(sip.lids.l > EXPRESSIONS.neutral.lids.l)
  assert.equal(sip.mug.held, true)
  assert.deepEqual(at(d, n + 0.1).arms.r.hand, CANON.arms.r.to)
})

test('melt goes from Dot to half melted to a puddle and stays melted', () => {
  const d = dot([{ at: 0, do: 'melt', seconds: 2 }])
  assert.equal(at(d, 0).melt, 0)
  const half = at(d, 1).melt, full = at(d, 2).melt
  assert.ok(half > 0.3 && half < 0.7, String(half))
  assert.equal(full, 1)
  assert.equal(at(d, 4).melt, 1)
  assert.equal(at(d, 4).mug.held, false, 'the mug is left standing')
})

test('overlap: a blink during an eye roll shuts the lids while the pupils keep rolling', () => {
  const d = dot([{ at: 0.8, do: 'eyeRoll' }, { at: 1, do: 'blink' }])
  const p = at(d, 1.08)
  assert.ok(p.lids.l >= closed('l') - 2)
  assert.deepEqual(p.pupils, EXPRESSIONS.eyeRoll.pupils)
})

test('every move is accepted by the props check, and a move past the shot is refused', () => {
  for (const name of Object.keys(MOVES)) {
    const a = { at: 0, do: name, name: 'shocked', x: 800, y: 500, seconds: name === 'dustOff' ? 1.5 : name === 'thinkChin' ? 2.4 : 1, item: name === 'pickUp' ? 'remote' : 'mug', on: true, to: name === 'turn' ? 'away' : name === 'roll' ? 'edge' : name === 'standUp' ? 'stand' : name === 'climbOnto' ? { x: 800, y: 500 } : 5, beats: [0.5], depth: 300, path: [{ x: 0, y: 0 }, { x: 10, y: 5 }], dx: 10, dy: 5, turns: 360, roll: 20, drift: 30, amp: 10, edge: { x: 800, y: 500 }, mid: { x: 800, y: 500 }, hinge: 400, frames: [{ t: 0, c: { x: 800, y: 500 } }, { t: 1, c: { x: 800, y: 500 } }] }
    assert.deepEqual(dotPropProblems({ dots: [dot([a])] }, 10), [], name)
  }
  assert.match(dotPropProblems({ dots: [dot([{ at: 1.5, do: 'walkTo', x: 900, seconds: 1 }])] }, 2).join('\n'), /ends at 2\.5 s, after the shot's 2 s/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'setExpression', name: 'smug' }])] }, 2).join('\n'), /unknown expression "smug"/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'walkTo' }])] }, 2).join('\n'), /walkTo needs x and seconds/)
})

test('an expression brings its sheet pose: arms as drawn, the mug where the sheet puts it or put away', () => {
  const sc = at(dot([{ at: 0, do: 'setExpression', name: 'sceptical' }]), 1)
  assert.equal(sc.arms.r.path, 'M412 540 L452 575 L405 596')
  assert.equal(sc.mug.visible, false)
  const sh = at(dot([{ at: 0, do: 'setExpression', name: 'shocked' }]), 1)
  assert.deepEqual({ held: sh.mug.held, dx: sh.mug.dx, dy: sh.mug.dy, rot: sh.mug.rot, steam: sh.mug.steam }, { held: false, dx: 23, dy: -92, rot: 35, steam: false })
  assert.ok(sh.extras.length > 0, 'the mug flies with motion lines')
  const ex = at(dot([], { expression: 'exhausted' }), 0)
  assert.deepEqual([ex.mug.dx, ex.mug.dy, ex.mug.rot], [-29, 288, 8])
})

test('setExpression with faceOnly changes the face and keeps the body', () => {
  const still = at(dot([]), 1)
  const p = at(dot([{ at: 0, do: 'setExpression', name: 'sceptical', faceOnly: true }]), 1)
  assert.deepEqual(p.arms, still.arms)
  assert.deepEqual(p.mug, still.mug)
  assert.equal(p.mouth, 'sceptical')
})

test('a move that takes an arm drops the drawn sheet arm', () => {
  const p = at(dot([{ at: 0, do: 'setExpression', name: 'sceptical' }, { at: 0.1, do: 'shrug' }]), 0.4)
  assert.equal(p.arms.r.path, null)
  const w = at(dot([{ at: 0, do: 'setExpression', name: 'eyeRoll' }, { at: 0.1, do: 'walkTo', x: 900, seconds: 1 }]), 0.5)
  assert.equal(w.arms.l.path, null)
})

test('the sip draws the mug in front of the face, and behind again after', () => {
  const d = dot([{ at: 0, do: 'drinkCoffee' }])
  assert.equal(at(d, 0.8).mug.front, true)
  assert.equal(at(d, 2).mug.front, false)
})

test('half melted Dot frowns; the puddle has no mouth and keeps the mug in view after any expression', () => {
  const d = dot([{ at: 0, do: 'setExpression', name: 'sceptical' }, { at: 0, do: 'melt', seconds: 2 }])
  assert.equal(at(d, 1).mouth, 'frown')
  assert.equal(at(d, 2).mouth, 'none')
  assert.equal(at(d, 2).mug.visible, true)
})

// owner note 2026-11-25: Dot stays drawn from the front, but looks where it walks and leans that way a little
test('walkTo: the pupils look the way Dot walks and the body leans that way, both back to the front when it stops', () => {
  const before = at(dot([]), 0)
  const right = at(dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }]), 1)
  const left = at(dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2 }]), 1)
  for (const side of ['l', 'r']) {
    assert.ok(right.pupils[side].dx > before.pupils[side].dx + 4, `walking right, the ${side} pupil looks right`)
    assert.ok(left.pupils[side].dx < before.pupils[side].dx - 4, `walking left, the ${side} pupil looks left`)
  }
  assert.ok(right.lean > 1 && right.lean <= 5, `leans right a little (${right.lean})`)
  assert.ok(left.lean < -1 && left.lean >= -5, `leans left a little (${left.lean})`)
  assert.equal(before.lean, 0)
  const after = at(dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }]), 2.1)
  assert.equal(after.lean, 0)
  assert.deepEqual(after.pupils, before.pupils)
  // it eases in and out, no snap: the first step and the last step lean less than the middle
  const d = dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }])
  assert.ok(Math.abs(at(d, 1 / S).lean) < right.lean && Math.abs(at(d, 2 - 1 / S).lean) < right.lean)
})

test('walkTo: a lookAt during the walk wins over the walk\'s look', () => {
  const d = dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }, { at: 0.5, do: 'lookAt', x: 0, y: 900 }])
  assert.ok(at(d, 1).pupils.l.dx < at(dot([]), 0).pupils.l.dx)
})

test('drawDot: a lean turns the top about the body\'s foot and the shoulders go with it', async () => {
  const { drawDot } = await import('../hf/Dot/draw.js')
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  const doc = { getElementById: id => el(id) }
  const p = at(dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }]), 1)
  drawDot(doc, 'dot', p)
  assert.match(attrs['dot-top'].transform, /rotate\((\d|\.)+ 305 612\)/)
  // the left arm's shoulder (200, 535) turns right with the body, so the arm no longer starts there
  assert.doesNotMatch(attrs['dot-arm-l'].d, /^M200 535/)
  drawDot(doc, 'dot', at(dot([]), 0))
  assert.doesNotMatch(attrs['dot-top'].transform, /rotate/)
})

// owner pick 2026-11-25: walking uses side view C (sheets: ~/Movies/yt/scratch/dot-side/side-drafts.png), both eyes
// pushed to the front, the small eye peeking behind the big one; standing, talking and expressions stay front-on
test('walkTo: Dot turns to the side to walk (eased over a few steps) and back to the front when it stops', () => {
  const r = dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }])
  assert.equal(at(dot([]), 0).turn, 0)
  assert.equal(at(r, 1).turn, 1)
  assert.equal(at(r, 1).facing, 1)
  assert.equal(at(dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2 }]), 1).facing, -1)
  const first = at(r, 1 / S).turn
  assert.ok(first > 0 && first < 1, `the turn has in-betweens (${first})`)
  assert.equal(at(r, 2.1).turn, 0)
})

test('drawDot: side view C puts the face, hips and toes to the walking side; facing left mirrors it', async () => {
  const { drawDot } = await import('../hf/Dot/draw.js')
  const draw = p => {
    const attrs = {}
    const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
    drawDot({ getElementById: el }, 'dot', p, { boil: false })
    return attrs
  }
  const right = draw(at(dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }]), 1))
  assert.match(right['dot-eye-l'].d, /^M32\d/, 'the big eye moves to x 350 (its edge near 323)')
  assert.match(right['dot-leg-l'].d, /^M298 613/)
  assert.match(right['dot-foot-l'].d, /l32 3$/)
  const left = draw(at(dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2 }]), 1))
  assert.match(left['dot-leg-l'].d, /^M312 613/)
  assert.match(left['dot-foot-l'].d, /l-32 3$/)
  assert.match(left['dot-foot-r'].d, /l-32 3$/)
})

test('dotMarkup: the small eye is drawn before the big one, so it goes behind it in the side view', () => {
  const m = dotMarkup('dot')
  assert.ok(m.indexOf('id="dot-eye-r"') < m.indexOf('id="dot-eye-l"'))
})

// owner note 2026-11-25: Dot does not always carry the coffee; it can be empty handed (other things are drawings to come)
const drawn = async p => {
  const { drawDot } = await import('../hf/Dot/draw.js')
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}

test('holding: the mug by default; "nothing" hides it and hangs the right arm as the sheet draws it', async () => {
  assert.equal(at(dot([]), 0).holding, 'mug')
  assert.equal((await drawn(at(dot([]), 0)))['dot-mug'].visibility, 'visible')
  const p = at(dot([], { holding: 'nothing' }), 0)
  assert.equal(p.holding, 'nothing')
  assert.match(p.arms.r.path, /^M410 530/)
  assert.equal((await drawn(p))['dot-mug'].visibility, 'hidden')
})

test('holding nothing: no expression or melt brings a mug back, and the shocked mug lines go too', async () => {
  for (const acts of [[{ at: 0, do: 'setExpression', name: 'shocked' }], [{ at: 0, do: 'melt', seconds: 1 }]]) {
    const p = at(dot(acts, { holding: 'nothing' }), 1.5)
    assert.equal((await drawn(p))['dot-mug'].visibility, 'hidden', JSON.stringify(acts))
    assert.equal(p.extras, '')
  }
})

test('holding nothing: both arms swing in the walk; with the mug the mug hand stays put', () => {
  const hands = o => new Set(Array.from({ length: 8 }, (_, k) => JSON.stringify(at(dot([{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }], o), 0.5 + k / S).arms.r.hand)))
  assert.equal(hands({}).size, 1)
  assert.ok(hands({ holding: 'nothing' }).size >= 4)
})

test('hold: changes what Dot holds at its time, with a snap', async () => {
  const d = dot([{ at: 1, do: 'hold', item: 'nothing' }, { at: 2, do: 'hold', item: 'mug' }])
  assert.equal(at(d, 0.5).holding, 'mug')
  assert.equal(at(d, 1.5).holding, 'nothing')
  assert.equal((await drawn(at(d, 1.5)))['dot-mug'].visibility, 'hidden')
  assert.deepEqual(at(d, 2.5).arms.r, at(dot([]), 0).arms.r)
  assert.equal((await drawn(at(d, 2.5)))['dot-mug'].visibility, 'visible')
})

test('props: holding and hold name a known item; a sip needs the mug in hand', () => {
  assert.match(dotPropProblems({ dots: [dot([], { holding: 'phone' })] }, 2).join('\n'), /unknown item "phone" \(known: mug, nothing, remote, pad\)/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'hold', item: 'hat' }])] }, 2).join('\n'), /unknown item "hat"/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'drinkCoffee' }], { holding: 'nothing' })] }, 2).join('\n'), /drinkCoffee needs the mug in hand/)
  assert.deepEqual(dotPropProblems({ dots: [dot([{ at: 0, do: 'hold', item: 'mug' }, { at: 0.2, do: 'drinkCoffee' }], { holding: 'nothing' })] }, 2), [])
})

test('dotMarkup: line scales every stroke width, and leaves the drawing at 1 by default', () => {
  const widths = s => [...s.matchAll(/stroke-width="([\d.]+)"/g)].map(m => Number(m[1]))
  const base = widths(dotMarkup('dot')), thin = widths(dotMarkup('dot', { line: 0.5 }))
  assert.ok(base.length > 5)
  assert.deepEqual(widths(dotMarkup('dot', { line: 1 })), base)
  assert.deepEqual(thin, base.map(w => w * 0.5))
})

test('props: line must be a number from 0.2 to 3', () => {
  const dot = { id: 'dot', x: 900, y: 900, size: 300, actions: [] }
  assert.deepEqual(dotPropProblems({ dots: [{ ...dot, line: 0.55 }] }), [])
  assert.match(dotPropProblems({ dots: [{ ...dot, line: 0 }] }).join(), /line/)
  assert.match(dotPropProblems({ dots: [{ ...dot, line: 'thin' }] }).join(), /line/)
})

test('onKnees: both gloves land on the knees and stay there', () => {
  const d = dot([{ at: 0, do: 'onKnees', seconds: 0.4 }])
  const a = at(d, 0), b = at(d, 0.5)
  assert.notDeepEqual(a.arms.l.hand, b.arms.l.hand)
  assert.deepEqual(at(d, 0.5).arms, at(d, 2).arms)
})

test('reachDown: the right hand goes down to the point and holds', () => {
  const d = dot([{ at: 0, do: 'reachDown', x: 800, y: 1100, seconds: 0.6 }])
  const a = at(d, 0), b = at(d, 0.7)
  assert.notDeepEqual(a.arms.r.hand, b.arms.r.hand)
  assert.deepEqual(at(d, 0.7).arms.r, at(d, 2).arms.r)
})

test('sit with fling: the arms go out wide on the way down; stand with arc 0 does not hop', () => {
  const d = dot([{ at: 0, do: 'sit', x: 600, y: 1000, seconds: 0.7, arc: 70, fling: true }, { at: 1, do: 'stand', x: 600, y: 900, seconds: 0.5, arc: 0 }])
  const mid = at(d, 0.35), end = at(d, 0.7)
  assert.ok(mid.arms.l.hand.x < mid.arms.r.hand.x)
  assert.ok(end.y >= 900)
  for (let t = 1; t <= 1.5; t += 0.05) assert.ok(at(d, t).y >= 900 - 1e-6, `no hop at ${t}`)
})
