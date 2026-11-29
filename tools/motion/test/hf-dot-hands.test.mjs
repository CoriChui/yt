// Dot rig: hands with fingers (owner 2026-11-26, "try b and d in a test shot"): a Dot's hands prop picks the style,
// glove (B: a black palm, four fingers and a thumb) or lines (D: finger lines, no palm); moves set each hand's grip
// (rest, hold, flat), drawn at the arm's end along its last bend
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { drawDot } from '../hf/Dot/draw.js'
import { handShape } from '../hf/Dot/hands.js'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'
import { dotMarkup } from '../hf/Dot/parts.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, expression: 'sitting', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}

test('hands: glove or lines, checked', () => {
  assert.deepEqual(dotPropProblems({ dots: [dot([], { hands: 'glove' })] }, 4), [])
  assert.deepEqual(dotPropProblems({ dots: [dot([], { hands: 'lines' })] }, 4), [])
  assert.match(dotPropProblems({ dots: [dot([], { hands: 'claws' })] }, 4).join('\n'), /hands: "glove" or "lines"/)
})

test('the parts have a palm and fingers for each hand, behind and in front of the body', () => {
  const svg = dotMarkup('dot')
  for (const part of ['palm-l', 'fingers-l', 'palm-r', 'fingers-r', 'palm-l-front', 'fingers-l-front', 'palm-r-front', 'fingers-r-front']) assert.match(svg, new RegExp(`id="dot-${part}"`))
})

test('a glove hand is drawn at the arm end instead of the hook: a palm and five fingers', () => {
  const a = drawn(at(dot([{ at: 0, do: 'tap', x: 520, y: 860, seconds: 3, beats: [1] }], { hands: 'glove' }), 0.5))
  assert.equal(a['dot-hand-l-front'].d, '')
  assert.ok(a['dot-palm-l-front'].d.length > 0, 'a palm')
  assert.equal((a['dot-fingers-l-front'].d.match(/M/g) ?? []).length, 5, 'four fingers and a thumb')
  // without hands the hook is drawn as before and the new parts stay empty
  const plain = drawn(at(dot([{ at: 0, do: 'tap', x: 520, y: 860, seconds: 3, beats: [1] }]), 0.5))
  assert.equal(plain['dot-palm-l-front'].d, '')
})

test('lines hands have no palm, three fingers and a thumb', () => {
  const a = drawn(at(dot([{ at: 0, do: 'tap', x: 520, y: 860, seconds: 3, beats: [1] }], { hands: 'lines' }), 0.5))
  assert.equal(a['dot-palm-l-front'].d, '')
  assert.equal((a['dot-fingers-l-front'].d.match(/M/g) ?? []).length, 4)
})

test('moves set the grips: the tapping hand lies flat, the mug hand holds, others rest', () => {
  const d = dot([{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01 }, { at: 0, do: 'tap', x: 520, y: 860, seconds: 3, beats: [1] }, { at: 1, do: 'drinkCoffee' }], { hands: 'glove' })
  assert.deepEqual(at(d, 0.5).grips, { l: 'flat', r: 'hold' })
  assert.equal(at(d, 1.6).grips.r, 'hold')
  assert.equal(at(dot([], { hands: 'glove' }), 0.5).grips?.l ?? 'rest', 'rest')
})

test('the shape follows the arm: turned along the last bend, the same shape anywhere', () => {
  const a = handShape('glove', 'rest', { x: 100, y: 100 }, 0, false), b = handShape('glove', 'rest', { x: 200, y: 150 }, 0, false)
  const shift = d => d.replace(/-?\d+(\.\d+)?/g, (n, _, i) => n)
  assert.notEqual(a.fingers, b.fingers)
  const firstX = d => Number(d.match(/M(-?[\d.]+)/)[1])
  assert.ok(Math.abs((firstX(b.fingers) - firstX(a.fingers)) - 100) < 0.2, 'moved with the wrist')
  assert.ok(shift(a.palm).length > 0)
  const turned = handShape('glove', 'rest', { x: 100, y: 100 }, 90, false)
  assert.notEqual(turned.fingers, a.fingers)
})

