// Dot rig: the moves scenes 2 and 3 need (owner go 2026-11-26): squint at the light, lean (the head turn of a rear view),
// wash the hands, brush the teeth, comb the head, nod; the room's light coming on (dim); and the mirror reflection.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { drawDot, placeOf } from '../hf/Dot/draw.js'
import { dimAt, strokesAt } from '../hf/Dot/layers.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { cameraAt, poseAt, reflectionOf } from '../hf/Dot/pose.js'
import { build, dotPropProblems } from '../hf/Dot/scene.mjs'
import { lookFor } from '../lib/shots.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}
const ok = actions => assert.deepEqual(dotPropProblems({ dots: [dot(actions)] }, 10), [])
const look = () => lookFor({ engine: 'hyperframes' }, 'Dot', loadChannelConfig('story').config.look.motion)

test('squint: both eyes narrow and the brows come down while it lasts, then the face comes back', () => {
  const rest = at(dot([]), 0), d = dot([{ at: 1, do: 'squint', seconds: 1 }]), mid = at(d, 1.5), after = at(d, 2.5)
  for (const s of ['l', 'r']) {
    const open = rest.lids[s], shut = CANON.eyes[s].cy + rest.radii[s]
    assert.ok(mid.lids[s] > open + 4 && mid.lids[s] < shut - 4, `${s} lid half way (${mid.lids[s]})`)
    assert.equal(after.lids[s], open)
  }
  assert.notDeepEqual(mid.brows, rest.brows)
  assert.deepEqual(after.brows, rest.brows)
  ok([{ at: 1, do: 'squint', seconds: 1 }])
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'squint' }])] }, 10).join('\n'), /squint needs seconds/)
})

test('lean: the top tips to the given degrees and stays there', () => {
  const d = dot([{ at: 1, do: 'lean', to: -6 }, { at: 3, do: 'lean', to: 4 }])
  assert.equal(at(d, 0.5).lean ?? 0, 0)
  assert.equal(at(d, 2).lean, -6)
  assert.equal(at(d, 4).lean, 4)
  ok([{ at: 1, do: 'lean', to: 5 }])
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'lean', to: 30 }])] }, 10).join('\n'), /lean needs to/)
})

test('wash: both hands go low to the front and rub, then come back', () => {
  const d = dot([{ at: 1, do: 'wash', seconds: 2 }]), a = at(d, 1.5), b = at(d, 1.5 + 2 / 12), after = at(d, 3.5), rest = at(dot([]), 0)
  for (const s of ['l', 'r']) assert.ok(Math.abs(a.arms[s].hand.x - 305) < 60 && a.arms[s].hand.y > 600, `${s} hand at the sink`)
  assert.notEqual(a.arms.l.hand.x, b.arms.l.hand.x, 'the hands rub')
  assert.deepEqual(after.arms.l.hand, rest.arms.l.hand)
  ok([{ at: 1, do: 'wash', seconds: 2 }])
})

test('brush: the brush hand and the brush go back and forth together, then stop', () => {
  const d = dot([{ at: 0, do: 'setExpression', name: 'brushing' }, { at: 1, do: 'brush', seconds: 2 }])
  const a = at(d, 1.5), b = at(d, 1.5 + 2 / 12), rest = at(d, 0.5), after = at(d, 3.5)
  assert.notEqual(a.arms.r.hand.x, b.arms.r.hand.x)
  assert.equal(a.arms.r.hand.x - 372, a.propsShift.dx, 'the brush moves with the hand')
  assert.equal(drawn(a)['dot-props-ink'].transform, `translate(${a.propsShift.dx} ${a.propsShift.dy})`)
  assert.deepEqual(after.propsShift ?? { dx: 0, dy: 0 }, { dx: 0, dy: 0 })
  assert.equal(drawn(rest)['dot-props-ink'].transform, '')
  ok([{ at: 1, do: 'brush', seconds: 2 }])
})

test('comb: the comb goes left to right over the head, then right to left', () => {
  const d = dot([{ at: 0, do: 'setExpression', name: 'combing' }, { at: 1, do: 'comb', seconds: 2 }])
  const start = at(d, 1).propsShift.dx, mid = at(d, 2).propsShift.dx, end = at(d, 3 - 1 / 12).propsShift.dx
  assert.ok(start < -20 && mid > 20 && end < -10, `left ${start}, right ${mid}, back ${end}`)
  assert.equal(at(d, 1.5).arms.r.hand.x - 352, at(d, 1.5).propsShift.dx, 'the hand holds the comb')
  ok([{ at: 1, do: 'comb', seconds: 2 }])
})

