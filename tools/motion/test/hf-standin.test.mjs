// The StandIn shot on HyperFrames: its prop checks (the Remotion StandIn checks plus the heading, glyph and text-fit rules), every
// word on the Remotion frame, and the panes' entrance, bars and light sweep frame by frame against the Remotion StandIn.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build, revealPlan, standInFitProblems } from '../hf/StandIn/scene.mjs'
import { assertParity, hfReveals, remotionFrames, remotionReveals } from './helpers/reveal-parity.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full, px } from './helpers/stage3.mjs'
import { sceneProblems } from '../lib/props.mjs'

const slow = { timeout: 240000 }
const hf = props => sceneProblems('StandIn', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('StandIn', props)
const mono = { ...full({}).theme, font: "'Martian Mono', Menlo, monospace", mono: "'Martian Mono', Menlo, monospace" }
const TWO = { panes: 2, captions: ['one two', 'three'], forWhat: 'the demo', line: 'a line' }

test('HF_CHECKS.StandIn gives the same problems as CHECKS.StandIn, plus the heading, glyph and text-fit rules', () => {
  const shapes = [TWO, {}, { ...TWO, panes: 0 }, { ...TWO, panes: 7 }, { ...TWO, panes: 1.5 }, { ...TWO, captions: ['a'] }, { ...TWO, captions: 'x' }, { ...TWO, forWhat: '' }, { ...TWO, line: 4 },
    { ...TWO, captions: [{ a: 1 }, 'b'] }, { ...TWO, image: 'file:~/x.png' }, { ...TWO, line: undefined }]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  assert.deepEqual(hf(full({ ...TWO, captions: ['go 🚀', 'ok'], line: 'fine ✨' })), [
    'StandIn: captions[0] has "🚀", which Inter does not draw: use another character',
    'StandIn: line has "✨", which Inter does not draw: use another character',
  ])
  assert.deepEqual(hf(full({ ...TWO, forWhat: 'the demo 🎮' })), ['StandIn: forWhat has "🎮", which Inter does not draw: use another character'])
  assert.deepEqual(remotion(full({ ...TWO, captions: ['go 🚀', 'ok'] })), [])
})

test('StandIn refuses a heading, caption or line that cannot fit at the look face, naming the path', () => {
  const longWhat = 'what '.repeat(20).trim()
  assert.match(standInFitProblems({ ...TWO, forWhat: longWhat }, mono)[0], /^heading is \d+ characters and a heading fits one row at \d+ at most .*shorten it \(the heading is "STAND-IN, illustration: <forWhat>"\)$/)
  const six = { panes: 6, captions: Array(6).fill('a caption that is long enough to take many rows in a small pane indeed yes'), forWhat: 'x' }
  const bad = standInFitProblems(six, mono)
  assert.equal(bad.length, 6)
  assert.match(bad[0], /^captions\[0\] is too long for its pane: it takes \d+ rows \(\d+ px\) and the pane has room for \d+ px; shorten it$/)
  assert.deepEqual(standInFitProblems({ panes: 3, captions: ['one', 'two', 'three'], forWhat: 'a layout' }, mono), [])
  const line = standInFitProblems({ ...TWO, line: 'line '.repeat(60).trim() }, mono)
  assert.match(line[0], /^line is too long: it takes \d+ rows at 40 px and 2 fit; shorten it$/)
  assert.match(hf({ ...full({ ...TWO, captions: six.captions.slice(0, 2) }), theme: mono })[0] ?? 'none', /^StandIn: captions\[0\] is too long|none/)
})

const panesOf = html => {
  const els = domOf(html)
  const wraps = els.filter(e => e.style.transform?.startsWith('translate(') && e.style.opacity !== undefined && e.style.width === '1920px' && e.style['pointer-events'] === undefined)
  return wraps.map(w => {
    const kids = els.filter(e => e.style['transform-origin'] === 'left center' && e.parent === els.find(x => x.parent === w && x.style['border-radius'] === '24px'))
    const [, y, s] = w.style.transform.match(/translate\([-\d.e]+px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/).map(Number)
    return { opacity: px(w.style.opacity), y, scale: s, bar1: Number(kids[0].style.transform.match(/scaleX\(([\d.e-]+)\)/)[1]), bar2: Number(kids[1].style.transform.match(/scaleX\(([\d.e-]+)\)/)[1]), w: px(els.find(x => x.parent === w && x.style['border-radius'] === '24px').style.width) }
  })
}

async function frames(props, label, seconds = 6) {
  const p = full(props, { seconds })
  const page = (await build(p, ctxOf(p))).files['index.html']
  const want = (await remotionFrames('StandIn', p, { fps: 30, seconds })).map(panesOf)
  const op = e => e.opacity ?? Number(e.style.opacity ?? 1)
  const got = await hfFrames(page, { tokens: p.tokens, fps: 30, seconds }, els => p.panes ? Array.from({ length: p.panes }, (_, i) => {
    const pane = els.find(e => e.id === `pane${i}`)
    return { opacity: op(pane), y: pane.y ?? 0, scale: pane.scale ?? 1, bar1: els.find(e => e.id === `bar${i}a`).scaleX ?? 0.35, bar2: els.find(e => e.id === `bar${i}b`).scaleX ?? 0.2 }
  }) : [])
  let seen = 0
  want.forEach((panes, f) => panes.forEach((w, i) => {
    const g = got[f][i]
    seen++
    for (const k of ['opacity', 'scale', 'bar1', 'bar2']) assert.ok(Math.abs(w[k] - g[k]) < 1e-5, `${label} frame ${f} pane ${i}: ${k} ${w[k]} vs ${g[k]}`)
    assert.ok(Math.abs(w.y - g.y) < 1e-2, `${label} frame ${f} pane ${i}: y ${w.y} vs ${g.y}`)
  }))
  assert.ok(seen > 100, `${label}: compared ${seen} pane frames`)
}

test('StandIn: panes and bars match the Remotion StandIn on every frame (the light sweep is off on HyperFrames)', slow, async () => {
  await frames(TWO, 'two panes')
  await frames({ panes: 5, captions: ['a', 'b', 'c', 'd', 'e'], forWhat: 'a layout' }, 'five panes, no line')
})

test('StandIn words reveal on the Remotion frames for 1 to 6 panes, with and without a line', slow, async () => {
  for (const n of [1, 3, 4, 6]) {
    for (const line of [undefined, 'and a closing line']) {
      const props = { panes: n, captions: Array.from({ length: n }, (_, i) => `pane ${i + 1} here`), forWhat: 'the build', ...(line ? { line } : {}) }
      const p = full(props, { seconds: 5 })
      const page = (await build(p, ctxOf(p))).files['index.html']
      assertParity(await remotionReveals('StandIn', p, { fps: 30, seconds: 5, blocks: true }), hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 5 }), `${n} panes${line ? ' and a line' : ''}`)
      const plan = revealPlan(p, p.tokens).words
      assert.deepEqual(hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 5 }).words.map(w => w.text), plan.map(w => w.text))
    }
  }
})