test('an arm drawn from a sheet gets the glove too (no hook), and the brush and comb hands hold', () => {
  const a = drawn(at(dot([{ at: 0, do: 'setExpression', name: 'brushing' }], { hands: 'glove', expression: 'exhausted' }), 0.5))
  for (const s of ['l', 'r']) {
    const arm = a[`dot-arm-${s}`].d || a[`dot-arm-${s}-front`].d
    assert.equal((arm.match(/M/g) ?? []).length, 1, `${s}: one stroke, no hook marks`)
    assert.ok((a[`dot-palm-${s}`].d || a[`dot-palm-${s}-front`].d).length > 0, `${s} has a palm`)
  }
  assert.equal(at(dot([{ at: 0, do: 'setExpression', name: 'brushing' }], { hands: 'glove' }), 0.5).grips.r, 'hold')
  assert.equal(at(dot([{ at: 0, do: 'setExpression', name: 'combing' }], { hands: 'glove' }), 0.5).grips.r, 'hold')
})

test('a lifted finger: its tip goes up on screen, the other fingers stay', () => {
  const flat = handShape('glove', 'flat', { x: 100, y: 100 }, 20, true)
  const up = handShape('glove', 'flat', { x: 100, y: 100 }, 20, true, 1, { i: 1, k: 1 })
  const tips = d => d.split('M').filter(Boolean).map(c => c.trim().split(/[ Q]+/).map(Number)).map(n => ({ x: n[4], y: n[5] }))
  const a = tips(flat.fingers), b = tips(up.fingers)
  assert.ok(b[1].y < a[1].y - 8, `finger 1 tip up (${a[1].y} -> ${b[1].y})`)
  for (const i of [0, 2, 3, 4]) assert.deepEqual(b[i], a[i])
})

test('the drawn hand lifts the finger the pose says', () => {
  const d = dot([{ at: 0, do: 'tap', x: 520, y: 860, seconds: 3, beats: [1] }], { hands: 'glove' })
  const p = at(d, 0.5), down = drawn({ ...p, fingerLift: {} }), up = drawn(p)
  assert.notEqual(up['dot-fingers-l-front'].d, down['dot-fingers-l-front'].d)
  assert.equal(up['dot-palm-l-front'].d, down['dot-palm-l-front'].d, 'the palm stays put')
})

// owner note 2026-11-26: the collar goes with the tie; neither shows before he puts the tie on
test('tie: false hides the collar too; the tie move brings both', () => {
  const none = drawn(at(dot([], { tie: false }), 0.5)), on = drawn(at(dot([]), 0.5))
  assert.equal(none['dot-collar'].visibility, 'hidden')
  assert.equal(none['dot-tie'].visibility, 'hidden')
  assert.equal(on['dot-collar'].visibility, 'inherit')
  const later = drawn(at(dot([{ at: 0.2, do: 'tie' }], { tie: false }), 3))
  assert.equal(later['dot-collar'].visibility, 'inherit')
})

test('several fingers can be lifted at once', () => {
  const flat = handShape('glove', 'flat', { x: 100, y: 100 }, 20, true)
  const up = handShape('glove', 'flat', { x: 100, y: 100 }, 20, true, 1, [{ i: 1, k: 1 }, { i: 2, k: 0.5 }])
  const tips = d => d.split('M').filter(Boolean).map(c => c.trim().split(/[ Q]+/).map(Number)).map(n => n[5])
  const a = tips(flat.fingers), b = tips(up.fingers)
  assert.ok(b[1] < a[1] - 8 && b[2] < a[2] - 3 && b[2] > b[1])
  assert.equal(b[0], a[0])
})
