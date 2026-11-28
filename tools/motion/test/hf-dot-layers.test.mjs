// Dot rig: picture layers (owner pick 2026-11-26, scene 1 on the ChatGPT plate): a plate behind Dot and props in front
// of it, all wobbling on Dot's boil seed, a prop that shakes (the alarm clock) and a label that changes (its digits).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { layerMarkup, layersAt, layerProblems, strokesAt } from '../hf/Dot/layers.js'
import { build, dotPropProblems } from '../hf/Dot/scene.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { lookFor } from '../lib/shots.mjs'
import { mediaFolder } from './helpers/stage3.mjs'

const look = () => lookFor({ engine: 'hyperframes' }, 'Dot', loadChannelConfig('story').config.look.motion)

const dot = { id: 'dot', x: 960, y: 900, size: 400, actions: [] }
const CLOCK = { image: '_assets/clock.png', x: 1337, y: 477, width: 552, ink: 1.6, shake: [{ at: 2, seconds: 3.8 }], ring: true,
  label: { text: '06:59', x: 1611, y: 687, size: 54, changes: [{ at: 2, text: '07:00' }] } }

test('a layer list builds: the plate behind the Dots, a front layer over them, every picture wobbling', async () => {
  const { media } = mediaFolder({ pictures: { 'room.png': [1672, 941], 'blanket.png': [1672, 941], 'clock.png': [1672, 941] } })
  const props = { dots: [dot], layers: [{ image: '_assets/room.png' }, { image: '_assets/blanket.png', x: 210, y: 501, width: 1505, front: true }, { ...CLOCK, front: true }] }
  const html = (await build(props, { width: 1920, height: 1080, fps: 30, seconds: 8, look: look(), media })).files['index.html']
  const at = s => html.indexOf(s)
  assert.ok(at('href="./_assets/room.png"') > 0 && at('href="./_assets/room.png"') < at('id="dot-body"'), 'the plate is behind Dot')
  assert.ok(at('href="./_assets/blanket.png"') > at('id="dot-body"'), 'the blanket is in front of Dot')
  // the height follows the picture: 1505 x 941 / 1672
  assert.match(html, /href="\.\/_assets\/blanket\.png" x="210" y="501" width="1505" height="847"/)
  assert.equal((html.match(/filter="url\(#layer-boil\)"/g) ?? []).length, 3)
  assert.match(html, /feMorphology operator="erode" radius="1.6"/)
  assert.match(html, /id="layer-2-label"[^>]*>06:59</)
})

test('a picture the shot does not carry is refused with a sentence', async () => {
  await assert.rejects(build({ dots: [dot], layers: [{ image: '_assets/none.png' }] }, { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media: {} }),
    /layers\[0\]\.image "_assets\/none\.png" is not a picture the shot carries/)
})

test('the layers wobble on the boil seed, shake only while they ring, and labels change at their time', () => {
  const sizes = { '_assets/clock.png': { w: 1672, h: 941 } }
  const before = layersAt([CLOCK], 1.0, 23), ringing = layersAt([CLOCK], 2.5, 23), later = layersAt([CLOCK], 6.0, 23)
  assert.equal(before.seed, 23)
  assert.equal(before.layers[0].transform, '')
  assert.equal(before.layers[0].ring, false)
  assert.equal(before.layers[0].label, '06:59')
  assert.notEqual(ringing.layers[0].transform, '')
  assert.equal(ringing.layers[0].ring, true)
  assert.equal(ringing.layers[0].label, '07:00')
  assert.equal(later.layers[0].transform, '')
  assert.equal(later.layers[0].label, '07:00')
  // two shake positions, swapped every other step
  assert.notEqual(layersAt([CLOCK], 2.0, 23).layers[0].transform, layersAt([CLOCK], 2.0 + 2 / 12, 23).layers[0].transform)
  assert.ok(layerMarkup([CLOCK], sizes).includes('id="layer-0-ring"'))
})

