// Dot rig, scenes 5 and 6 (the TV and the video game, 2026-11-26): timed, moving, clipped and wiped picture layers (the
// channels, the cars, the bitcoin line), a cushion that squashes, a Dot on the TV (a copy of Dot, not mirrored), held
// pictures (the remote, the controller) and the sofa moves (sit, pickUp, click, putDown, play, sigh, react, stand).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { drawDot } from '../hf/Dot/draw.js'
import { ITEMS } from '../hf/Dot/expressions.js'
import { drawLayers, layerMarkup, layerProblems, layersAt } from '../hf/Dot/layers.js'
import { MOVES } from '../hf/Dot/moves.js'
import { CANON, dotMarkup } from '../hf/Dot/parts.mjs'
import { poseAt, reflectionOf } from '../hf/Dot/pose.js'
import { build, dotPropProblems } from '../hf/Dot/scene.mjs'
import { PICK_GRAB, PUT_RELEASE, SIT_LEGS } from '../hf/Dot/tv-moves.js'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { lookFor } from '../lib/shots.mjs'
import { mediaFolder } from './helpers/stage3.mjs'

const look = () => lookFor({ engine: 'hyperframes' }, 'Dot', loadChannelConfig('story').config.look.motion)
const dot = (actions, o = {}) => ({ id: 'dot', x: 600, y: 900, size: 400, actions, ...o })
const at = (d, t) => poseAt(d, t, 12)
const drawn = p => {
  const attrs = {}
  const el = id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v }, querySelector: () => null, appendChild() {}, insertBefore() {} })
  drawDot({ getElementById: el }, 'dot', p, { boil: false })
  return attrs
}
const near = (a, b, eps = 0.5) => Math.abs(a - b) <= eps

// ---- layers

test('a layer with show windows is drawn only inside them (display none outside, at every seek)', () => {
  const l = { image: 'a.png', show: [{ at: 1, until: 2 }, { at: 3, until: 4 }] }
  const vis = t => layersAt([l], t, 7).layers[0].visible
  assert.deepEqual([0.5, 1, 1.9, 2, 3.5, 4.2].map(vis), [false, true, true, false, true, false])
  assert.equal(layersAt([{ image: 'b.png' }], 9, 7).layers[0].visible, true, 'no show: always drawn')
  const attrs = {}
  drawLayers({ getElementById: id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v } }) }, layersAt([l], 0.5, 7))
  assert.equal(attrs['layer-0'].display, 'none')
  assert.match(layerProblems([{ image: 'a.png', show: [{ at: 2, until: 1 }] }]).join('\n'), /show: each needs at and until after it/)
})

test('a cushion squashes from its bottom edge on the drop and springs back to a share of it', () => {
  const sizes = { 'c.png': { w: 1000, h: 500 } }
  const l = { image: 'c.png', x: 100, y: 600, width: 500, squash: [{ at: 2, seconds: 0.8, amount: 0.1, stay: 0.3 }] }
  const scaleAt = t => { const m = layersAt([l], t, 7, 12, sizes).layers[0].transform.match(/scale\(1 ([\d.]+)\)/); return m ? Number(m[1]) : 1 }
  assert.equal(scaleAt(1.9), 1)
  assert.ok(near(scaleAt(2 + 1 / 12 + 0.01), 0.9, 0.02), String(scaleAt(2.09)))
  // the bottom edge (y 600 + 250) stays put
  assert.match(layersAt([l], 2.1, 7, 12, sizes).layers[0].transform, /translate\(0 850\) scale\(1 [\d.]+\) translate\(0 -850\)/)
  assert.ok(near(scaleAt(5), 0.97, 0.001), 'it keeps 30% of the press after')
  assert.match(layerProblems([{ image: 'a.png', squash: [{ at: 1 }] }]).join('\n'), /squash: each needs at, seconds and an amount/)
})

