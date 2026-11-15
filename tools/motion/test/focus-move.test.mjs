// The Focus move without Remotion (lib/focus-move.mjs) gives, on every frame, what the Remotion Focus draws: the camera,
// the push-in, the covers and blurs, the pane dim, the spot boxes and the underline, and the pop card. The Remotion side
// is the real src/Focus.tsx rendered to markup frame by frame (test/helpers/reveal-parity.mjs).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { focusDraw, popAt } from '../lib/focus-move.mjs'
import { spring } from '../lib/kit/spring.mjs'
import { remotionFrames } from './helpers/reveal-parity.mjs'
import { parseDom } from './helpers/hf-frames.mjs'

const require = createRequire(import.meta.url)
const slow = { timeout: 240000 }
const FPS = 30
const W = 1920
const H = 1080

test('spring matches the Remotion spring on whole and part frames, for the pop and the default configs', () => {
  const remotion = require('remotion')
  for (const config of [{ damping: 9, stiffness: 190, mass: 0.7 }, {}, { damping: 30, stiffness: 100, mass: 1 }]) {
    for (const fps of [30, 60]) {
      for (let f = -2; f <= 70; f += 0.37) {
        const want = remotion.spring({ frame: f, fps, config })
        assert.ok(Math.abs(spring(f, fps, config) - want) < 1e-9, `frame ${f} at ${fps} fps, ${JSON.stringify(config)}: ${spring(f, fps, config)} vs ${want}`)
      }
    }
  }
})