test('the props check takes layers, and says what is wrong with one', () => {
  assert.deepEqual(dotPropProblems({ dots: [dot], layers: [{ image: 'a.png' }, CLOCK] }), [])
  assert.deepEqual(dotPropProblems({ dots: [dot], layerWobble: 0 }), [])
  const bad = l => layerProblems([l]).join('\n')
  assert.match(layerProblems('x').join('\n'), /layers must be a list/)
  assert.match(bad({}), /layers\[0\]: needs image/)
  assert.match(bad({ image: 'a.png', x: 'left' }), /x, y and width must be numbers/)
  assert.match(bad({ image: 'a.png', ink: 9 }), /ink must be a number from 0 to 4/)
  assert.match(bad({ image: 'a.png', shake: [{ at: 1 }] }), /shake: each needs at and seconds/)
  assert.match(bad({ image: 'a.png', label: { text: 3 } }), /label needs text, x, y and size/)
  assert.match(dotPropProblems({ dots: [dot], layerWobble: 12 }).join('\n'), /layerWobble must be a number from 0 to 8/)
})

// owner check 2026-11-26 (scene 1 through the rig): the arms showed over the blanket, and the ring stood off the clock
test('a tucked Dot keeps its arms and legs inside its body outline (under a blanket)', async () => {
  const { CANON } = await import('../hf/Dot/parts.mjs')
  const ctx = { width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media: {} }
  const html = (await build({ dots: [{ ...dot, tucked: true }] }, ctx)).files['index.html']
  assert.match(html, /<g id="dot" clip-path="url\(#dot-tucked\)">/)
  assert.ok(html.includes(`<clipPath id="dot-tucked" clipPathUnits="userSpaceOnUse"><path d="${CANON.body}"/></clipPath>`))
  assert.ok(!(await build({ dots: [dot] }, ctx)).files['index.html'].includes('dot-tucked'))
  assert.match(dotPropProblems({ dots: [{ ...dot, tucked: 'yes' }] }).join('\n'), /tucked must be true or false/)
})

