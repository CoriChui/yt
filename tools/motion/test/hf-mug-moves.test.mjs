// Mug rig, Task 6: the expressions, marks and the eleven moves (sheets/expressions.png and sheets/moves.png,
// owner-approved 2026-12-03). Poses are checked at a move's start, middle and end.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { EXPRESSIONS } from '../hf/Mug/expressions.js'
import { MOVES } from '../hf/Mug/moves.js'
import { MARKS } from '../hf/Mug/parts.mjs'
import { poseAt } from '../hf/Mug/pose.js'
import { mugPropProblems } from '../hf/Mug/scene.mjs'

const opts = { step: 12, boilRate: 8 }
const mugWith = (actions, o = {}) => ({ id: 'mug', x: 600, y: 1000, size: 800, actions, ...o })
const at = (actions, t, o) => poseAt(mugWith(actions, o), t, opts)
const rest = at([], 0)

test('blink: lids closed in the middle, back at the end, 0.15 s by default', () => {
  const a = [{ at: 1, do: 'blink' }]
  assert.equal(MOVES.blink.seconds({}), 0.15)
  assert.deepEqual(at(a, 1 + 1 / 12).lids, { l: 'closed', r: 'closed' })
  assert.deepEqual(at(a, 1.5).lids, rest.lids)
})

test('lookAt: the pupils turn toward a design point and stay', () => {
  const right = at([{ at: 0, do: 'lookAt', x: 1800, y: 300 }], 1)
  assert.ok(right.pupils.l.dx > rest.pupils.l.dx && right.pupils.r.dx > rest.pupils.r.dx)
  const left = at([{ at: 0, do: 'lookAt', x: 0, y: 300 }], 1)
  assert.ok(left.pupils.l.dx < rest.pupils.l.dx)
})

test('setExpression snaps on its step and holds', () => {
  const a = [{ at: 2, do: 'setExpression', name: 'shocked' }]
  assert.equal(at(a, 1.99).expression, 'deadpan')
  assert.equal(at(a, 2).expression, 'shocked')
  assert.equal(at(a, 5).expression, 'shocked')
  assert.match(MOVES.setExpression.problems({ name: 'angry' }).join(), /unknown expression "angry"/)
})

test('shocked: wide-open eyes, small pupils, the shock lines, the mug dropped', () => {
  const p = at([], 0, { expression: 'shocked' })
  assert.deepEqual(p.lids, { l: null, r: null })
  assert.ok(p.pupilR < rest.pupilR)
  assert.ok(p.marks.includes('shock'))
  assert.ok(p.arms.l.hand.y > rest.arms.l.hand.y)
})

test('sip: the mug tips to the face and the eyes close, then all comes back', () => {
  const a = [{ at: 1, do: 'sip' }], len = MOVES.sip.seconds({})
  const mid = at(a, 1 + len / 2)
  assert.equal(mid.mugState, 'tip')
  assert.ok(mid.mugAt.dy < 0)
  assert.deepEqual(mid.lids, { l: 'closed', r: 'closed' })
  const end = at(a, 1 + len + 0.1)
  assert.equal(end.mugState, 'up')
  assert.deepEqual([end.mugAt, end.lids], [rest.mugAt, rest.lids])
})

test('worried then lowerMug shows worried\'s mouth; raiseMug hides it again (review focus 4)', () => {
  const a = [{ at: 1, do: 'setExpression', name: 'worried' }, { at: 2, do: 'lowerMug' }, { at: 3, do: 'raiseMug' }]
  assert.equal(at(a, 1.5).mouth, null)
  const low = at(a, 2 + MOVES.lowerMug.seconds({}))
  assert.equal(low.mugState, 'lowered')
  assert.equal(low.mouth, 'worried')
  assert.ok(low.arms.l.hand.y > rest.arms.l.hand.y)
  const up = at(a, 3 + MOVES.raiseMug.seconds({}))
  assert.equal(up.mugState, 'up')
  assert.equal(up.mouth, null)
})

test('sigh: the shoulders drop and the puff shows, then they come back', () => {
  const a = [{ at: 0, do: 'sigh' }], len = MOVES.sigh.seconds({})
  const mid = at(a, len / 2)
  assert.ok(mid.shoulders > 0)
  assert.ok(mid.extraMarks.includes('sigh'))
  assert.equal(at(a, len + 0.1).shoulders, 0)
})

test('eyeRoll: the pupils go up and come back', () => {
  const a = [{ at: 0, do: 'eyeRoll' }], len = MOVES.eyeRoll.seconds({})
  assert.ok(at(a, len / 2).pupils.l.dy < rest.pupils.l.dy)
  assert.deepEqual(at(a, len + 0.1).pupils, rest.pupils)
})

test('shrug: the shoulders rise, the head sinks, the brows lift, the mug stays held', () => {
  const a = [{ at: 0, do: 'shrug' }], len = MOVES.shrug.seconds({})
  const mid = at(a, len / 2)
  assert.ok(mid.shoulders < 0 && mid.lift > 0 && mid.browLift < 0)
  assert.ok(mid.extraMarks.includes('shrug'))
  assert.equal(mid.mugState, 'up')
  const end = at(a, len + 0.1)
  assert.deepEqual([end.shoulders, end.lift, end.browLift], [0, 0, 0])
})