test('nod: the top dips and comes back', () => {
  const d = dot([{ at: 1, do: 'nod' }])
  assert.ok(at(d, 1.2).lift > 5)
  assert.equal(at(d, 2).lift, 0)
  ok([{ at: 1, do: 'nod' }])
})

test('dim: the room is dark until the light comes on', () => {
  const dim = [{ at: 0, amount: 0.85 }, { at: 1.5, amount: 0 }]
  assert.equal(dimAt(dim, 1), 0.85)
  assert.equal(dimAt(dim, 2), 0)
  assert.equal(dimAt(undefined, 2), 0)
  assert.match(dotPropProblems({ dots: [dot([])], dim: [{ at: 0, amount: 2 }] }).join('\n'), /dim: each needs at and an amount from 0 to 1/)
})

test('a reflection does what its Dot does, mirrored, inside the glass, following it along the wall', async () => {
  const src = dot([{ at: 1, do: 'setExpression', name: 'brushing' }, { at: 2, do: 'walkTo', x: 800, seconds: 1 }])
  const mirror = { id: 'mirror', reflect: { of: 'dot', x: 700, y: 860, size: 300, glass: { x: 1000, y: 200, width: 600, height: 400 } } }
  const r = reflectionOf([src, mirror], mirror)
  assert.deepEqual(r.actions, src.actions)
  const p0 = at(r, 1.5), p1 = at(r, 3.5)
  assert.deepEqual([p0.x, p0.y, p0.size, p0.mirror], [700, 860, 300, true])
  assert.equal(p1.x, 900, 'it walks with its Dot, the same 100 px to the right')
  assert.equal(at(src, 1.5).mirror ?? false, false)
  assert.deepEqual(dotPropProblems({ dots: [src, mirror] }, 10), [])
  assert.deepEqual(dotPropProblems({ dots: [src, { ...mirror, reflect: { ...mirror.reflect, x: undefined } }] }, 10), [], 'x left out: right behind its Dot')
  assert.match(dotPropProblems({ dots: [src, { ...mirror, reflect: { ...mirror.reflect, of: 'nobody' } }] }, 10).join('\n'), /reflect\.of "nobody" is not a Dot in this shot/)
  const html = (await build({ dots: [src, mirror] }, { width: 1920, height: 1080, fps: 30, seconds: 4, look: look(), media: {} })).files['index.html']
  assert.match(html, /<clipPath id="mirror-glass" clipPathUnits="userSpaceOnUse"><rect x="1000" y="200" width="600" height="400"\/><\/clipPath><g clip-path="url\(#mirror-glass\)"><g id="mirror"/)
})

test('a mirrored pose is placed flipped about its own feet', () => {
  const p = { ...at(dot([]), 0), x: 600, y: 900, size: 216, mirror: true }
  assert.equal(placeOf(p), 'translate(905 117) scale(-1 1)')
})

test('turn: Dot turns its back mid-shot and back again; its reflection shows the other side', () => {
  const acts = [{ at: 1, do: 'turn', to: 'away' }, { at: 3, do: 'turn', to: 'front' }]
  assert.equal(at(dot(acts), 0.5).view, 'front')
  assert.equal(at(dot(acts), 2).view, 'rear')
  assert.equal(at(dot(acts), 4).view, 'front')
  const mirror = { id: 'mirror', reflect: { of: 'dot', y: 700, glass: { x: 0, y: 0, width: 10, height: 10 } } }
  const r = reflectionOf([dot(acts), mirror], mirror)
  assert.equal(at(r, 2).view, 'front', 'his back to us: the mirror shows his face')
  assert.equal(at(r, 4).view, 'rear')
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'turn', to: 'left' }])] }, 10).join('\n'), /turn needs to: "away" or "front"/)
})

