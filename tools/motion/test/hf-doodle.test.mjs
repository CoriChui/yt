// The Doodle shot on HyperFrames: its prop checks, its heading words, and the card's fade, move, scale and exit frame by frame
// against the Remotion Doodle, for a hold, no hold, a fade exit and an exit Remotion does not know.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build, revealPlan } from '../hf/Doodle/scene.mjs'
import { assertParity, hfReveals, remotionFrames, remotionReveals, VISIBLE } from './helpers/reveal-parity.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full, mediaFolder, px } from './helpers/stage3.mjs'
import { sceneProblems } from '../lib/props.mjs'

const slow = { timeout: 180000 }
const hf = props => sceneProblems('Doodle', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Doodle', props)
const IMG = '_assets/a.png'
const POP = { image: IMG, at: 0.5, hold: 1, x: 0.5, y: 0.5, h: 0.4, tilt: 3 }

test('HF_CHECKS.Doodle gives the same problems as CHECKS.Doodle, plus the heading rules and missing glyphs', () => {
  const shapes = [{ pop: POP }, {}, { pop: 'x' }, { pop: { ...POP, image: '' } }, { pop: { ...POP, at: 'now' } }, { pop: { ...POP, hold: 'long' } }, { pop: { ...POP, x: 2 } }, { pop: { ...POP, y: -1 } }, { pop: { ...POP, h: 0.95 } }, { pop: { ...POP, hold: undefined } }]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  for (const ok of [{ heading: '' }, { heading: null }, { heading: '  ' }, { heading: 'Illustration: a sketch' }]) assert.deepEqual(hf(full({ pop: POP, ...ok })), [], JSON.stringify(ok))
  assert.deepEqual(hf(full({ pop: POP, heading: 7 })), ['Doodle: heading is text (leave it out, or write "", for no heading)'])
  assert.match(hf(full({ pop: POP, heading: 'x'.repeat(120) }))[0], /^Doodle: heading is 120 characters/)
  assert.deepEqual(hf(full({ pop: POP, heading: '🎮 Go' })), ['Doodle: heading has "🎮", which Inter does not draw: use another character'])
  assert.deepEqual(remotion(full({ pop: POP, heading: '🎮 Go' })), [])
})

const wrapOf = html => domOf(html).find(e => e.style.translate !== undefined && e.style.transform?.startsWith('translate('))
const state = html => {
  const w = wrapOf(html)
  if (!w) return null
  const [, y, s] = w.style.transform.match(/translate\([-\d.e]+px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/).map(Number)
  return { opacity: px(w.style.opacity), x: px(w.style.translate.split(' ')[0]), y, scale: s }
}

async function frames(props, label, o = {}) {
  const { media } = mediaFolder()
  const seconds = o.seconds ?? 3
  const p = full(props, { seconds })
  const page = (await build(p, ctxOf(p, { media }))).files['index.html']
  const want = (await remotionFrames('Doodle', p, { fps: 30, seconds })).map(state)
  const op = e => e.opacity ?? Number(e.style.opacity ?? 1)
  const got = await hfFrames(page, { tokens: p.tokens, fps: 30, seconds }, els => {
    const exit = els.find(e => e.id === 'exit')
    const enter = els.find(e => e.id === 'enter')
    return { opacity: op(exit) * op(enter), x: exit.x ?? 0, y: enter.y ?? 0, scale: enter.scale ?? 1 }
  })
  want.forEach((w, f) => {
    const g = got[f]
    if (w === null) {
      assert.ok(g.opacity <= VISIBLE || g.x >= 1920, `${label} frame ${f}: gone on Remotion, so not drawn here (opacity ${g.opacity}, x ${g.x})`)
      return
    }
    for (const k of ['opacity', 'scale']) assert.ok(Math.abs(w[k] - g[k]) < 1e-5, `${label} frame ${f}: ${k} ${w[k]} vs ${g[k]}`)
    for (const k of ['x', 'y']) assert.ok(Math.abs(w[k] - g[k]) < 1e-2, `${label} frame ${f}: ${k} ${w[k]} vs ${g[k]}`)
  })
  return want
}

test('Doodle: the card comes in and leaves on the Remotion frames (slide exit)', slow, async () => {
  const w = await frames({ pop: POP, heading: 'A sketch' }, 'slide')
  assert.ok(w.some(s => s === null) && w.some(s => s && s.x > 100), 'it enters, slides off and is removed')
})
test('Doodle: no hold ends the card with the shot; fade exit; an unknown exit stays', slow, async () => {
  await frames({ pop: { ...POP, hold: undefined } }, 'no hold')
  const f = await frames({ pop: { ...POP, exit: 'fade' } }, 'fade')
  assert.ok(f.some(s => s && s.opacity < 1 && s.opacity > 0))
  const stay = await frames({ pop: { ...POP, exit: 'spin' } }, 'unknown exit')
  assert.ok(stay.some(s => s && s.x === 0 && s.opacity === 1) && stay[stay.length - 1] === null, 'the card stays, then Remotion drops it a second after the exit time')
})

test('Doodle: a negative pop.at has the card in at frame 0, like Remotion, and the exit stays on its time', slow, async () => {
  const w = await frames({ pop: { ...POP, at: -0.5, hold: 2 } }, 'negative at')
  assert.ok(w[0] && w[0].opacity === 1, 'Remotion has the card in at frame 0')
})

test('Doodle heading words reveal on the Remotion frames, and the plan names the card and exit times', slow, async () => {
  const { media } = mediaFolder()
  const p = full({ pop: POP, heading: 'A longer sketch heading' })
  const page = (await build(p, ctxOf(p, { media }))).files['index.html']
  assertParity(await remotionReveals('Doodle', p, { fps: 30, seconds: 3 }), hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 3 }), 'doodle heading')
  const plan = revealPlan(p, p.tokens)
  assert.equal(plan.words.length, 4)
  assert.deepEqual(plan.marks, [{ what: 'card', at: 0.5 }, { what: 'exit', at: 1.5 }])
  const open = revealPlan(full({ pop: { ...POP, hold: undefined } }), p.tokens)
  assert.equal(open.marks[1].at, 3 - (p.tokens.dur.wipe + 0.1))
})