test('a layer moves through its keys (place, width, turn about its middle), eased, held after the last', () => {
  const sizes = { 'car.png': { w: 200, h: 100 } }
  const l = { image: 'car.png', x: 100, y: 100, width: 200, keys: [{ at: 1, x: 100, y: 100 }, { at: 2, x: 300, y: 100, width: 400, rot: 90 }] }
  const tr = t => layersAt([l], t, 7, 12, sizes).layers[0].transform
  assert.equal(tr(0.5), '', 'at its own place before the first key')
  // at the end: the middle (200, 150) goes to (500, 200), doubled, turned 90
  assert.equal(tr(3), 'translate(500 200) rotate(90) scale(2) translate(-200 -150)')
  assert.match(tr(1.5), /^translate\(([\d.]+) [\d.]+\) rotate\(45\) scale\(1\.5\)/)
  assert.match(layerProblems([{ image: 'a.png', keys: [{ at: 1, x: 'a', y: 2 }] }]).join('\n'), /keys: each needs at, x and y/)
})

test('a layer can be clipped to a polygon (the TV screen) and wiped in left to right (the chart line)', () => {
  const sizes = { 's.png': { w: 160, h: 90 } }
  const l = { image: 's.png', x: 0, y: 0, width: 160, clip: [[10, 20], [150, 5], [150, 85], [10, 80]], reveal: { at: 1, seconds: 2, from: 10, to: 150 } }
  const m = layerMarkup([l], sizes)
  assert.match(m, /<clipPath id="layer-0-clip" clipPathUnits="userSpaceOnUse"><polygon points="10,20 150,5 150,85 10,80"\/><\/clipPath><g clip-path="url\(#layer-0-clip\)">/)
  assert.match(m, /<clipPath id="layer-0-wipe" clipPathUnits="userSpaceOnUse"><rect id="layer-0-reveal" x="-4000" y="-4000" width="4010" height="10000"\/><\/clipPath><g clip-path="url\(#layer-0-wipe\)"><g id="layer-0">/)
  const edge = t => layersAt([l], t, 7, 12, sizes).layers[0].reveal
  assert.equal(edge(0.5), 10)
  assert.equal(edge(2), 80)
  assert.equal(edge(4), 150)
  const attrs = {}
  drawLayers({ getElementById: id => ({ setAttribute: (k, v) => { (attrs[id] ??= {})[k] = v } }) }, layersAt([l], 2, 7, 12, sizes))
  assert.equal(attrs['layer-0-reveal'].width, '4080')
  assert.match(layerProblems([{ image: 'a.png', clip: [[1, 2]] }]).join('\n'), /clip: a polygon, at least 3 points/)
  assert.match(layerProblems([{ image: 'a.png', reveal: { at: 1 } }]).join('\n'), /reveal needs at, seconds, from and to/)
  assert.equal(layerMarkup([{ image: 's.png' }], sizes).includes('clipPath'), false, 'a plain layer is drawn as before')
})

// ---- the Dot on the TV