// owner note 2026-11-27: his back to us, the body hides the basin, so wash takes a `rear` point where the hands show
test('wash rear: with his back to us the hands rub at the rear point, and a mirror copy keeps its arms hanging', () => {
  const acts = o => [{ at: 0, do: 'turn', to: 'away', seconds: 0 }, { at: 1, do: 'wash', seconds: 2, x: 600, y: 700, ...o }]
  const plain = at(dot(acts({})), 1.5), rear = at(dot(acts({ rear: { x: 900, y: 715 } })), 1.5)
  assert.notDeepEqual(rear.arms.l.hand, plain.arms.l.hand, 'the hands move to the rear point')
  assert.equal(plain.reflected, false)
  const mirrored = at(dot(acts({ rear: { x: 900, y: 715 } }), { reflection: { of: 'dot' } }), 1.5)
  assert.equal(mirrored.reflected, true)
  assert.ok(Math.abs(mirrored.arms.l.hand.x - 305) > 100, 'the reflection keeps its arms hanging at its sides, not at the basin (owner note 2026-11-27)')
  assert.match(dotPropProblems({ dots: [dot(acts({ rear: { x: 900 } }))] }, 10).join('\n'), /wash rear is \{ x, y \}/)
})

// scene 2: the basin is at Dot's chest, so the hands reach to where the shot says
test('wash at a point: the hands rub at that design point (the basin)', () => {
  const d = dot([{ at: 1, do: 'wash', seconds: 2, x: 600, y: 700 }]), p = at(d, 1.5)
  // design (600, 700) for a Dot at (600, 900) size 400: drawing (305, CANON.feet - 200 * 216 / 400)
  const want = { x: 305, y: CANON.feet - 200 * 216 / 400 }
  for (const s of ['l', 'r']) assert.ok(Math.abs(p.arms[s].hand.x - want.x) < 30 && Math.abs(p.arms[s].hand.y - want.y) < 3, `${s} hand ${JSON.stringify(p.arms[s].hand)}`)
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'wash', seconds: 2, x: 600 }])] }, 10).join('\n'), /wash takes x and y together/)
})

// scene 3 looks over Dot's shoulder at the mirror: Dot from behind, its reflection from the front, the same moves
test('from behind: the same moves, drawn from the back (face, tie and props hidden, arms and legs swapped over)', () => {
  const acts = [{ at: 0, do: 'setExpression', name: 'brushing' }, { at: 1, do: 'brush', seconds: 2 }]
  const front = at(dot(acts), 1.5), back = at(dot(acts, { from: 'behind' }), 1.5)
  assert.equal(back.view, 'rear')
  assert.deepEqual(back.props, { fill: '', ink: '', line: '' })
  assert.equal(back.arms.l.hand.x, 610 - front.arms.r.hand.x)
  assert.equal(back.arms.l.hand.y, front.arms.r.hand.y)
  assert.equal(back.arms.l.path, null)
  assert.equal(back.legs.r.foot.x, 610 - front.legs.l.foot.x)
  const mirror = { id: 'mirror', reflect: { of: 'dot', x: 900, y: 700, glass: { x: 0, y: 0, width: 10, height: 10 } } }
  assert.equal(at(reflectionOf([dot(acts, { from: 'behind' }), mirror], mirror), 1.5).view, 'front', 'the reflection shows the front')
  assert.match(dotPropProblems({ dots: [dot([], { from: 'above' })] }, 10).join('\n'), /from: "behind" or left out/)
})

// owner note 2026-11-26: there was no comb in the real hand, only in the mirror
test('from behind, the comb stays in the hand (mirrored with the arm, sweeping with it); the toothbrush stays hidden', () => {
  const acts = [{ at: 0, do: 'setExpression', name: 'combing' }, { at: 1, do: 'comb', seconds: 2 }]
  const front = at(dot(acts), 1.4), back = at(dot(acts, { from: 'behind' }), 1.4)
  assert.equal(back.props.fill, front.props.fill)
  assert.equal(back.props.line, front.props.line)
  assert.equal(back.propsMirror, true)
  assert.equal(back.propsShift.dx, -front.propsShift.dx)
  const d = drawn(back)
  assert.equal(d['dot-props-fill'].d, front.props.fill)
  assert.match(d['dot-props-fill'].transform, /^translate\(-?[\d.]+ [\d.]+\) translate\(610 0\) scale\(-1 1\)$/)
  const brushing = at(dot([{ at: 0, do: 'setExpression', name: 'brushing' }], { from: 'behind' }), 0.5)
  assert.deepEqual(brushing.props, { fill: '', ink: '', line: '' })
})

