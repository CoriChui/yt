// Dot rig: richer faces (owner 2026-11-26): annoyed, determined, sideEye and panic, and the brow tilt they need.
// A tilt is in degrees; positive drops the INNER end of a brow (toward the nose), negative lifts it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { drawDot } from '../hf/Dot/draw.js'
import { EXPRESSIONS } from '../hf/Dot/expressions.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'

const NEW = ['annoyed', 'determined', 'sideEye', 'panic']
const dot = (expression, actions = []) => ({ id: 'dot', x: 600, y: 900, size: 400, expression, actions })
const at = (d, t = 1) => poseAt(d, t, 12)

// a stand-in document: every part exists and keeps the attributes drawDot sets on it
function fakeDoc() {
  const parts = {}
  const el = id => (parts[id] ??= { attrs: {}, setAttribute(k, v) { this.attrs[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {}, nextSibling: null })
  return { parts, getElementById: el }
}
const drawn = pose => { const doc = fakeDoc(); drawDot(doc, 'dot', pose); return doc.parts }
// where a drawn brow's two ends are, after its transform (rotate(a cx cy) is the only kind a tilt adds)
function ends(parts, side) {
  const b = parts[`dot-brow-${side}`].attrs
  const n = b.d.match(/-?\d+(\.\d+)?/g).map(Number)
  let pts = [{ x: n[0], y: n[1] }, { x: n[n.length - 2], y: n[n.length - 1] }]
  const m = /rotate\((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\)/.exec(b.transform ?? '')
  if (m) {
    const a = Number(m[1]) * Math.PI / 180, cx = Number(m[2]), cy = Number(m[3])
    pts = pts.map(p => ({ x: cx + (p.x - cx) * Math.cos(a) - (p.y - cy) * Math.sin(a), y: cy + (p.x - cx) * Math.sin(a) + (p.y - cy) * Math.cos(a) }))
  }
  // the inner end is the one nearer the middle of the face (x 303)
  const [a, b2] = pts.sort((p, q) => Math.abs(p.x - 303) - Math.abs(q.x - 303))
  return { inner: a, outer: b2 }
}

test('each new expression exists, resolves and is set by setExpression faceOnly', () => {
  for (const name of NEW) {
    assert.ok(EXPRESSIONS[name], name)
    const p = at(dot('sitting', [{ at: 0, do: 'setExpression', name, faceOnly: true }]))
    assert.equal(p.expression, name)
    assert.deepEqual(p.brows, EXPRESSIONS[name].brows)
    assert.equal(p.mouth, EXPRESSIONS[name].mouth)
    assert.equal(p.view, 'front')
    assert.ok(p.legs.l.knee.x === 250 && p.arms.l.path, `${name} keeps the sitting body`)
  }
})

test('brow tilt: annoyed and determined drop the inner ends, panic lifts them, the others stay level', () => {
  const tilt = n => at(dot(n)).browTilt
  for (const n of ['annoyed', 'determined']) { assert.ok(tilt(n).l > 8 && tilt(n).r > 8, n) }
  assert.ok(tilt('panic').l < -8 && tilt('panic').r < -8)
  for (const n of ['neutral', 'sceptical', 'shocked', 'content', 'sitting']) assert.deepEqual(tilt(n), { l: 0, r: 0 }, n)
})

test('drawn tilt has the right sign on both brows, and the brow stays on the head', () => {
  for (const [n, sign] of [['annoyed', 1], ['determined', 1], ['panic', -1]]) {
    const parts = drawn(at(dot(n)))
    for (const side of ['l', 'r']) {
      const { inner, outer } = ends(parts, side)
      assert.ok(sign * (inner.y - outer.y) > 6, `${n} ${side}: inner ${inner.y.toFixed(1)} outer ${outer.y.toFixed(1)}`)
      // above its eye, below the top of the head (the body's top is y 404)
      for (const p of [inner, outer]) assert.ok(p.y > 415 && p.y < CANON.eyes[side].cy, `${n} ${side} brow end y ${p.y.toFixed(1)}`)
    }
  }
})

test('pupils stay inside the eye and visible below the lid', () => {
  for (const name of NEW) {
    const e = EXPRESSIONS[name]
    for (const side of ['l', 'r']) {
      const c = CANON.eyes[side], pr = c.pupil.r, r = e.radii[side]
      const px = c.pupil.x + e.pupils[side].dx, py = c.pupil.y + e.pupils[side].dy
      assert.ok(Math.hypot(px - c.cx, py - c.cy) + pr <= r + 0.01, `${name} ${side} pupil inside the eye`)
      const lid = e.lids[side]
      if (lid !== null) assert.ok(py >= lid + 3, `${name} ${side}: pupil centre ${py} not below lid ${lid}`)
    }
  }
})

test('the faces read: annoyed lids lower than neutral, panic eyes open and wide, sideEye looks right with one lid lower', () => {
  const E = EXPRESSIONS
  assert.ok(E.annoyed.lids.l > E.neutral.lids.l && E.annoyed.lids.r > E.neutral.lids.r)
  assert.deepEqual(E.panic.lids, { l: null, r: null })
  assert.ok(E.panic.radii.l > CANON.eyes.l.r)
  assert.equal(E.panic.mouth, 'scream')
  assert.ok(E.sideEye.pupils.l.dx > 5 && E.sideEye.pupils.r.dx > 5, 'looks to the viewer\'s right')
  assert.notEqual(E.sideEye.lids.l, E.sideEye.lids.r)
  assert.equal(E.sideEye.mouth, 'flat')
  assert.ok(Math.abs(E.determined.pupils.l.dx) < 3, 'determined looks straight ahead')
})

test('old expressions draw exactly as before: same brow paths, no transform', () => {
  const was = {
    neutral: { l: 'M238 458 Q260 446 284 456', r: 'M326 456 Q342 446 360 454' },
    sceptical: { l: 'M236 458 L286 468', r: 'M320 454 Q342 436 366 448' },
    shocked: { l: 'M232 448 Q262 422 292 446', r: 'M320 450 Q342 428 366 448' },
    sitting: { l: 'M238 462 Q260 450 284 460', r: 'M326 460 Q342 450 360 458' },
  }
  for (const [n, brows] of Object.entries(was)) {
    const parts = drawn(at(dot(n)))
    for (const side of ['l', 'r']) {
      assert.equal(parts[`dot-brow-${side}`].attrs.d, brows[side], `${n} ${side}`)
      assert.equal(parts[`dot-brow-${side}`].attrs.transform, '', `${n} ${side} has no transform`)
    }
  }
})