test('Doodle keeps the card where the Remotion Doodle puts it, fitted under a tall heading', slow, async () => {
  const { media } = mediaFolder()
  for (const [props, label] of [[{ pop: POP }, 'plain'], [{ pop: { ...POP, h: 0.85, y: 0.55, x: 0.3, tilt: -4 }, heading: 'Tall card' }, 'fitted']]) {
    for (const size of [[1280, 720], [1920, 1080], [3840, 2160]]) {
      const p = { ...full(props), format: { width: size[0], height: size[1], fps: 30 } }
      const page = domOf((await build(p, ctxOf(p, { media }))).files['index.html'])
      const want = domOf((await remotionFrames('Doodle', p, { fps: 30, seconds: 3 }))[40])
      const a = page.find(e => e.tag === 'img')
      const b = want.find(e => e.tag === 'img')
      for (const k of ['left', 'top', 'height']) assert.equal(px(a.style[k]), px(b.style[k]), `${label} ${size}: ${k}`)
      assert.equal(a.style.transform, b.style.transform, `${label} ${size}: tilt`)
      const fa = page.find(e => e.style['transform-origin'] === '960px 0px')
      const fb = want.find(e => e.style['transform-origin'] === '960px 0px')
      assert.equal(fa?.style.transform, fb?.style.transform, `${label} ${size}: fit`)
    }
  }
})

test('Doodle draws no drop shadow in the flat look, and the backdrop shadow colour when the look has one', async () => {
  const { media } = mediaFolder()
  const p0 = full({ pop: POP })
  const flat = { ...p0, theme: { ...p0.theme, light: null, glow: null, shadow: null } }
  assert.equal(domOf((await build(flat, ctxOf(flat, { media }))).files['index.html']).find(e => e.tag === 'img').style.filter, undefined)
  const lit = domOf((await build(p0, ctxOf(p0, { media }))).files['index.html']).find(e => e.tag === 'img').style.filter
  assert.match(lit, /^drop-shadow\(0 34px 44px rgb\(from var\(--shadow\) r g b \/ 0\.7\)\) drop-shadow\(0 6px 10px rgb\(from var\(--shadow\) r g b \/ 0\.5\)\)$/)
})