// owner notes 2026-11-26, round 2
test('a reflection is drawn behind the Dots in the room (it is on the wall)', async () => {
  const mirror = { id: 'mirror', reflect: { of: 'dot', y: 700, glass: { x: 0, y: 0, width: 600, height: 400 } } }
  const html = (await build({ dots: [dot([]), mirror] }, { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media: {} })).files['index.html']
  assert.ok(html.indexOf('<g id="mirror"') < html.indexOf('<g id="dot"'), 'the reflection comes first')
})

test('walking, the pupils show below half-shut lids (exhausted), inside the eye', () => {
  const p = at(dot([{ at: 0, do: 'walkTo', x: 900, seconds: 2 }], { expression: 'exhausted' }), 1)
  for (const s of ['l', 'r']) {
    const e = CANON.eyes[s], px = e.pupil.x + p.pupils[s].dx, py = e.pupil.y + p.pupils[s].dy
    assert.ok(py >= p.lids[s] + 2, `${s} pupil ${py} below the lid ${p.lids[s]}`)
    assert.ok(Math.hypot(px - e.cx, py - e.cy) <= p.radii[s] - e.pupil.r + 0.5, `${s} pupil inside the eye`)
    assert.ok(px - e.cx > 1, `${s} pupil looks the way it walks`)
  }
})

test('arms in front: washing draws both arms over the body, from behind they go behind it', () => {
  const d = dot([{ at: 1, do: 'wash', seconds: 2, x: 600, y: 860 }])
  const front = drawn(at(d, 1.5)), back = drawn(at({ ...d, from: 'behind' }, 1.5))
  for (const s of ['l', 'r']) {
    assert.ok(front[`dot-arm-${s}-front`].d.length > 0 && front[`dot-arm-${s}`].d === '', `${s} over the body`)
    assert.ok(back[`dot-arm-${s}`].d.length > 0 && back[`dot-arm-${s}-front`].d === '', `${s} behind the body`)
  }
  const rest = drawn(at(dot([]), 0))
  assert.equal(rest['dot-arm-l-front'].d, '')
})

test('brushing: the brush head covers the mouth, the arm holds the handle over the body, no fist', () => {
  const p = at(dot([{ at: 0, do: 'setExpression', name: 'brushing' }]), 0.5)
  const nums = p.props.fill.match(/-?\d+(\.\d+)?/g).map(Number)
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1)
  assert.ok(Math.min(...xs) <= 293 && Math.max(...xs) >= 313 && Math.min(...ys) <= 556 && Math.max(...ys) >= 570, 'the head spans the mouth')
  assert.doesNotMatch(p.props.fill + p.props.line, /a8 8/)
  assert.equal(p.armsFront?.r, true)
  assert.deepEqual(p.arms.r.hand, { x: 372, y: 572 })
})

test('walking, a reflection faces the way it goes (it is not flipped)', () => {
  const src = dot([{ at: 1, do: 'walkTo', x: 200, seconds: 2 }], { from: 'behind' })
  const mirror = { id: 'mirror', reflect: { of: 'dot', y: 700, glass: { x: 0, y: 0, width: 10, height: 10 } } }
  const r = reflectionOf([src, mirror], mirror)
  assert.equal(at(r, 0.5).mirror, true)
  const w = at(r, 2)
  assert.equal(w.mirror, false)
  assert.equal(w.facing, -1, 'left, the way Dot walks')
  assert.equal(w.view, 'front')
})

test('strokes: a timed line in design px (the stream), flowing, behind the Dots', async () => {
  const strokes = [{ d: 'M505 768 Q509 790 506 812', at: 1, until: 3, color: '#E9C46A', width: 5, flow: true }]
  assert.deepEqual(dotPropProblems({ dots: [dot([])], strokes }, 10), [])
  assert.match(dotPropProblems({ dots: [dot([])], strokes: [{ d: 'M0 0', at: 2, until: 1 }] }, 10).join('\n'), /strokes\[0\]: needs d, at and until after at/)
  const html = (await build({ dots: [dot([])], strokes }, { width: 1920, height: 1080, fps: 30, seconds: 4, look: look(), media: {} })).files['index.html']
  assert.match(html, /<path id="stroke-0" d="M505 768 Q509 790 506 812" fill="none" stroke="#E9C46A" stroke-width="5" stroke-linecap="round" stroke-dasharray="14 8" visibility="hidden"\/>/)
  assert.ok(html.indexOf('id="stroke-0"') < html.indexOf('<g id="dot"'))
  assert.deepEqual(strokesAt(strokes, 0.5, 12), [{ visible: false, offset: 0, transform: '', opacity: 1 }])
  const a = strokesAt(strokes, 1.5, 12)[0], b = strokesAt(strokes, 1.5 + 1 / 12, 12)[0]
  assert.equal(a.visible, true)
  assert.notEqual(a.offset, b.offset)
})

