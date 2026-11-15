// The Deck shot on HyperFrames: its prop checks (the Remotion Deck checks plus the heading, glyph and text-fit rules), the
// card poses, shade and arrival pulse frame by frame against the Remotion Deck, the heading words, and the video card's start.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { build, deckFitProblems, revealPlan } from '../hf/Deck/scene.mjs'
import { assertParity, hfReveals, remotionFrames, remotionReveals } from './helpers/reveal-parity.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full, mediaFolder, px } from './helpers/stage3.mjs'
import { sceneProblems } from '../lib/props.mjs'

const slow = { timeout: 240000 }
const hf = props => sceneProblems('Deck', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Deck', props)
const IMG = '_assets/a.png'
const card = (title, o = {}) => ({ title, image: IMG, ...o })
const THREE = [card('One', { line: 'the first' }), card('Two', { at: 1.5 }), card('Three', { at: 3 })]

test('HF_CHECKS.Deck gives the same problems as CHECKS.Deck, plus the heading rules, missing glyphs and text that cannot fit', () => {
  const shapes = [{ cards: THREE }, {}, { cards: [card('a')] }, { cards: Array.from({ length: 9 }, (_, i) => card(`c${i}`)) }, { cards: [card('a'), { title: 'b' }] }, { cards: [card('a'), { image: IMG }] },
    { cards: [card('a'), card('b', { at: 'x' })] }, { cards: [card('a'), card('b', { at: 2 }), card('c', { at: 1 })] }, { cards: [card('a'), { title: 'b', video: '_assets/c.mp4' }] }]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  for (const ok of [{ heading: '' }, { heading: null }, { heading: '  ' }, { heading: 'Illustration: cards' }]) assert.deepEqual(hf(full({ cards: THREE, ...ok })), [], JSON.stringify(ok))
  assert.deepEqual(hf(full({ cards: THREE, heading: 7 })), ['Deck: heading is text (leave it out, or write "", for no heading)'])
  assert.deepEqual(hf(full({ cards: [card('Go 🚀'), card('b', { line: 'ok ✨' })] })), [
    'Deck: cards[0].title has "🚀", which Inter does not draw: use another character',
    'Deck: cards[1].line has "✨", which Inter does not draw: use another character',
  ])
  assert.deepEqual(remotion(full({ cards: [card('Go 🚀'), card('b')] })), [])
})

test('Deck refuses a title or line that cannot fit its card at the smallest size, naming the path', () => {
  const mono = { ...full({}).theme, font: "'Martian Mono', Menlo, monospace", mono: "'Martian Mono', Menlo, monospace" }
  const long = 'word '.repeat(40).trim()
  const bad = deckFitProblems({ cards: [card('ok'), card(long, { line: long })] }, mono)
  assert.equal(bad.length, 2)
  assert.match(bad[0], /^cards\[1\]\.title is too long for its card: at the smallest size \(40 px\) it takes \d+ rows and 2 fit; shorten it$/)
  assert.match(bad[1], /^cards\[1\]\.line is too long for its card: at the smallest size \(28 px\) it takes \d+ rows and 2 fit; shorten it$/)
  assert.deepEqual(deckFitProblems({ cards: [card('A short title', { line: 'and a line' })] }, mono), [])
  assert.match(hf({ ...full({ cards: [card('ok'), card(long)] }), theme: mono })[0], /^Deck: cards\[1\]\.title is too long/)
})

const titleCard = els => {
  const out = new Map()
  for (const t of els) {
    if (t.style['font-weight'] !== '800') continue
    for (let p = t.parent; p; p = p.parent) if (p.style.rotate !== undefined) { out.set(t.text, p); break }
  }
  return out
}
const remotionState = html => {
  const els = domOf(html)
  const cards = titleCard(els)
  const enter = els.find(e => e.style.transform?.startsWith('translate(') && e.style.opacity !== undefined && e.style.width === '1920px' && e.style['pointer-events'] === undefined)
  const o = Object.fromEntries([...cards].map(([title, s]) => {
    const shade = els.find(e => e.parent === s && e.style.background === 'rgb(0, 0, 0)')
    const ring = s.style['box-shadow'].match(/0 0 0 ([\d.]+)px rgba\(/)
    return [title, { x: px(s.style.translate.split(' ')[0]), y: px(s.style.translate.split(' ')[1]), rot: px(s.style.rotate), opacity: px(s.style.opacity), shade: px(shade.style.opacity), ring: ring ? Number(ring[1]) : 0 }]
  }))
  return { enter: enter ? { opacity: px(enter.style.opacity), y: Number(enter.style.transform.match(/translate\([-\d.e]+px, ([-\d.e]+)px\)/)[1]) } : null, cards: o }
}

async function frames(props, label, { seconds = 5, media = mediaFolder().media } = {}) {
  const p = full(props, { seconds })
  const page = (await build(p, ctxOf(p, { media }))).files['index.html']
  const want = (await remotionFrames('Deck', p, { fps: 30, seconds })).map(remotionState)
  const op = e => e.opacity ?? Number(e.style.opacity ?? 1)
  const got = await hfFrames(page, { tokens: p.tokens, fps: 30, seconds }, els => {
    const enter = els.find(e => e.id === 'enter')
    const cards = {}
    p.cards.forEach((c, i) => {
      const s = els.find(e => e.id === `card${i}`)
      const sh = els.find(e => e.id === `shade${i}`)
      const ring = String(s.boxShadow ?? '').match(/, 0 0 0 ([\d.]+)px rgb\(from/)
      cards[c.title] = { x: s.x ?? 0, y: s.y ?? 0, rot: s.rotation ?? 0, opacity: op(s), shade: op(sh), ring: ring ? Number(ring[1]) : 0 }
    })
    return { enter: { opacity: op(enter), y: enter.y ?? 0 }, cards }
  })
  let seen = 0
  want.forEach((w, f) => {
    const g = got[f]
    if (w.enter) {
      assert.ok(Math.abs(w.enter.opacity - g.enter.opacity) < 1e-5 && Math.abs(w.enter.y - g.enter.y) < 1e-2, `${label} frame ${f}: the deck's entrance ${JSON.stringify(w.enter)} vs ${JSON.stringify(g.enter)}`)
    }
    for (const c of p.cards) {
      const a = w.cards[c.title]
      const b = g.cards[c.title]
      if (!w.enter) continue
      if (!a) { assert.equal(b.opacity, 0, `${label} frame ${f}: ${c.title} slid away on Remotion, so it is not drawn here`); continue }
      seen++
      for (const k of ['x', 'y', 'rot']) assert.ok(Math.abs(a[k] - b[k]) < 1e-3, `${label} frame ${f} ${c.title}: ${k} ${a[k]} vs ${b[k]}`)
      assert.ok(Math.abs(a.shade - b.shade) < 1e-4, `${label} frame ${f} ${c.title}: shade ${a.shade} vs ${b.shade}`)
      assert.ok(Math.abs(a.ring - b.ring) < 1e-3, `${label} frame ${f} ${c.title}: pulse ring ${a.ring} vs ${b.ring}`)
      assert.equal(b.opacity, 1, `${label} frame ${f} ${c.title}: opacity`)
    }
  })
  assert.ok(seen > 100, `${label}: compared ${seen} card frames`)
  return want
}

test('Deck: every card pose, shade and pulse matches the Remotion Deck on every frame (explicit times)', slow, async () => {
  const w = await frames({ cards: THREE, heading: 'A deck of three' }, 'explicit at')
  assert.ok(w.some(s => s.cards.Two?.ring > 1), 'a card pulses on arrival')
  assert.ok(w.some(s => s.cards.One === undefined && s.enter), 'a card slides away')
})
test('Deck: voice times, the default step, and an at that is not later than the card before', slow, async () => {
  const names = [card('Alpha'), card('Bravo'), card('Charlie'), card('Delta')]
  await frames({ cards: names, times: [{ word: 'alpha', at: 0.1 }, { word: 'bravo', at: 1.2 }, { word: 'charlie', at: 2.6 }, { word: 'delta', at: 3.4 }] }, 'voice', { seconds: 6 })
  await frames({ cards: names, step: 1.1 }, 'default step', { seconds: 6 })
  await frames({ cards: [card('One'), card('Two', { at: 1 }), card('Three', { at: 1 }), card('Four', { at: 1.1 })] }, 'close at', { seconds: 4 })
})

test('Deck reveal plan: heading words, and the time each card comes forward', () => {
  const p = full({ cards: [card('One'), card('Two', { at: 1.5 }), card('Three')], heading: 'Three cards', times: [{ word: 'three', at: 3 }] })
  const plan = revealPlan(p, p.tokens)
  assert.deepEqual(plan.words.map(w => w.text), ['Three', 'cards'])
  assert.deepEqual(plan.marks.map(m => m.what), ['card', 'card', 'card'])
  assert.deepEqual(plan.marks.map(m => m.at), [0, 1.5, 3 - p.tokens.stagger.voiceLead + 0.4])
})

test('Deck heading words reveal on the Remotion frames, and a heading fits the deck under it', slow, async () => {
  const { media } = mediaFolder()
  const p = full({ cards: THREE, heading: 'A deck of three cards' }, { seconds: 5 })
  const page = (await build(p, ctxOf(p, { media }))).files['index.html']
  assertParity(await remotionReveals('Deck', p, { fps: 30, seconds: 5 }), hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 5 }), 'deck heading')
  const fit = domOf((await remotionFrames('Deck', p, { fps: 30, seconds: 5 }))[100]).find(e => e.style['transform-origin'] === '960px 0px')
  assert.equal(domOf(page).find(e => e.style['transform-origin'] === '960px 0px')?.style.transform, fit?.style.transform)
})

test('Deck text sits like the Remotion Deck: media box, title and line, in the look face', async () => {
  const { media } = mediaFolder()
  const p = full({ cards: [card('A title', { line: 'a line under it' }), card('Two', { at: 2 })] }, { seconds: 3 })
  const els = domOf((await build(p, ctxOf(p, { media }))).files['index.html'])
  const box = els.find(e => e.style['border-radius'] === '12px')
  assert.deepEqual([box.style.width, box.style.height, box.style.overflow], ['1400px', '540px', 'hidden'])
  const title = els.find(e => e.text === 'A title')
  assert.equal(title.style['font-weight'], '700')
  assert.equal(title.style['margin-top'], '28px')
  assert.ok(px(title.style['font-size']) <= 84 && px(title.style['font-size']) >= 40)
  assert.equal(els.find(e => e.text === 'a line under it').style.color, 'var(--c-muted)')
  assert.ok(els.filter(e => /^card\d$/.test(e.id)).map(e => e.id).join() === 'card1,card0', 'the front card is last, so it draws on top')
})

test('Deck: a video card starts on the Remotion Sequence frame and its frames are made from the clip', slow, async () => {
  const { media } = mediaFolder({ clip: { seconds: 3, size: '320x180' } })
  const props = { cards: [card('One'), { title: 'Two', video: '_assets/c.mp4', at: 1 }] }
  const p = full(props, { seconds: 2 })
  const out = await build(p, ctxOf(p, { media }))
  const canvas = domOf(out.files['index.html']).find(e => e.tag === 'canvas')
  const seq = domOf((await remotionFrames('Deck', p, { fps: 30, seconds: 2 }))[40]).find(e => e.attrs['data-seq-from'] !== undefined)
  assert.equal(Number(canvas.dataset.start) * 30, Number(seq.attrs['data-seq-from']))
  assert.equal(canvas.dataset.fps, '30')
  const names = Object.keys(out.files).filter(f => f.startsWith(`${canvas.dataset.dir}/`))
  assert.equal(names.length, Number(canvas.dataset.count))
  assert.equal(names.length, 60 - Number(seq.attrs['data-seq-from']))
  assert.ok(fs.existsSync(out.files[names[0]].file))
})