test('walkTo: x goes from where he stands to the target, the legs step, the mug stays steady', () => {
  const a = [{ at: 0, do: 'walkTo', x: 1200, seconds: 2 }]
  assert.equal(at(a, 0).x, 600)
  assert.equal(at(a, 2.1).x, 1200)
  assert.equal(at(a, 2.1).legs, null)
  const xs = [], legs = new Set()
  for (let i = 1; i < 24; i++) {
    const p = at(a, i / 12)
    xs.push(p.x)
    assert.ok(p.legs, `legs at step ${i}`)
    legs.add(JSON.stringify(p.legs))
    assert.ok(Math.abs(p.bob) <= 10 && p.mugAt.dy === 0, 'the mug moves only with the bob')
  }
  assert.ok(xs.every((x, i) => i === 0 || x >= xs[i - 1]), 'x never goes back')
  assert.ok(legs.size >= 3, 'at least three leg poses')
})

test('talk: on each beat the mug bobs, the brows lift and the steam puffs; still between; no mouth', () => {
  const a = [{ at: 1, do: 'talk', seconds: 3, beats: [0.4, 1.1, 2.2] }]
  for (const b of [0.4, 1.1, 2.2]) {
    const p = at(a, 1 + b)
    assert.ok(p.mugAt.dy < 0 && p.browLift < 0 && p.steam.puff > 0, `beat ${b}`)
    assert.equal(p.mouth, null)
  }
  const between = at(a, 1 + 0.8)
  assert.deepEqual([between.mugAt.dy, between.browLift, between.steam.puff], [0, 0, 0])
})

test('talk refuses a beat outside its own seconds (review focus 5)', () => {
  assert.match(MOVES.talk.problems({ seconds: 3, beats: [3.5] }).join(), /beat 3.5 s is after the talk's 3 s/)
  assert.match(mugPropProblems({ mugs: [mugWith([{ at: 0, do: 'talk', seconds: 3, beats: [3.5] }])] }).join(), /mugs\[0\]\.actions\[0\]: beat 3.5/)
})

test('talk during a sip: the sip owns the mug, the brows still lift on the beat (review focus 3)', () => {
  const a = [{ at: 0.5, do: 'talk', seconds: 3, beats: [1.0] }, { at: 1, do: 'sip' }]
  const sipOnly = at([{ at: 1, do: 'sip' }], 1.5)
  const both = at(a, 1.5)
  assert.deepEqual(both.mugAt, sipOnly.mugAt)
  assert.ok(both.browLift < 0)
})

test('every move and expression is accepted by the props check', () => {
  const options = { lookAt: { x: 0, y: 0 }, setExpression: { name: 'smug' }, walkTo: { x: 900, seconds: 2 }, talk: { seconds: 2, beats: [0.5] } }
  for (const name of Object.keys(MOVES)) assert.deepEqual(mugPropProblems({ mugs: [mugWith([{ at: 0, do: name, ...(options[name] ?? {}) }])] }), [], name)
  for (const name of Object.keys(EXPRESSIONS)) assert.deepEqual(mugPropProblems({ mugs: [mugWith([], { expression: name })] }), [], name)
  assert.deepEqual(Object.keys(MOVES).sort(), ['blink', 'eyeRoll', 'lookAt', 'lowerMug', 'raiseMug', 'setExpression', 'shrug', 'sigh', 'sip', 'talk', 'walkTo'])
})

// final review fixes (2026-12-03)
test('a talk puff with the mug lowered sits on the lowered steam, not above the head', () => {
  const p = at([{ at: 0, do: 'talk', seconds: 2, beats: [0.5] }], 0.5, { mug: 'lowered' })
  assert.ok(p.extraMarks.includes('puffLow') && !p.extraMarks.includes('puff'))
  const ys = [...MARKS.puffLow.d.matchAll(/M[\d.]+ ([\d.]+)/g)].map(m => Number(m[1]))
  assert.ok(ys.every(y => y > 300 && y < 420), `puffLow starts at y ${ys}`)
  assert.ok(at([{ at: 0, do: 'talk', seconds: 2, beats: [0.5] }], 0.5).extraMarks.includes('puff'))
})

test('a second lookAt replaces the first, and a look in front comes back to the middle', () => {
  const lr = at([{ at: 0, do: 'lookAt', x: 1800, y: 300 }, { at: 1, do: 'lookAt', x: 0, y: 300 }], 2)
  assert.ok(lr.pupils.l.dx <= -9, `dx ${lr.pupils.l.dx}`)
  assert.ok(Math.abs(lr.pupils.l.dy - rest.pupils.l.dy) <= 6)
  const eyeY = 1000 - (975 - 271.8) * 800 / 867
  const back = at([{ at: 0, do: 'lookAt', x: 1800, y: 300 }, { at: 1, do: 'lookAt', x: 600, y: eyeY }], 2)
  assert.ok(Math.abs(back.pupils.l.dx - rest.pupils.l.dx) < 0.5)
})

test('a look holds through an expression change', () => {
  const p = at([{ at: 0, do: 'lookAt', x: 1800, y: 300 }, { at: 1, do: 'setExpression', name: 'smug' }], 2)
  const smug = at([], 0, { expression: 'smug' })
  assert.ok(p.pupils.l.dx > smug.pupils.l.dx + 5)
})

test('raiseMug with the mug already up, or lowerMug with it down, does nothing', () => {
  for (const t of [0.05, 0.15, 0.25, 0.35]) {
    assert.deepEqual(at([{ at: 0, do: 'raiseMug' }], t).mugAt, rest.mugAt)
    const low = at([{ at: 0, do: 'lowerMug' }], t, { mug: 'lowered' })
    assert.deepEqual([low.mugState, low.mugAt], ['lowered', rest.mugAt])
  }
})