// owner pick 2026-11-26: hide the cut between two plates behind Dot's back (push in until his back fills the frame,
// cut, pull out of his back in the next shot), so the camera takes a list of moves
test('camera: moves in a list, each from where the last left it; a point held still or brought to the centre', () => {
  const screen = (c, x, y) => ({ x: c.scale * x + c.ox, y: c.scale * y + c.oy })
  const one = cameraAt({ at: 1, seconds: 1, scale: 2, x: 400, y: 300 }, 3)
  assert.deepEqual(screen(one, 400, 300), { x: 400, y: 300 }, 'a push holds its point still')
  assert.deepEqual(cameraAt(null, 3), { scale: 1, ox: 0, oy: 0 })
  const moves = [
    { at: 0, seconds: 0, scale: 4, x: 870, y: 953, center: true },
    { at: 0, seconds: 1.2, scale: 1, x: 0, y: 0 },
    { at: 9, seconds: 1, scale: 1.5, x: 1334, y: 472, ease: 'in' },
  ]
  assert.deepEqual(screen(cameraAt(moves, 0), 870, 953), { x: 960, y: 540 }, 'starts on his back, centred')
  assert.deepEqual(cameraAt(moves, 5), { scale: 1, ox: 0, oy: 0 }, 'pulled all the way out')
  const half = cameraAt(moves, 9.5)
  assert.equal(half.scale, 1 + 0.5 * 0.125, 'ease in: slow start')
  assert.deepEqual(screen(cameraAt(moves, 11), 1334, 472), { x: 1334, y: 472 })
  assert.deepEqual(dotPropProblems({ dots: [dot([])], camera: moves }, 12), [])
  assert.match(dotPropProblems({ dots: [dot([])], camera: [{ at: 0, seconds: -1, scale: 2, x: 0, y: 0 }] }, 12).join('\n'), /camera\[0\]: needs at, seconds \(0 or more\), scale above 0, x and y/)
  assert.match(dotPropProblems({ dots: [dot([])], camera: [{ at: 0, seconds: 1, scale: 2, x: 0, y: 0, ease: 'bounce' }] }, 12).join('\n'), /ease is in, out or inOut/)
})

// owner note 2026-11-26: walking up to the sink he turned to us before facing the mirror
test("walkTo end: 'away' keeps him turned toward the walk to the end, then his back to us, never facing us", async () => {
  const { poseAt } = await import('../hf/Dot/pose.js')
  const d = { id: 'dot', x: 0, y: 900, size: 360, expression: 'exhausted', actions: [{ at: 0, do: 'walkTo', x: 800, seconds: 1.6, end: 'away' }] }
  for (const t of [0.5, 1.0, 1.4, 1.5, 1.58]) assert.ok(poseAt(d, t, 12).turn > 0.9, `turned toward the walk at ${t}`)
  assert.equal(poseAt(d, 1.7, 12).away, true)
  const plain = { ...d, actions: [{ at: 0, do: 'walkTo', x: 800, seconds: 1.6 }] }
  assert.ok(poseAt(plain, 1.58, 12).turn < 0.5, 'without it the walk still settles to the front')
  assert.notEqual(poseAt(plain, 1.7, 12).away, true)
})

