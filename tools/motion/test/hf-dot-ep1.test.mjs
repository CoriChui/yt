// Dot rig: the poses and props "Just Another Morning" needs, from the owner-approved sheet
// (~/Movies/yt/scratch/dot-ep1/ep1-poses.png, approved 2026-11-25). Pinch, clock, paste and crumb are set drawings,
// not Dot, so they are not here.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { drawDot } from '../hf/Dot/draw.js'
import { EXPRESSIONS, ITEMS } from '../hf/Dot/expressions.js'
import { MOVES } from '../hf/Dot/moves.js'
import { CANON, dotMarkup } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { dotPropProblems } from '../hf/Dot/scene.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}
const POSES = ['asleep', 'oneEyeOpen', 'sitting', 'rear', 'edgeOn', 'faceDown', 'floating', 'brushing', 'combing', 'playing', 'shakingOff']

test('every approved episode pose is an expression the props check accepts', () => {
  for (const name of POSES) {
    assert.ok(EXPRESSIONS[name], name)
    assert.deepEqual(dotPropProblems({ dots: [dot([{ at: 0, do: 'setExpression', name }], { expression: name })] }, 2), [], name)
  }
})

test('asleep shuts both eyes; one eye open opens the big eye only', () => {
  const shut = side => CANON.eyes[side].cy + CANON.eyes[side].r - 5
  const a = at(dot([], { expression: 'asleep' }), 0), o = at(dot([], { expression: 'oneEyeOpen' }), 0)
  assert.ok(a.lids.l >= shut('l') && a.lids.r >= shut('r'))
  assert.ok(o.lids.l < shut('l') && o.lids.r >= shut('r'))
})

test('rear view hides the face, collar and tie; edge-on draws the thin body with the tie side-on', () => {
  const r = drawn(at(dot([], { expression: 'rear' }), 0))
  assert.equal(r['dot-face'].visibility, 'hidden')
  assert.equal(r['dot-neck'].visibility, 'hidden')
  // a child's own visibility wins over its group's in SVG, so the tie must be hidden itself
  assert.equal(r['dot-tie'].visibility, 'hidden')
  assert.equal(r['dot-body'].d, CANON.body)
  const e = drawn(at(dot([], { expression: 'edgeOn' }), 0))
  assert.equal(e['dot-face'].visibility, 'hidden')
  assert.equal(e['dot-body'].d, CANON.edge.body)
  assert.equal(e['dot-tie-flat'].d, CANON.edge.tie)
  assert.equal(e['dot-tie'].visibility, 'hidden')
  assert.match(e['dot-leg-l'].d, /^M298 616/)
  const n = drawn(at(dot([]), 0))
  assert.equal(n['dot-face'].visibility, 'visible')
  assert.equal(n['dot-tie-flat'].d, '')
})

test('sitting brings the sheet\'s short legs; leaving it brings the standing legs back', () => {
  const d = dot([{ at: 1, do: 'setExpression', name: 'neutral' }], { expression: 'sitting' })
  assert.deepEqual(at(d, 0).legs.l.foot, { x: 244, y: 718 })
  assert.match(drawn(at(d, 0))['dot-leg-l'].d, /^M262 612 Q250 664 244 718/)
  assert.deepEqual(at(d, 1).legs.l.foot, CANON.legs.l.to)
  assert.equal(drawn(at(d, 1))['dot-props-fill'].d, '')
})

test('floating crosses the legs, so each toe points the other way', () => {
  const f = drawn(at(dot([], { expression: 'floating' }), 0))
  assert.match(f['dot-foot-l'].d, /^M350 760 l32 3$/)
  assert.match(f['dot-foot-r'].d, /^M262 762 l-30 4$/)
})

test('brushing, combing and playing draw their props; other poses draw none', () => {
  for (const name of ['brushing', 'combing', 'playing']) {
    const a = drawn(at(dot([], { expression: name }), 0))
    assert.notEqual(a['dot-props-fill'].d, '', name)
  }
  const n = drawn(at(dot([], { expression: 'exhausted' }), 0))
  assert.equal(n['dot-props-fill'].d, '')
  assert.equal(n['dot-props-ink'].d, '')
  assert.equal(n['dot-props-line'].d, '')
})

test('the episode poses come empty handed: the mug is put away', () => {
  for (const name of ['sitting', 'rear', 'edgeOn', 'floating', 'brushing', 'combing', 'playing', 'shakingOff'])
    assert.equal(drawn(at(dot([], { expression: name }), 0))['dot-mug'].visibility, 'hidden', name)
})