test('StandIn heading always starts with STAND-IN, illustration, and the picture is drawn from the kit only', async () => {
  const p = full(TWO)
  const html = (await build(p, ctxOf(p))).files['index.html']
  assert.deepEqual(domOf(html).filter(e => e.cls.includes('w')).slice(0, 2).map(e => e.text), ['STAND-IN,', 'illustration:'])
  assert.ok(!/file:|dir:|frame:|<img|<video/.test(html))
})

test('StandIn panes hold still on HyperFrames: no light sweep, no looping tween (owner call 2026-11-15)', async () => {
  const p = full({ ...TWO, panes: 3, captions: ['a', 'b', 'c'] }, { seconds: 8 })
  const html = (await build(p, ctxOf(p))).files['index.html']
  assert.ok(!/sweep/.test(html), 'no sweep element')
  const els = domOf(html)
  assert.ok(!els.some(e => e.style.background?.includes('linear-gradient(90deg')), 'no moving light')
  // after the last reveal nothing is scheduled: every tween on the page starts before 3 s
  const { schedule } = await import('../hf/_shared/kit-browser.mjs')
  const { fakeRoot } = await import('./helpers/hf-frames.mjs')
  const calls = []
  schedule({ fromTo: (t, f, to, at) => t.id !== 'grain' && calls.push(at + (to.duration ?? 0)), set: (t, to, at) => t.id !== 'grain' && calls.push(at) }, fakeRoot(els), p.tokens, { fps: 30, seconds: 8 })
  assert.ok(Math.max(...calls) < 3, `last tween ends at ${Math.max(...calls)}`)
})