test('a TV Dot (reflect, mirror: false) copies its Dot unflipped, front to front, scaled, late by its delay, shown in its windows', async () => {
  const src = dot([{ at: 1, do: 'moveTo', x: 700, y: 900, seconds: 0 }, { at: 2, do: 'lean', to: 10, seconds: 0 }])
  const tv = { id: 'tv', reflect: { of: 'dot', x: 1400, y: 500, size: 100, mirror: false, delay: 0.5, show: [{ at: 1.5, until: 3 }], glass: { x: 1200, y: 300, width: 400, height: 250 } } }
  const r = reflectionOf([src, tv], tv)
  const p = at(r, 2.6)
  assert.equal(p.mirror, false)
  assert.equal(p.view, 'front', 'it shows the side its Dot shows')
  assert.equal(p.size, 100)
  // its Dot moved 100 px right at 1 s: a quarter of that on the TV
  assert.equal(p.x, 1425)
  assert.equal(p.y, 500)
  assert.equal(p.lean, 10, 'the lean at 2 s shows at 2.5 s')
  assert.equal(at(r, 2.4).lean, 0)
  assert.equal(at(r, 1).hidden, true)
  assert.equal(at(r, 2).hidden, false)
  assert.equal(drawn(at(r, 1))['dot-wrap'].display, 'none')
  assert.deepEqual(dotPropProblems({ dots: [src, tv] }, 4), [])
  assert.match(dotPropProblems({ dots: [src, { ...tv, reflect: { ...tv.reflect, delay: -1 } }] }, 4).join('\n'), /reflect delay is seconds, 0 or more/)
  const html = (await build({ dots: [src, tv] }, { width: 1920, height: 1080, fps: 30, seconds: 4, look: look(), media: {} })).files['index.html']
  assert.match(html, /<g id="tv-wrap"><clipPath id="tv-glass"/)
  // a mirror is as it was
  const mirror = { id: 'm', reflect: { of: 'dot', y: 800, glass: { x: 0, y: 0, width: 10, height: 10 } } }
  assert.equal(at(reflectionOf([src, mirror], mirror), 2.6).mirror, true)
})

// ---- held pictures

test('a Dot can hold the remote and the controller as pictures: the remote along the forearm, the pad between the hands', async () => {
  const { media } = mediaFolder({ pictures: { 'remote.png': [100, 240], 'pad.png': [300, 200] } })
  const props = { dots: [dot([], { remote: '_assets/remote.png', pad: '_assets/pad.png', holding: 'remote', hands: 'glove' })] }
  const html = (await build(props, { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media })).files['index.html']
  assert.match(html, /<g id="dot-remote-pic" visibility="hidden"><g transform="rotate\(90\)"><image href="\.\/_assets\/remote\.png"/)
  assert.match(html, /<g id="dot-pad" visibility="hidden"><image href="\.\/_assets\/pad\.png"/)
  assert.ok(html.indexOf('id="dot-pad"') < html.indexOf('id="dot-arm-l-front"'), 'the hands are drawn over the pad')
  assert.match(dotPropProblems({ dots: [dot([], { remote: 3 })] }).join('\n'), /remote: a picture the shot carries/)
  await assert.rejects(build({ dots: [dot([], { pad: '_assets/none.png' })] }, { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media }), /pad "_assets\/none\.png" is not a picture the shot carries/)
  assert.equal(dotMarkup('x').includes('remote-pic'), false, 'no picture: the drawn remote, as before')

  const p = at(dot([{ at: 0, do: 'click', x: 1600, y: 700 }], { holding: 'remote', remote: 'r.png' }), 1)
  const a = drawn(p), arm = p.arms.r
  const deg = Math.atan2(arm.hand.y - arm.elbow.y, arm.hand.x - arm.elbow.x) * 180 / Math.PI
  assert.equal(a['dot-remote-pic'].visibility, 'visible')
  assert.match(a['dot-remote-pic'].transform, new RegExp(`rotate\\(${Math.round(deg * 100) / 100}\\)$`))
  assert.equal(a['dot-remote'].visibility, 'hidden', 'with a picture the drawn remote is not drawn')
  const pad = at(dot([{ at: 0, do: 'hold', item: 'pad' }]), 0.5)
  assert.ok(ITEMS.includes('pad'))
  assert.equal(drawn(pad)['dot-pad'].visibility, 'visible')
  assert.deepEqual(pad.armsFront, { l: true, r: true })
})

test('holding the pad, the hands lean with the body (the pad tilts as he steers)', () => {
  const p = at(dot([{ at: 0, do: 'hold', item: 'pad' }, { at: 0, do: 'lean', to: -12, seconds: 0 }]), 0.5)
  const t = drawn(p)['dot-pad'].transform
  assert.match(t, /rotate\(-12\)$/)
})