// owner note 2026-11-26: walking side-on, his mirror image was a blank back; from behind and turned, the eye he faces
// with peeks round the body's edge
test('from behind and turned, the front eye and brow peek at the edge, clipped to the body; no mouth, no other eye', async () => {
  const { poseAt } = await import('../hf/Dot/pose.js')
  const { drawDot } = await import('../hf/Dot/draw.js')
  const { dotMarkup } = await import('../hf/Dot/parts.mjs')
  assert.match(dotMarkup('dot'), /<clipPath id="dot-bodyclip"/)
  const draw = p => { const attrs = {}; const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} }); drawDot({ getElementById: el }, 'dot', p, { boil: false }); return attrs }
  const walk = { id: 'dot', x: 0, y: 900, size: 360, expression: 'exhausted', from: 'behind', actions: [{ at: 0, do: 'walkTo', x: 800, seconds: 2 }] }
  const a = draw(poseAt(walk, 1, 12))
  assert.equal(a['dot-face'].visibility, 'visible')
  assert.equal(a['dot-face']['clip-path'], 'url(#dot-bodyclip)')
  assert.equal(a['dot-eye-l'].visibility, 'hidden')
  assert.equal(a['dot-mouth'].visibility, 'hidden')
  assert.equal(a['dot-eye-r'].visibility, 'inherit')
  const cx = Number(a['dot-pupil-r'].cx)
  assert.ok(cx > 400, `the eye sits at the right edge (pupil x ${cx})`)
  // owner note 2026-11-28: as he turns back to front (turn easing to 0) the peek eye went in toward the middle of the back of
  // his head; it slides out past the edge instead, so a part-turned back shows no eye
  const part = draw({ ...poseAt(walk, 1, 12), turn: 0.55 })
  assert.ok(Number(part['dot-pupil-r'].cx) > 430, `part turned, the eye is out past the body's edge (pupil x ${part['dot-pupil-r'].cx})`)
  // standing still from behind: no face at all, as before
  const still = draw(poseAt({ ...walk, actions: [] }, 1, 12))
  assert.equal(still['dot-face'].visibility, 'hidden')
  // owner note 2026-11-26: the face showed from behind at the toilet and the sink. A child's own visible wins over the
  // face group's hidden in SVG, so the parts only ever inherit or hide
  for (const part of ['eye-l', 'eye-r', 'pupil-l', 'pupil-r', 'rim-l', 'lid-r', 'brow-l', 'brow-r', 'mouth']) assert.notEqual(still[`dot-${part}`]?.visibility, 'visible', part)
  // from the front nothing changes
  const front = draw(poseAt({ ...walk, from: undefined }, 1, 12))
  assert.equal(front['dot-face']['clip-path'], 'none')
  assert.equal(front['dot-eye-l'].visibility, 'inherit')
})

// owner note 2026-11-28: the hands came out of the basin in one frame; they ease back over the last 0.3 s
test('wash: the hands ease back to rest over the end, no snap', () => {
  const d = dot([{ at: 1, do: 'wash', seconds: 2 }]), mid = at(d, 2), late = at(d, 2.95), rest = at(dot([]), 0)
  const off = p => Math.hypot(p.arms.l.hand.x - rest.arms.l.hand.x, p.arms.l.hand.y - rest.arms.l.hand.y)
  assert.ok(off(late) < off(mid) * 0.4, `near the end the hand is on its way back (${off(late).toFixed(1)} vs ${off(mid).toFixed(1)})`)
})

// owner note 2026-11-28: from behind, the hands go up in front of the basin, over the rim (rear.lift) and down into the bowl,
// and come out the same way, so the rim can be drawn over them only while they are in it
test('wash rear lift: the hands pass over the rim on the way in and out', () => {
  const acts = [{ at: 0, do: 'turn', to: 'away', seconds: 0 }, { at: 1, do: 'wash', seconds: 3, x: 600, y: 700, rear: { x: 900, y: 715, lift: 640 } }]
  const d = dot(acts), over = at(d, 1 + 4 / 12), inBowl = at(d, 2.5), out = at(d, 4 - 4 / 12)
  const y = Y => 783 + (Y - 900) * 216 / 400
  assert.ok(Math.abs(over.arms.r.hand.y - y(640)) < 6, `over the rim on the way in (${over.arms.r.hand.y.toFixed(1)} vs ${y(640).toFixed(1)})`)
  assert.ok(Math.abs(inBowl.arms.r.hand.y - y(715)) < 3, 'in the bowl')
  assert.ok(Math.abs(out.arms.r.hand.y - y(640)) < 6, `over the rim on the way out (${out.arms.r.hand.y.toFixed(1)})`)
  assert.match(dotPropProblems({ dots: [dot([{ ...acts[1], rear: { x: 900, y: 715, lift: 'x' } }])] }, 10).join('\n'), /lift/)
})