test('the ring stands around the box it is given (the clock, not the picture with its margins)', () => {
  const box = { x: 1490, y: 500, width: 250, height: 260 }
  const m = layerMarkup([{ ...CLOCK, ring: box }], { '_assets/clock.png': { w: 1672, h: 941 } })
  assert.match(m, /id="layer-0-ring" d="M1464 /, 'the left marks start 26 px left of the box')
  assert.deepEqual(layerProblems([{ image: 'a.png', ring: box }]), [])
  assert.match(layerProblems([{ image: 'a.png', ring: { x: 1 } }]).join('\n'), /ring is true, or the box \{ x, y, width, height \}/)
  assert.equal(layersAt([{ ...CLOCK, ring: box }], 2.5, 7).layers[0].ring, true)
})

// owner note 2026-11-26: Dot farts under the blanket before the alarm rings; the stink rises over the blanket, a
// front layer, so a stroke may be drawn in front of everything (front: true)
test('strokes: front: true draws a stroke over the front layers, keeping its index', async () => {
  const strokes = [{ d: 'M1 1 L2 2', at: 0, until: 1 }, { d: 'M900 800 Q880 700 905 600', at: 1, until: 3, color: '#8A8A8A', front: true }]
  assert.deepEqual(dotPropProblems({ dots: [dot], strokes }, 10), [])
  assert.match(dotPropProblems({ dots: [dot], strokes: [{ d: 'M0 0', at: 0, until: 1, front: 'yes' }] }, 10).join('\n'), /strokes\[0\]: front must be true or false/)
  const { media } = mediaFolder({ pictures: { 'blanket.png': [1672, 941] } })
  const html = (await build({ dots: [dot], strokes, layers: [{ image: '_assets/blanket.png', front: true }] }, { width: 1920, height: 1080, fps: 30, seconds: 4, look: look(), media })).files['index.html']
  const body = html.slice(html.indexOf('<svg id="stage"'))
  assert.ok(body.indexOf('id="stroke-0"') < body.indexOf('<g id="dot"'), 'behind the Dots by default')
  assert.ok(body.indexOf('id="stroke-1"') > body.indexOf('_assets/blanket.png'), 'over the front layer')
})

// owner note 2026-11-26: the fart puffs the blanket up; a shake rattles it (and shows its corner), so a layer may puff:
// it swells from the frame's bottom (where a blanket runs off it) and settles, over the puff's seconds
test('a layer puffs: it swells about its middle on the frame bottom and settles back', () => {
  const blanket = { image: 'b.png', x: 210, y: 501, width: 1505, puff: [{ at: 1, seconds: 0.4 }] }
  assert.deepEqual(layerProblems([blanket]), [])
  assert.match(layerProblems([{ ...blanket, puff: [{ at: 1 }] }]).join('\n'), /puff: each needs at and seconds/)
  assert.equal(layersAt([blanket], 0.9, 7).layers[0].transform, '')
  const mid = layersAt([blanket], 1.2, 7).layers[0].transform
  assert.match(mid, /^translate\(962\.5 1080\) scale\(1\.0\d+ 1\.0\d+\) translate\(-962\.5 -1080\)$/)
  assert.equal(layersAt([blanket], 1.5, 7).layers[0].transform, '')
})

// owner pick 2026-11-26: a second fart sign, the puff cloud (the comics' dust puff): a filled shape with an ink line that
// grows out of a point, drifts and fades over its life
test('strokes: a filled stroke grows about its origin, drifts by move and fades out', async () => {
  const cloud = { d: 'M500 900 a20 20 0 1 1 40 0 Z', at: 1, until: 2, fill: '#C9D8B6', color: 'var(--c-ink)', width: 3,
    origin: { x: 520, y: 900 }, grow: [0.3, 1], move: { x: -60, y: -80 }, fade: true }
  assert.deepEqual(dotPropProblems({ dots: [dot], strokes: [cloud] }, 10), [])
  assert.match(dotPropProblems({ dots: [dot], strokes: [{ ...cloud, origin: undefined }] }, 10).join('\n'), /strokes\[0\]: grow needs origin/)
  assert.match(dotPropProblems({ dots: [dot], strokes: [{ ...cloud, move: { x: 1 } }] }, 10).join('\n'), /strokes\[0\]: move needs x and y/)
  const html = (await build({ dots: [dot], strokes: [cloud] }, { width: 1920, height: 1080, fps: 30, seconds: 4, look: look(), media: {} })).files['index.html']
  assert.match(html, /<path id="stroke-0" d="M500 900 a20 20 0 1 1 40 0 Z" fill="#C9D8B6" stroke="var\(--c-ink\)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" visibility="hidden"\/>/)
  const start = strokesAt([cloud], 1, 12)[0], mid = strokesAt([cloud], 1.5, 12)[0]
  assert.equal(start.transform, 'translate(520 900) scale(0.3) translate(-520 -900)')
  assert.equal(start.opacity, 1)
  // eased out: it pops, then slows (u 0.5 is 0.75 of the way)
  assert.equal(mid.transform, 'translate(475 840) scale(0.825) translate(-520 -900)')
  assert.ok(mid.opacity < 1 && mid.opacity > 0)
  // a plain line keeps no transform and stays opaque
  assert.deepEqual(strokesAt([{ d: 'M0 0 L1 1', at: 0, until: 1 }], 0.5, 12)[0], { visible: true, offset: 0, transform: '', opacity: 1 })
})

// owner note 2026-11-27: a remote or pad lying on a sofa or table must read in the plate's perspective: a key may flatten it
test('a layer key may flat: it squashes vertically on screen after the turn, and eases between keys', () => {
  const rem = { image: 'r.png', x: 600, y: 780, width: 60, keys: [{ at: 0, x: 600, y: 780, rot: 80, flat: 0.4 }, { at: 1, x: 600, y: 780, rot: 80, flat: 1 }] }
  assert.deepEqual(layerProblems([rem]), [])
  assert.match(layerProblems([{ ...rem, keys: [{ at: 0, x: 1, y: 1, flat: 0 }] }]).join('\n'), /flat from above 0 to 1/)
  assert.match(layerProblems([{ ...rem, keys: [{ at: 0, x: 1, y: 1, flat: 1.5 }] }]).join('\n'), /flat from above 0 to 1/)
  const start = layersAt([rem], 0, 7).layers[0].transform, end = layersAt([rem], 1.2, 7).layers[0].transform
  assert.match(start, /scale\(1 0\.4\) rotate\(80\)/)
  assert.doesNotMatch(end, /scale\(1 [\d.]+\) rotate/)
})