// ---- moves

test('sit: down onto a seat at a design point, the legs seated (thighs forward, shins down), and he stays sat', () => {
  const d = dot([{ at: 1, do: 'sit', x: 640, y: 950, legs: 'stretch', turn: 0.25 }])
  const p = at(d, 3)
  assert.deepEqual([p.x, p.y], [640, 950])
  assert.equal(p.turn, 0.25)
  assert.deepEqual(p.legs.r.foot, SIT_LEGS.stretch.r.foot)
  assert.deepEqual(p.legs.l.foot, SIT_LEGS.down.l.foot)
  assert.equal(p.seated, true)
  // on the way he hops up a little before he drops
  assert.ok(at(d, 1.3).y < 925, String(at(d, 1.3).y))
  const now = at(dot([{ at: 0, do: 'sit', x: 600, y: 900, seconds: 0 }]), 0)
  assert.deepEqual(now.legs.l.foot, SIT_LEGS.down.l.foot, 'seconds 0: sitting from the start')
  for (const l of Object.values(SIT_LEGS)) assert.ok(l.l.foot.y > l.l.knee.y && l.r.foot.y >= l.r.knee.y - 60, 'feet under or out past the knees, never above')
})

test('pickUp takes the item at the grab, click stretches the arm at the aim with a burst at the tip, putDown lets go', () => {
  const pick = { at: 1, do: 'pickUp', item: 'remote', x: 800, y: 880 }
  const d = dot([pick, { at: 2, do: 'click', x: 1600, y: 500 }, { at: 3, do: 'putDown', x: 800, y: 880 }], { holding: 'nothing' })
  const sec = MOVES.pickUp.seconds(pick)
  assert.equal(at(d, 1 + sec * PICK_GRAB - 0.1).holding, 'nothing')
  assert.equal(at(d, 1 + sec * PICK_GRAB + 0.09).holding, 'remote')
  const aimed = at(d, 2.25), arm = aimed.arms.r
  const toward = Math.atan2(500 - (900 - (783 - 520) * 400 / 216), 1600 - (600 + (410 - 305) * 400 / 216))
  const along = Math.atan2(arm.hand.y - CANON.arms.r.from.y, arm.hand.x - CANON.arms.r.from.x)
  assert.ok(Math.abs(along - toward) < 0.05, `${along} ${toward}`)
  assert.ok(aimed.extras.length > 0, 'the burst at the tip while it clicks')
  assert.equal(at(d, 2.9).extras, '', 'the burst is gone after')
  assert.ok(Math.abs(Math.atan2(at(d, 2.9).arms.r.hand.y - CANON.arms.r.from.y, at(d, 2.9).arms.r.hand.x - CANON.arms.r.from.x) - toward) < 0.05, 'the arm stays aimed')
  const put = MOVES.putDown.seconds({})
  assert.equal(at(d, 3 + put * PUT_RELEASE + 0.09).holding, 'nothing')
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'click' }])] }, 4).join('\n'), /click needs x and y/)
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'pickUp', item: 'hat', x: 1, y: 1 }])] }, 4).join('\n'), /pickUp item is remote or pad/)
})

test('play: both hands on the pad, the fingers pressing one after another with no pauses; hard is faster', () => {
  const d = dot([{ at: 0, do: 'hold', item: 'pad' }, { at: 1, do: 'play', seconds: 3 }, { at: 4.5, do: 'play', seconds: 1, hard: true }])
  let quiet = 0
  for (let t = 1.1; t < 3.9; t += 1 / 12) { const p = at(d, t); if (!p.fingerLift?.l?.length && !p.fingerLift?.r?.length) quiet++ }
  assert.equal(quiet, 0, 'a finger is up on every step')
  assert.equal(at(d, 4.2).fingerLift?.l, undefined, 'still after')
  assert.notDeepEqual(at(d, 4.6).arms.l.hand, at(d, 4.6 + 1 / 12).arms.l.hand, 'pressing hard, the hands shake')
})