test('tie: worn by default; tie false hides it (the collar stays) and the tie move puts it on', () => {
  assert.equal(drawn(at(dot([]), 0))['dot-tie'].visibility, 'visible')
  const d = dot([{ at: 1, do: 'tie', on: true }], { tie: false })
  const off = drawn(at(d, 0))
  assert.equal(off['dot-tie'].visibility, 'hidden')
  assert.equal(off['dot-neck'].visibility, 'visible')
  assert.equal(drawn(at(d, 1))['dot-tie'].visibility, 'visible')
  // no tie on the edge-on body either
  assert.equal(drawn(at(dot([], { tie: false, expression: 'edgeOn' }), 0))['dot-tie-flat'].d, '')
  assert.ok(MOVES.tie.problems({ on: 'yes' }).length > 0)
  assert.ok(dotPropProblems({ dots: [dot([], { tie: 'no' })] }).some(m => /tie/.test(m)))
})

test('the remote is held in the right hand, sitting too, and only while held', () => {
  assert.ok(ITEMS.includes('remote'))
  const m = dotMarkup('dot')
  assert.match(m, /id="dot-remote"/)
  const sit = at(dot([], { expression: 'sitting', holding: 'remote' }), 0)
  const a = drawn(sit)
  assert.equal(a['dot-remote'].visibility, 'visible')
  const h = sit.arms.r.hand
  assert.equal(a['dot-remote'].transform, `translate(${h.x - CANON.remote.hand.x} ${h.y - CANON.remote.hand.y})`)
  assert.equal(drawn(at(dot([]), 0))['dot-remote'].visibility, 'hidden')
  assert.equal(drawn(at(dot([{ at: 1, do: 'hold', item: 'nothing' }], { holding: 'remote' }), 1))['dot-remote'].visibility, 'hidden')
})

// owner note 2026-11-25 (screenshot of the rig sheet): edge-on is seen from the side, so it is not a front pose
test('edge-on: both arms hang at the body, both toes point the way Dot faces, an eye peeks past the edge', () => {
  const p = at(dot([], { expression: 'edgeOn' }), 0), a = drawn(p)
  for (const s of ['l', 'r']) {
    assert.ok(Math.abs(p.arms[s].hand.x - 305) < 30, `${s} hand at x ${p.arms[s].hand.x}`)
    assert.match(a[`dot-foot-${s}`].d, /l3\d 3$/, `${s} toe points right`)
  }
  assert.match(p.props.fill, /\S/, 'the eye white')
  assert.match(p.props.ink, /\S/, 'the pupil')
})

// owner pick 2026-11-25 (edge5 sheet, variant D "almost edge"): not quite side-on, so the body is a lens about 52 wide
// and the big eye squeezes to a thin upright oval on the body's front half, with a brow and a mouth line; the tie has a knot
test('edge-on D: a 52-wide lens, the eye a thin oval on the front of the body, brow and mouth, a knotted tie', () => {
  const xs = d => [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m => +m[1])
  const bx = xs(CANON.edge.body)
  assert.equal(Math.max(...bx) - Math.min(...bx), 52, 'body width')
  const p = at(dot([], { expression: 'edgeOn' }), 0)
  const eye = p.props.fill.match(/^M(\d+) (\d+)/)
  assert.ok(+eye[1] > 305 && +eye[1] < 331, `the eye sits on the front half of the body (x ${eye[1]})`)
  assert.match(p.props.fill, /A7 22 /, 'the eye is squeezed to a 7 x 22 oval')
  assert.equal(p.props.line.split('M').length - 1, 2, 'a brow and a mouth line')
  assert.equal(CANON.edge.tie.split('M').length - 1, 2, 'knot and blade')
})

// owner pick 2026-11-25 (fall-tv sheet, C): after the trip Dot lies flat face down, seen from above: the back of the
// body, arms and legs spread, the tie end peeking out from under the body, impact marks over the head
test('face down: the back of the body, limbs spread, the tie end peeking out below, impact marks', () => {
  const p = at(dot([], { expression: 'faceDown' }), 0), a = drawn(p)
  assert.equal(a['dot-body'].d, CANON.body)
  assert.equal(a['dot-face'].visibility, 'hidden')
  assert.equal(a['dot-neck'].visibility, 'hidden')
  assert.equal(a['dot-tie'].visibility, 'hidden')
  assert.equal(a['dot-tie-flat'].d, CANON.down.tie)
  assert.ok(p.arms.l.hand.y < 500 && p.arms.r.hand.y < 500, 'both arms flung up past the head line')
  assert.ok(p.arms.l.hand.x < 150 && p.arms.r.hand.x > 460, 'and out wide')
  assert.match(a['dot-foot-l'].d, /l-30 4$/)
  assert.match(a['dot-foot-r'].d, /l32 3$/)
  assert.equal(p.props.line.split('M').length - 1, 3, 'three impact marks')
  assert.equal(drawn(at(dot([], { tie: false, expression: 'faceDown' }), 0))['dot-tie-flat'].d, '', 'no tie, no tie end')
})
