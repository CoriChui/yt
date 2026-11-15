// The HyperFrames Focus page, run through real GSAP frame by frame, draws what lib/focus-move.mjs says for every frame
// (and so what the Remotion Focus draws, test/focus-move.test.mjs): camera, push-in, blurs, covers, pane dim, underline,
// ring and pop card. Also the clip tag, the draft scale, the sound it hands back, and HF_CHECKS.Focus.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build } from '../hf/Focus/scene.mjs'
import { focusDraw, popAt } from '../lib/focus-move.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { FOCUS_CASES, sample } from './helpers/focus-cases.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full } from './helpers/stage3.mjs'

const W = 1920
const H = 1080
const FPS = 30
const CLIP = '_assets/c.mp4'
const MEDIA = { [CLIP]: '/nowhere/c.mp4', '_assets/p.png': '/nowhere/p.png' }
const close = (a, b, label, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`)

const propsOf = (props, o = {}) => {
  const p = full({ video: CLIP, fit: { x: 0, y: 0, w: W, h: H }, ...props, ...(props.pop ? { pop: { ...props.pop, image: '_assets/p.png' } } : {}) }, { fps: FPS, seconds: props.seconds })
  return { ...p, ...o }
}
const pageOf = async (p, o = {}) => (await build(p, ctxOf(p, { media: MEDIA, ...o }))).files['index.html']

const shown = e => e && e.display !== 'none'

test('the HyperFrames Focus draws every frame of every Focus case as focusDraw and popAt say', { timeout: 120000 }, async () => {
  for (const [label, props] of FOCUS_CASES) {
    const p = propsOf(props)
    const html = await pageOf(p)
    const got = await hfFrames(html, { tokens: p.tokens, fps: FPS, seconds: p.seconds }, els => {
      const by = id => els.find(e => e.id === id)
      const slots = name => els.filter(e => new RegExp(`^${name}\\d+$`).test(e.id) && shown(e)).map(e => ({ x: e.left, y: e.top, w: e.width, h: e.height, e: { '--fill': e['--fill'], scaleX: e.scaleX, borderRadius: e.borderRadius, opacity: e.opacity, borderWidth: e.borderWidth } }))
      return {
        dz: by('drift').scale, cam: { s: by('cam').scale, tx: by('cam').x, ty: by('cam').y },
        blur: slots('blur'), hide: slots('hide'), lines: slots('line'), rings: slots('ring'),
        pane: shown(by('pane')) ? { opacity: by('pane').opacity, d: by('panePath').attr?.d } : null,
        pop: by('pop') && shown(by('pop')) ? { ...by('pop') } : null,
      }
    })
    got.forEach((g, f) => {
      const t = f / FPS
      const want = focusDraw(p, t)
      const at = `${label}, frame ${f}`
      close(g.dz, want.dz, `${at} dz`)
      for (const k of ['s', 'tx', 'ty']) close(g.cam[k], want.cam[k], `${at} cam.${k}`)
      for (const key of ['blur', 'hide', 'lines', 'rings']) {
        assert.equal(g[key].length, want[key].length, `${at} ${key} count`)
        g[key].forEach((r, i) => ['x', 'y', 'w', 'h'].forEach(c => close(r[c], want[key][i][c], `${at} ${key}[${i}].${c}`)))
      }
      g.hide.forEach((r, i) => assert.equal(r.e['--fill'], want.hide[i].color ?? 'var(--c-bg)', `${at} cover colour`))
      g.lines.forEach((r, i) => { close(r.e.scaleX, want.lines[i].scaleX, `${at} underline draw`); close(r.e.borderRadius, want.lines[i].radius, `${at} underline radius`) })
      g.rings.forEach((r, i) => { close(r.e.opacity, want.rings[i].opacity, `${at} ring opacity`); close(r.e.borderWidth, want.rings[i].border, `${at} ring border`) })
      assert.equal(!!g.pane, !!want.pane, `${at} pane shown`)
      if (g.pane) { close(g.pane.opacity, want.pane.opacity, `${at} pane opacity`); assert.equal(g.pane.d, want.pane.d, `${at} pane path`) }
      const pop = p.pop ? popAt(p.pop, t, { width: W, height: H, fps: FPS }) : null
      assert.equal(!!g.pop, !!pop, `${at} pop shown`)
      if (pop) {
        close(g.pop.opacity, pop.opacity, `${at} pop opacity`)
        close(g.pop.x, pop.dx, `${at} pop dx`)
        close(g.pop.y, pop.dy, `${at} pop dy`)
        close(g.pop.rotation, pop.rot, `${at} pop rot`)
        close(g.pop.scale, pop.scale, `${at} pop scale`)
        assert.deepEqual([g.pop.xPercent, g.pop.yPercent], [-50, -50], `${at} pop centred`)
      }
    })
  }
})

test('the clip is a muted video at the fit, timed to the shot and played at its rate; sound comes back unless muted', async () => {
  const p = propsOf({ seconds: 2, rate: 0.5, stage: true, sharp: true, fit: { x: 100, y: 50, w: 1720, h: 980 }, samples: [sample(0)] })
  p.theme = { ...p.theme, shadow: null }
  const built = await build(p, ctxOf(p, { media: MEDIA }))
  const els = domOf(built.files['index.html'])
  const v = els.find(e => e.tag === 'video')
  const win = els.find(e => e.id === 'window')
  assert.equal(v.attrs.src, `./${CLIP}`)
  assert.ok('muted' in v.attrs || /\bmuted\b/.test(built.files['index.html'].match(/<video[^>]*>/)[0]), 'muted')
  assert.deepEqual([v.dataset.start, v.dataset.duration, v.dataset.trackIndex, v.dataset.playbackRate], ['0', '2', '0', '0.5'])
  assert.deepEqual([win.style.left, win.style.top, win.style.width, win.style.height, win.style.overflow], ['100px', '50px', '1720px', '980px', 'hidden'])
  assert.deepEqual([v.style.width, v.style.height], ['1720px', '980px'])
  assert.match(built.files['index.html'], /#window video,#window img\{image-rendering:pixelated\}/)
  assert.equal(win.style['border-radius'], `${p.theme.backdrop?.radius ?? 8}px`)
  assert.equal(win.style['box-shadow'], undefined, 'no window shadow without a look shadow colour')
  const lit = propsOf({ seconds: 2, stage: true, samples: [sample(0)] }, {})
  lit.theme = { ...lit.theme, shadow: '#000000' }
  assert.match(domOf(await pageOf(lit)).find(e => e.id === 'window').style['box-shadow'], /var\(--shadow\)/)
  assert.deepEqual(built.sound, { media: CLIP, rate: 0.5 })
  const muted = propsOf({ seconds: 2, mute: true, samples: [sample(0)] })
  assert.equal((await build(muted, ctxOf(muted, { media: MEDIA }))).sound, undefined)
})

test('a draft page is the final page with another frame scale', async () => {
  const p = propsOf({ seconds: 1, samples: [sample(0)] })
  const fin = await pageOf(p, { width: 3840, height: 2160 })
  const draft = await pageOf(p, { width: 1280, height: 720 })
  const frame = html => domOf(html).find(e => e.id === 'frame').style.transform
  assert.equal(frame(fin), 'scale(2)')
  assert.equal(frame(draft), 'scale(0.6666666666666666)')
  const body = html => html.slice(html.indexOf('<div id="drift"'), html.indexOf('<div id="design"'))
  assert.equal(body(fin), body(draft))
})

test('a clip the shot does not carry is a plain sentence', async () => {
  const p = propsOf({ seconds: 1, samples: [sample(0)] })
  await assert.rejects(build(p, ctxOf(p, { media: {} })), /Focus: video "_assets\/c.mp4" is not a clip the shot carries/)
})

test('HF_CHECKS.Focus names a missing clip, fit or samples, a rate out of range and an unknown kind', () => {
  const bad = props => sceneProblems('Focus', props, { engine: 'hyperframes' })
  assert.deepEqual(bad({ video: CLIP, fit: { x: 0, y: 0, w: 10, h: 10 }, samples: [] }), [])
  assert.deepEqual(bad({}), ['Focus: needs video ("file:~/clip.mp4")', 'Focus: fit needs x, y, w and h (frame pixels)', 'Focus: samples is a list'])
  assert.deepEqual(bad({ video: CLIP, fit: { x: 0, y: 0, w: 10, h: 10 }, samples: [], rate: 20 }), ['Focus: rate is a number from 0.1 to 10'])
  assert.deepEqual(bad({ video: CLIP, fit: { x: 0, y: 0, w: 10, h: 10 }, samples: [], kind: 'glow' }), ['Focus: kind is one of fail, point, pass, quote, number'])
})

test('no grain over the footage, whatever grain the tokens carry (the Remotion Focus had none)', async () => {
  const p = propsOf({ seconds: 1, samples: [sample(0)] })
  p.tokens = { ...p.tokens, grain: 0.05 }
  const html = await pageOf(p)
  assert.equal(domOf(html).some(e => e.id === 'grain'), false)
})