test('sigh sinks him and keeps him sunk; react lifts the brows and opens the mouth, then lets go; stand gets him up', () => {
  const d = dot([{ at: 0, do: 'sit', x: 600, y: 900, seconds: 0 }, { at: 1, do: 'sigh', sink: 8 }, { at: 3, do: 'react', seconds: 0.5 }, { at: 4, do: 'stand', x: 500, y: 880 }])
  assert.ok(near(at(d, 2.5).lift, 8))
  assert.equal(at(d, 3.2).mouth, 'small')
  assert.notEqual(at(d, 3.2).brows.l, at(d, 2.9).brows.l)
  assert.equal(at(d, 3.6).brows.l, at(d, 2.9).brows.l)
  const up = at(d, 5)
  assert.deepEqual([up.x, up.y, up.seated, up.lift], [500, 880, false, 0])
  assert.deepEqual(up.legs.l.foot, CANON.legs.l.to)
})

test('picked up with rot, the remote starts at the angle it lay at and turns into the forearm; put down with rot, it ends at it', () => {
  const pick = { at: 1, do: 'pickUp', item: 'remote', x: 800, y: 880, rot: 0 }, put = { at: 3, do: 'putDown', x: 800, y: 880, rot: 0 }
  const d = dot([pick, put], { holding: 'nothing', remote: 'r.png' })
  const turn = t => Number(drawn(at(d, t))['dot-remote-pic'].transform.match(/rotate\(([-\d.]+)\)/)[1])
  const grab = 1 + MOVES.pickUp.seconds(pick) * PICK_GRAB
  assert.ok(Math.abs(turn(grab + 0.09)) < 8, String(turn(grab + 0.09)))
  const p = at(d, 2.5), a = p.arms.r
  assert.ok(Math.abs(turn(2.5) - Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI) < 0.01, 'after it, along the forearm')
  const release = 3 + MOVES.putDown.seconds(put) * PUT_RELEASE
  assert.ok(Math.abs(turn(release - 0.05)) < 8, String(turn(release - 0.05)))
})

test('walkTo flip: a walk to the left is the walk to the right mirrored whole, so no limb crosses the body', () => {
  const left = at(dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2, flip: true }]), 1)
  const right = at(dot([{ at: 0, do: 'walkTo', x: 1100, seconds: 2 }]), 1)
  assert.equal(left.mirror, true)
  assert.equal(left.facing, 1)
  assert.deepEqual(left.arms, right.arms)
  assert.deepEqual(left.legs, right.legs)
  assert.equal(left.x, 350)
  assert.equal(at(dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2 }]), 1).mirror ?? false, false, 'without flip, as before')
  assert.match(dotPropProblems({ dots: [dot([{ at: 0, do: 'walkTo', x: 100, seconds: 2, flip: 1 }])] }, 4).join('\n'), /walkTo flip is true or left out/)
})

// owner note 2026-11-27: seen from behind, the glove hands wrap the controller's grips (index on the trigger, thumb over the top)
test('holding the pad, the hands use the wrap grip, in the pickUp and until putDown lets go', () => {
  const held = at(dot([{ at: 0, do: 'hold', item: 'pad' }]), 0.5)
  assert.deepEqual(held.grips, { l: 'wrap', r: 'wrap' })
  const pick = at(dot([{ at: 0, do: 'pickUp', item: 'pad', x: 700, y: 900, seconds: 1 }]), 1.2)
  assert.deepEqual(pick.grips, { l: 'wrap', r: 'wrap' })
  const put = dot([{ at: 0, do: 'hold', item: 'pad' }, { at: 1, do: 'putDown', x: 700, y: 900 }])
  assert.equal(at(put, 1.2).grips.l, 'wrap')
  assert.equal(at(put, 2.5).grips.l, 'rest')
})