const num = v => Number.parseFloat(v)
const close = (a, b, label, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`)
const box = st => ({ x: num(st.left), y: num(st.top), w: num(st.width), h: num(st.height) })
const numsOf = s => (String(s).match(/-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []).map(Number)

/** What one frame of Remotion Focus markup draws, read from its tags. */
function remotionDraw(html) {
  const els = parseDom(html)
  const style = e => e.style
  const cam = els.find(e => style(e)['transform-origin'] === '0 0')
  const drift = els.find(e => style(e)['transform-origin'] === '50% 50%' && style(e).transform)
  const [tx, ty, s] = numsOf(style(cam).transform)
  const blur = els.filter(e => style(e)['backdrop-filter']).map(e => box(style(e)))
  const hide = els.filter(e => e.parent === cam && e.tag === 'div' && style(e).background && !style(e)['backdrop-filter'] && !/scaleX/.test(style(e).transform ?? '')).map(e => ({ ...box(style(e)), color: style(e).background }))
  const paths = els.filter(e => e.tag === 'path')
  const pane = paths.find(p => !/,0\)$/.test(p.attrs.fill))
  const lines = els.filter(e => /scaleX/.test(style(e).transform ?? '')).map(e => ({ ...box(style(e)), radius: num(style(e)['border-radius']), scaleX: numsOf(style(e).transform)[0] }))
  const rings = els.filter(e => style(e).border).map(e => ({ ...box(style(e)), border: num(style(e).border), radius: num(style(e)['border-radius']), opacity: num(style(e).opacity) }))
  const img = els.find(e => e.tag === 'img')
  return {
    dz: drift ? numsOf(style(drift).transform)[0] : 1,
    cam: { s, tx, ty },
    blur,
    hide,
    pane: pane ? { d: numsOf(pane.attrs.d), opacity: numsOf(pane.attrs.fill)[3] } : null,
    lines,
    rings,
    pop: img ? { opacity: num(style(img).opacity ?? 1), nums: numsOf(style(img).transform), left: num(style(img).left), top: num(style(img).top), height: num(style(img).height) } : null,
  }
}

const sameBoxes = (a, b, label) => {
  assert.equal(a.length, b.length, `${label}: count`)
  a.forEach((r, i) => ['x', 'y', 'w', 'h'].forEach(k => close(r[k], b[i][k], `${label}[${i}].${k}`)))
}

async function assertFocusParity(props, label) {
  const p = { theme: undefined, format: { width: W, height: H, fps: FPS }, video: 'v.mp4', fit: { x: 0, y: 0, w: W, h: H }, ...props }
  const frames = await remotionFrames('Focus', p, { fps: FPS, seconds: p.seconds })
  frames.forEach((html, f) => {
    const t = f / FPS
    const want = remotionDraw(html)
    const got = focusDraw(p, t, { width: W, height: H })
    const at = `${label}, frame ${f}`
    close(got.dz, want.dz, `${at} dz`)
    for (const k of ['s', 'tx', 'ty']) close(got.cam[k], want.cam[k], `${at} cam.${k}`)
    sameBoxes(got.blur, want.blur, `${at} blur`)
    sameBoxes(got.hide, want.hide, `${at} hide`)
    got.hide.forEach((r, i) => { if (r.color) assert.equal(r.color, want.hide[i].color, `${at} hide colour`) })
    assert.equal(!!got.pane, !!want.pane, `${at} pane shown`)
    if (got.pane) {
      close(got.pane.opacity, want.pane.opacity, `${at} pane opacity`)
      const d = numsOf(got.pane.d)
      assert.equal(d.length, want.pane.d.length, `${at} pane path`)
      d.forEach((v, i) => close(v, want.pane.d[i], `${at} pane path ${i}`))
    }
    sameBoxes(got.lines, want.lines, `${at} underline`)
    got.lines.forEach((r, i) => { close(r.scaleX, want.lines[i].scaleX, `${at} underline draw`); close(r.radius, want.lines[i].radius, `${at} underline radius`) })
    sameBoxes(got.rings, want.rings, `${at} ring`)
    got.rings.forEach((r, i) => { close(r.opacity, want.rings[i].opacity, `${at} ring opacity`); close(r.border, want.rings[i].border, `${at} ring border`); close(r.radius, want.rings[i].radius, `${at} ring radius`) })
    const pop = p.pop ? popAt(p.pop, t, { width: W, height: H, fps: FPS }) : null
    assert.equal(!!pop, !!want.pop, `${at} pop shown`)
    if (pop) {
      close(pop.opacity, want.pop.opacity, `${at} pop opacity`)
      close(pop.left, want.pop.left, `${at} pop left`)
      close(pop.top, want.pop.top, `${at} pop top`)
      close(pop.height, want.pop.height, `${at} pop height`)
      // translate(-50%, -50%) translateY(dy) translateX(dx) rotate(rot) scale(scale)
      const [, , dy, dx, rot, scale] = want.pop.nums
      close(pop.dy, dy, `${at} pop dy`)
      close(pop.dx, dx, `${at} pop dx`)
      close(pop.rot, rot, `${at} pop rot`)
      close(pop.scale, scale, `${at} pop scale`)
    }
  })
}

const target = (x, y, w = 400, h = 40) => ({ x, y, w, h })
const cam = (s, tx, ty) => ({ s, tx, ty })
const sample = (t, o = {}) => ({ t, target: target(700, 500), seen: true, cam: cam(1.6, -500, -400), blur: [], hide: [], ...o })

test('a camera glide from the shot before, an underline drawn from kindAt, a cover and a blur', slow, async () => {
  await assertFocusParity({
    seconds: 3, camFrom: cam(1.2, -100, -80), camAt: 0.2, camDur: 0.7, spot: 'match', kind: 'pass', kindAt: 1.1,
    samples: [sample(0, { blur: [target(10, 10, 300, 30)], hide: [{ ...target(10, 60, 300, 30), color: '#223344' }] }), sample(1.5, { blur: [target(10, 10, 300, 30)], hide: [target(10, 100, 300, 30)] })],
  }, 'glide')
})

test('a scroll that switches on a frame, a sample change with a different spot count, and a ring with no kind', slow, async () => {
  await assertFocusParity({
    seconds: 3, spot: 'fail',
    samples: [sample(0, { spots: [target(700, 500), target(700, 560)] }), sample(1, { target: target(700, 420), switchAt: 0.83, spots: [target(700, 420)] }), sample(2, { target: target(700, 380), seen: false })],
  }, 'scroll')
})

test('a pane dim with no camera, a lit start, a spot that starts before the shot and a drift', slow, async () => {
  await assertFocusParity({ seconds: 2, drift: 0.05, samples: [sample(0, { cam: null, frame: target(100, 100, 900, 700), frameDim: 0.9 })] }, 'pane')
  await assertFocusParity({ seconds: 2, camFrom: cam(1.6, -500, -400), spot: 'ink', kind: 'fail', spotAt: -0.4, samples: [sample(0, { frame: target(100, 100, 900, 700) }), sample(1.2, { seen: false, frame: target(100, 120, 900, 700) })] }, 'lit start')
})

test('the pop card: the default spring pop, a rise, a fade and a slide to the right', slow, async () => {
  const base = { image: 'p.png', at: 0.3, hold: 1, x: 0.7, y: 0.4, h: 0.4, tilt: -4 }
  for (const pop of [base, { ...base, x: 0.3 }, { ...base, enter: 'rise', exit: 'fade' }, { ...base, exit: 'slide-right' }]) {
    await assertFocusParity({ seconds: 2.5, pop, samples: [sample(0, { cam: null, target: null, seen: false })] }, `pop ${JSON.stringify(pop)}`)
  }
})
