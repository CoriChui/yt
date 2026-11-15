// The Focus move (lib/focus-move.mjs) gives, on every frame, what the old Focus scene drew: the camera, the push-in, the
// covers and blurs, the pane dim, the spot boxes and the underline, and the pop card. The expected side is that scene's
// markup frame by frame, pinned from the last run before it was removed (test/helpers/reveal-parity.mjs, fixtures/parity).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { focusDraw, popAt } from '../lib/focus-move.mjs'
import { spring } from '../lib/kit/spring.mjs'
import { pinnedFrames } from './helpers/reveal-parity.mjs'
import { parseDom } from './helpers/hf-frames.mjs'
import { FOCUS_CASES } from './helpers/focus-cases.mjs'

const slow = { timeout: 240000 }
const FPS = 30
const W = 1920
const H = 1080

test('spring matches the pinned values of the old spring on whole and part frames, for the pop and the default configs', () => {
  const pins = JSON.parse(fs.readFileSync(new URL('./fixtures/spring-pins.json', import.meta.url), 'utf8'))
  assert.equal(pins.length, 6)
  for (const { config, fps, pts } of pins) {
    for (const [f, want] of pts) assert.ok(Math.abs(spring(f, fps, config) - want) < 1e-9, `frame ${f} at ${fps} fps, ${JSON.stringify(config)}: ${spring(f, fps, config)} vs ${want}`)
  }
})

const num = v => Number.parseFloat(v)
const close = (a, b, label, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`)
const box = st => ({ x: num(st.left), y: num(st.top), w: num(st.width), h: num(st.height) })
const numsOf = s => (String(s).match(/-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []).map(Number)

/** What one pinned frame of the old Focus markup draws, read from its tags. */
function pinnedDraw(html) {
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
  const frames = await pinnedFrames('Focus', p, { fps: FPS, seconds: p.seconds })
  frames.forEach((html, f) => {
    const t = f / FPS
    const want = pinnedDraw(html)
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

test('every Focus case draws the pinned Focus frame on every frame', slow, async () => {
  for (const [label, props] of FOCUS_CASES) await assertFocusParity(props, label)
})
