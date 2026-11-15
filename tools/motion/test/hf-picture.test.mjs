// The Picture shot on HyperFrames: its prop checks, its heading words and loop on the same frames as the Remotion Picture, the
// push and the loop's dash frame by frame, and the picture's place at every frame size.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build, revealPlan } from '../hf/Picture/scene.mjs'
import { assertParity, hfReveals, remotionFrames, remotionReveals } from './helpers/reveal-parity.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full, mediaFolder, px } from './helpers/stage3.mjs'
import { sceneProblems } from '../lib/props.mjs'

const slow = { timeout: 180000 }
const hf = props => sceneProblems('Picture', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Picture', props)
const IMG = '_assets/a.png'
const LOOP = { x: 0.2, y: 0.3, w: 0.2, h: 0.1, at: 0.5 }

test('HF_CHECKS.Picture gives the same problems as CHECKS.Picture, plus the heading rules, the loop tone and missing glyphs', () => {
  const shapes = [{ image: IMG }, {}, { image: '' }, { image: IMG, fit: 'fill' }, { image: IMG, push: 0.5 }, { image: IMG, push: -1 }, { image: IMG, loop: { x: 0 } }, { image: IMG, loop: { ...LOOP, x: 0.9 } }, { image: IMG, loop: LOOP, fit: 'contain', push: 0.1 }]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  for (const ok of [{ heading: '' }, { heading: null }, { heading: '   ' }, { heading: 'Illustration: the layout' }]) assert.deepEqual(hf(full({ image: IMG, ...ok })), [], JSON.stringify(ok))
  assert.deepEqual(hf(full({ image: IMG, heading: 7 })), ['Picture: heading is text (leave it out, or write "", for no heading)'])
  assert.match(hf(full({ image: IMG, heading: 'x'.repeat(120) }))[0], /^Picture: heading is 120 characters and a heading fits one row at 107 at most/)
  assert.deepEqual(hf(full({ image: IMG, heading: '🎮 Start' })), ['Picture: heading has "🎮", which Inter does not draw: use another character'])
  assert.deepEqual(hf(full({ image: IMG, loop: { ...LOOP, tone: 'gold' } })), ['Picture: loop.tone is one of point, fail, pass, quote, number'])
  assert.deepEqual(remotion(full({ image: IMG, heading: '🎮 Start' })), [])
})

const CASES = {
  'cover, no heading': { image: IMG, loop: LOOP },
  'cover, heading': { image: IMG, heading: 'Illustration: a layout' },
  'contain': { image: IMG, fit: 'contain', imageSize: { w: 800, h: 600 }, push: 0.05, originX: 0.3, originY: 0.6, loop: { ...LOOP, tone: 'fail' } },
  'contain, heading, pixelated': { image: IMG, fit: 'contain', imageSize: { w: 600, h: 900 }, heading: 'Real page', pixelated: true },
}
const SIZES = [[1280, 720], [1920, 1080], [3840, 2160], [1080, 1920]]
const withSize = (props, [width, height]) => ({ ...props, format: { ...props.format, width, height } })

test('Picture places the picture where the Remotion Picture does, at every frame size', slow, async () => {
  const { media } = mediaFolder({ pictures: { 'a.png': [800, 600] } })
  for (const [name, p] of Object.entries(CASES)) {
    for (const size of SIZES) {
      const rp = withSize(full(p), size)
      // the Remotion scene gets imageSize from the renderer; a case without one is cover, which does not read it
      const want = domOf((await remotionFrames('Picture', rp, { fps: 30, seconds: 3 }))[0]).find(e => e.tag === 'img')
      const html = (await build(rp, ctxOf(rp, { media: p.fit === 'contain' ? { [IMG]: media[IMG] } : media }))).files['index.html']
      const got = domOf(html).find(e => e.tag === 'img')
      const label = `${name} at ${size.join('x')}`
      assert.ok(got, `${label}: the page draws the picture`)
      if (!want.style.left) {
        assert.equal(got.style.inset ?? '0px', want.style.inset, label)
      } else {
        for (const k of ['left', 'top', 'width', 'height', 'border-radius']) assert.ok(Math.abs(px(got.style[k]) - px(want.style[k])) < 1e-6, `${label}: ${k} ${got.style[k]} vs ${want.style[k]}`)
      }
      assert.equal(got.style['object-fit'], want.style['object-fit'], label)
      assert.equal(got.style['image-rendering'] ?? 'auto', want.style['image-rendering'], label)
    }
  }
})

test('Picture with the flat look has no shadow; with a shadow colour in the look it has the backdrop shadow in that colour', async () => {
  const { media } = mediaFolder()
  const p0 = full({ image: IMG, fit: 'contain' })
  const p = { ...p0, theme: { ...p0.theme, light: null, glow: null, shadow: null } }
  const flat = domOf((await build(p, ctxOf(p, { media }))).files['index.html']).find(e => e.tag === 'img')
  assert.equal(flat.style['box-shadow'], undefined)
  const lit = { ...p, theme: { ...p.theme, shadow: '#04050c' } }
  const shaded = domOf((await build(lit, ctxOf(lit, { media }))).files['index.html']).find(e => e.tag === 'img')
  assert.match(shaded.style['box-shadow'], /^0 14px 60px rgb\(from var\(--shadow\) r g b \/ 0\.55\)$/)
})

async function frameParity(props, label) {
  const { media } = mediaFolder()
  const seconds = 3
  const p = full(props, { seconds })
  const page = (await build(p, ctxOf(p, { media }))).files['index.html']
  // heading words and the loop's first frame
  const r = await remotionReveals('Picture', p, { fps: 30, seconds })
  const h = hfReveals(page, { fps: 30, tokens: p.tokens, seconds })
  if (p.heading && p.heading.trim()) assertParity(r, h, label)
  const rf = (await remotionFrames('Picture', p, { fps: 30, seconds })).map(html => {
    const els = domOf(html)
    const push = els.find(e => e.style.inset === '0' && e.style.transform?.startsWith('scale('))
    const paths = els.filter(e => e.tag === 'path')
    return { scale: px(push?.style.transform.slice(6)) ?? 1, paths: paths.map(e => px(e.attrs['stroke-dashoffset'])) }
  })
  const hfr = await hfFrames(page, { tokens: p.tokens, fps: 30, seconds }, els => {
    const push = els.find(e => e.id === 'push')
    const op = e => (e.opacity ?? Number(e.style.opacity ?? 1))
    return { scale: push.scale ?? 1, paths: ['loop1', 'loop2'].map(id => els.find(e => e.id === id)).filter(Boolean).map(e => (op(e) === 1 ? e.strokeDashoffset : null)) }
  })
  rf.forEach((a, f) => {
    assert.ok(Math.abs(a.scale - hfr[f].scale) < 1e-5, `${label} frame ${f}: scale ${a.scale} vs ${hfr[f].scale}`)
    for (let i = 0; i < 2; i++) {
      const want = a.paths[i] ?? null
      const got = hfr[f].paths[i] ?? null
      if (want === null || got === null) assert.equal(got, want, `${label} frame ${f}: path ${i + 1} shown`)
      else assert.ok(Math.abs(want - got) < 1e-3, `${label} frame ${f}: path ${i + 1} dash ${want} vs ${got}`)
    }
  })
  return rf
}

test('Picture: the push, the loop frame and its dash match the Remotion Picture on every frame', slow, async () => {
  const a = await frameParity({ image: IMG, push: 0.08, originX: 0.25, originY: 0.75, loop: LOOP, heading: 'A heading here' }, 'push and loop')
  assert.ok(a.some(f => f.scale > 1.05) && a.some(f => f.paths.length === 2) && a.some(f => f.paths.length === 0))
  await frameParity({ image: IMG, loop: { ...LOOP, at: 1.234, tone: 'pass' } }, 'late loop, no push')
  await frameParity({ image: IMG, heading: 'Only a heading' }, 'heading only')
})

test('Picture reveal plan: the heading words and the loop', () => {
  const p = full({ image: IMG, heading: 'Two words', loop: LOOP })
  const plan = revealPlan(p, p.tokens)
  assert.deepEqual(plan.words.map(w => [w.text, w.at]), [['Two', 0.1], ['words', 0.15000000000000002]])
  assert.deepEqual(plan.marks, [{ what: 'loop', at: 0.5 }])
  assert.deepEqual(revealPlan(full({ image: IMG }), p.tokens), { words: [], marks: [] })
})

test('Picture stops with a sentence for a picture that is not in the media', async () => {
  const p = full({ image: IMG })
  await assert.rejects(build(p, ctxOf(p, { media: {} })), /Picture: image "_assets\/a\.png" is not a picture the shot carries/)
})

test('Picture draws a loop in any highlight colour the Remotion Picture does, quote and number included', async () => {
  const { media } = mediaFolder()
  for (const tone of ['point', 'fail', 'pass', 'quote', 'number']) {
    const p = full({ image: IMG, loop: { ...LOOP, tone } })
    assert.deepEqual(hf(p), [], tone)
    const path = domOf((await build(p, ctxOf(p, { media }))).files['index.html']).find(e => e.id === 'loop1')
    assert.match(path.attrs.style, new RegExp(`stroke:var\\(--h-${tone}\\)`), tone)
  }
})

test('a contained picture whose size ffprobe cannot read (an svg) sits in the band box, like the Remotion Picture', async () => {
  const { dir } = mediaFolder()
  const fs = await import('node:fs')
  const path = await import('node:path')
  const svg = path.join(dir, '_assets', 's.svg')
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
  for (const heading of [undefined, 'Has a heading']) {
    const p = full({ image: '_assets/s.svg', fit: 'contain', ...(heading ? { heading } : {}) })
    const want = domOf((await remotionFrames('Picture', p, { fps: 30, seconds: 3 }))[0]).find(e => e.tag === 'img')
    const got = domOf((await build(p, ctxOf(p, { media: { '_assets/s.svg': svg } }))).files['index.html']).find(e => e.tag === 'img')
    for (const k of ['left', 'top', 'width', 'height']) assert.ok(Math.abs(px(got.style[k]) - px(want.style[k])) < 1e-6, `${heading ?? 'no heading'}: ${k}`)
  }
})
