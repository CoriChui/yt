// Dot rig: what scene 4 needs (the kitchen, owner go 2026-11-26): the mug set down on the table and picked up from
// there for a sip, fingers tapping on the table, a content face while sitting, and the table drawn between Dot's body
// and his arms (over: the Dot's id).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { drawDot } from '../hf/Dot/draw.js'
import { CANON } from '../hf/Dot/parts.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { build, dotPropProblems } from '../hf/Dot/scene.mjs'
import { lookFor } from '../lib/shots.mjs'
import { mediaFolder } from './helpers/stage3.mjs'

const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, expression: 'sitting', actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const s = 400 / 216
// a design point in the canonical drawing's units, for the Dot above
const drawing = (x, y) => ({ x: (x - 600) / s + 305, y: (y - 900) / s + CANON.feet })
const near = (a, b, tol, what) => assert.ok(Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol, `${what}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
// where the drawn mug's bottom middle is, in drawing units
const mugFoot = p => (p.mug.held ? { x: p.arms.r.hand.x - CANON.mug.hand.x + p.mug.dx + 464, y: p.arms.r.hand.y - CANON.mug.hand.y + p.mug.dy + 454 } : { x: p.mug.dx + 464, y: p.mug.dy + 454 })
// where the drawn mug's handle is (the mug group: translate, then rotate about (464, 433)), in drawing units
const handle = p => {
  const m = p.mug, tx = (m.held ? p.arms.r.hand.x - CANON.mug.hand.x : 0) + m.dx, ty = (m.held ? p.arms.r.hand.y - CANON.mug.hand.y : 0) + m.dy
  const a = m.rot * Math.PI / 180, hx = 30, hy = -1
  return { x: tx + 464 + hx * Math.cos(a) - hy * Math.sin(a), y: ty + 433 + hx * Math.sin(a) + hy * Math.cos(a) }
}
const ok = actions => assert.deepEqual(dotPropProblems({ dots: [dot(actions)] }, 20), [])
const look = () => lookFor({ engine: 'hyperframes' }, 'Dot', loadChannelConfig('story').config.look.motion)

test('setDown: the mug is carried to the design point and left standing there, over the body, the hand beside it', () => {
  const d = dot([{ at: 1, do: 'setDown', x: 700, y: 860 }])
  const mid = at(d, 1.2), after = at(d, 3)
  assert.equal(mid.mug.held, true)
  assert.equal(after.mug.held, false)
  assert.equal(after.mug.visible, true)
  assert.equal(after.mug.front, true)
  assert.equal(after.mug.steam, true, 'a fresh cup steams')
  near(mugFoot(after), drawing(700, 860), 0.5, 'the mug stands at the point')
  near(after.arms.r.hand, handle(after), 0.5, 'the hand holds the handle')
  near(mid.arms.r.hand, handle(mid), 0.5, 'carrying it by the handle')
  assert.equal(after.armsFront.r, true)
  ok([{ at: 1, do: 'setDown', x: 700, y: 860 }])
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'setDown' }])] }, 20).join('\n'), /setDown needs x and y/)
})

test('a sip from a mug on the table: the hand reaches it, lifts it to the mouth, and puts it back where it stood', () => {
  const d = dot([{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01 }, { at: 1, do: 'drinkCoffee' }])
  const before = at(d, 0.9), sip = at(d, 1.8), after = at(d, 3)
  const free = at(dot([{ at: 1, do: 'drinkCoffee' }]), 1.8)
  assert.equal(sip.mug.front, true)
  near(mugFoot(sip), mugFoot(free), 6, 'at the mouth like any sip')
  assert.equal(after.mug.held, false)
  near(mugFoot(after), mugFoot(before), 0.5, 'back where it stood')
  near(after.arms.r.hand, before.arms.r.hand, 0.5, 'the hand rests at it again')
  // owner note 2026-11-26: the hand touches the mug, all through the sip
  for (const t of [1.3, 1.6, 1.8, 2.0, 2.3]) near(at(d, t).arms.r.hand, handle(at(d, t)), 0.5, `holding it at ${t}`)
  // early in the sip the hand travels to the mug, which has not moved yet
  const reach = at(d, 1.05)
  near(mugFoot(reach), mugFoot(before), 0.5, 'the mug waits for the hand')
})

// owner note 2026-11-26: a sip showed blank white half-moons (the pupils up behind the half-shut lids)
test('sipping, the pupils look down at the cup, below the lids, even after a look up', () => {
  for (const acts of [[{ at: 0, do: 'lookAt', x: 600, y: 0 }, { at: 1, do: 'drinkCoffee' }],
    [{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01 }, { at: 0, do: 'lookAt', x: 600, y: 0 }, { at: 1, do: 'drinkCoffee' }]]) {
    const p = at(dot(acts), 1.8)
    for (const s of ['l', 'r']) {
      const e = CANON.eyes[s], py = e.pupil.y + p.pupils[s].dy
      assert.ok(py - e.pupil.r * 0.5 >= p.lids[s], `${s} pupil ${py} shows below the lid ${p.lids[s]}`)
      assert.ok(Math.hypot(e.pupil.x + p.pupils[s].dx - e.cx, py - e.cy) <= p.radii[s] - e.pupil.r + 0.5, `${s} inside the eye`)
    }
  }
})

test('tap: the left hand rests at the point and lifts just before each beat, coming down on it', () => {
  const d = dot([{ at: 1, do: 'tap', x: 520, y: 860, seconds: 3, beats: [0.5, 1.0, 1.25, 2.0] }])
  const rest = drawing(520, 860)
  // owner notes 2026-11-26: the fingers tap, not the whole hand; realistic drumming, one finger after another with no
  // pauses: rolls of little, ring, middle, forefinger back to back, the hand lying still
  for (const t of [1.3, 1.42, 1.5, 2.7]) near(at(d, t).arms.l.hand, rest, 0.5, `the hand stays on the table at ${t}`)
  const ROLL = [3, 2, 1, 0]
  let gaps = 0, last = -1, order = []
  for (let t = 1.0; t < 4.0; t += 1 / 24) {
    const up = (at(d, t).fingerLift?.l ?? []).filter(f => f.k > 0.5).map(f => f.i)
    if (up.length === 0) gaps++
    const lead = up.length ? Math.min(...up.map(i => ROLL.indexOf(i))) : -1
    if (lead !== -1 && ROLL[lead] !== last) { order.push(ROLL[lead]); last = ROLL[lead] }
  }
  assert.ok(gaps <= 10, `a finger is up nearly all the time (${gaps} of 72 steps with none)`)
  assert.deepEqual(order.slice(0, 8), [3, 2, 1, 0, 3, 2, 1, 0], 'little finger to forefinger, round again')
  near(at(d, 5).arms.l.hand, rest, 0.5, 'it stays on the table after')
  assert.equal(at(d, 2).armsFront.l, true)
  ok([{ at: 1, do: 'tap', x: 520, y: 860, seconds: 3, beats: [0.5] }])
  assert.match(dotPropProblems({ dots: [dot([{ at: 1, do: 'tap', x: 520, y: 860, seconds: 3, beats: [4] }])] }, 20).join('\n'), /tap needs x, y, seconds and beats/)
})

test('setDown steam: false leaves the cup without its drawn steam (the scene draws moving steam)', () => {
  assert.equal(at(dot([{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01, steam: false }]), 1).mug.steam, false)
  assert.equal(at(dot([{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01 }]), 1).mug.steam, true)
})

test('content: the sitting pose with a small smile and relaxed eyes', () => {
  const p = at(dot([{ at: 0, do: 'setExpression', name: 'content' }]), 0.5), sit = at(dot([]), 0.5)
  assert.equal(p.mouth, 'smile')
  assert.deepEqual(p.legs, sit.legs)
  assert.ok(p.lids.l > sit.lids.l - 20)
})

test('a layer over a Dot is drawn after its body, and the arms, props and mug in front of the body come again after it', async () => {
  const { media } = mediaFolder({ pictures: { 'plate.png': [1672, 941], 'table.png': [1254, 1254] } })
  const layers = [{ image: '_assets/plate.png' }, { image: '_assets/table.png', x: 400, y: 800, width: 600, over: 'dot' }]
  assert.deepEqual(dotPropProblems({ dots: [dot([])], layers }, 4), [])
  assert.match(dotPropProblems({ dots: [dot([])], layers: [{ image: 't.png', over: 'nobody' }] }, 4).join('\n'), /over: "nobody" is not a Dot/)
  const html = (await build({ dots: [dot([])], layers }, { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media })).files['index.html']
  const dotAt = html.indexOf('<g id="dot"'), table = html.indexOf('href="./_assets/table.png"'), fore = html.indexOf('<g id="dot-fore"')
  assert.ok(dotAt >= 0 && dotAt < table && table < fore, 'the Dot, then the table, then its front parts')
  for (const part of ['arm-l-front', 'hand-l-front', 'arm-r-front', 'hand-r-front', 'props-fill', 'props-ink', 'props-line', 'mug']) assert.match(html.slice(fore), new RegExp(`<use href="#dot-${part}"/>`))
  // the front parts copy follows the Dot, and shows the mug only while it is in front of the body
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  const p = at(dot([{ at: 0, do: 'setDown', x: 700, y: 860, seconds: 0.01 }]), 1)
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  assert.equal(attrs['dot-fore'].transform, attrs.dot.transform)
  assert.equal(attrs['dot-fore-mug'].display, 'inline')
  drawDot({ getElementById: el }, 'dot', at(dot([]), 1), { boil: false })
  assert.equal(attrs['dot-fore-mug'].display, 'none')
})

// owner flagged blank eyes twice (2026-11-26): a look up under heavy lids must still show the pupils
test('lookAt under heavy lids keeps the pupils showing below the lid, inside the eye', () => {
  for (const name of ['exhausted', 'sitting', 'annoyed']) {
    const p = at(dot([{ at: 0, do: 'setExpression', name }, { at: 0.5, do: 'lookAt', x: 600, y: 0 }]), 1)
    for (const s of ['l', 'r']) {
      const e = CANON.eyes[s], py = e.pupil.y + p.pupils[s].dy, px = e.pupil.x + p.pupils[s].dx
      // at least half the pupil shows (the exhausted lids leave no room for all of it)
      if (p.lids[s] !== null) assert.ok(py >= p.lids[s], `${name} ${s}: pupil ${py} below the lid ${p.lids[s]}`)
      assert.ok(Math.hypot(px - e.cx, py - e.cy) <= p.radii[s] - e.pupil.r + 0.5, `${name} ${s} inside the eye`)
    }
  }
  // with the lids open, a look up still goes all the way up
  const open = at(dot([{ at: 0, do: 'setExpression', name: 'panic' }, { at: 0.5, do: 'lookAt', x: 600, y: 0 }]), 1)
  assert.ok(open.pupils.l.dy < -3)
})
