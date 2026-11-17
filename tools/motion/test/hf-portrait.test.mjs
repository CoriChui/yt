// The portrait design box and the portrait Card and Lines: everything inside the phone safe box, every number from config
// shorts, and a landscape page exactly as before.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { build as buildCard, cardLayout } from '../hf/Card/scene.mjs'
import { build as buildLines, portraitLinesLayout } from '../hf/Lines/scene.mjs'
import { kitPage } from '../hf/_shared/kit.mjs'
import { ratioOf } from '../hf/_shared/look.mjs'
import { portraitOf } from '../lib/portrait.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { shotProps } from '../lib/shots.mjs'
import { ctxOf, full } from './helpers/stage3.mjs'

const cfg = loadConfig(null).config
const base = full({}, { fps: 30, seconds: 2 })
const ratio = ratioOf(base.theme, 'font')
const portraitProps = (o) => ({ ...full(o, { fps: 30, seconds: 2 }), format: { width: 1080, height: 1920, fps: 30 }, portrait: portraitOf(cfg) })

test('a portrait frame gets the 1080x1920 design box at scale 1, a draft at 0.5; a landscape page is unchanged', () => {
  assert.match(kitPage(ctxOf(base, { width: 1080, height: 1920 }), { tokens: base.tokens }), /#design\{position:absolute;left:0px;top:0px;width:1080px;height:1920px;transform:scale\(1\)/)
  assert.match(kitPage(ctxOf(base, { width: 540, height: 960 }), { tokens: base.tokens }), /#design\{[^}]*transform:scale\(0\.5\)/)
  assert.match(kitPage(ctxOf(base, { width: 1920, height: 1080 }), { tokens: base.tokens }), /#design\{position:absolute;left:0px;top:0px;width:1920px;height:1080px;transform:scale\(1\);transform-origin:50% 50%\}/)
  assert.match(kitPage(ctxOf(base, { width: 640, height: 360 }), { tokens: base.tokens }), /#design\{position:absolute;left:-640px;top:-360px;width:1920px;height:1080px;transform:scale\(0\.3333333333333333\)/)
})

test('shotProps adds portrait only on a portrait frame and never section rules there', () => {
  const list = { shots: [{ name: 'a', composition: 'Card', beat: 1, props: { lines: [{ text: 'It boots' }] } }] }
  const beats = [{ label: 'One', placeholder: 2, section: 'Start' }]
  const tall = shotProps(list, list.shots[0], { config: cfg, cut: { width: 1080, height: 1920, fps: 30, beats } })
  assert.deepEqual(tall.portrait, portraitOf(cfg))
  assert.equal(tall.rules, undefined)
  const wide = shotProps(list, list.shots[0], { config: cfg, cut: { width: 3840, height: 2160, fps: 60, beats } })
  assert.equal(wide.portrait, undefined)
})

test('a portrait Card sits in the safe box with every line inside it', () => {
  const p = portraitOf(cfg)
  const l = cardLayout({ lines: [{ text: 'It boots' }] }, p, ratio)
  assert.deepEqual([l.card.x, l.card.y, l.card.x + l.card.w, l.card.y + l.card.h], [65, 290, 888, 1250])
  for (const x of l.lines) assert.ok(x.x >= 65 && x.x + x.w <= 888 && x.size <= 132 && x.y >= 290 && x.y + x.size * 1.25 <= 1250, JSON.stringify(x))
  const two = cardLayout({ lines: [{ text: 'nine' }, { text: 'seconds flat' }] }, p, ratio)
  assert.equal(new Set(two.lines.map(x => x.size)).size, 1, 'one size for the whole card')
  assert.ok(two.lines[0].y < two.lines[1].y)
})

test('portrait Lines: left aligned in the safe box, one size, capped', () => {
  const p = portraitOf(cfg)
  const l = portraitLinesLayout({ lines: [{ text: 'build' }, { text: 'test' }, { text: 'ship' }] }, p, ratio)
  assert.deepEqual(l.lines.map(x => [x.x, x.w]), Array(3).fill([65 + 56, 888 - 56 - (65 + 56)]))
  assert.equal(new Set(l.lines.map(x => x.size)).size, 1)
  assert.ok(l.lines[0].size <= 112)
  const top = l.lines[0].y
  const bottom = l.lines[2].y + l.lines[2].size * 1.25
  assert.ok(Math.abs((top - 290) - (1250 - bottom)) <= 2, 'vertically centred in the safe box')
})

test('the portrait pages draw the card at the safe box and the words in it', async () => {
  const card = (await buildCard(portraitProps({ lines: [{ text: 'It boots' }] }), ctxOf(portraitProps({}), { width: 1080, height: 1920 }))).files['index.html']
  assert.match(card, /left:65px;top:290px;width:823px;height:960px/)
  assert.match(card, /<span class="w"[^>]*>It<\/span>/)
  assert.doesNotMatch(card, /class="heading/)
  const lines = (await buildLines(portraitProps({ lines: [{ text: 'build' }, { text: 'ship' }] }), ctxOf(portraitProps({}), { width: 1080, height: 1920 }))).files['index.html']
  assert.match(lines, /left:121px;width:711px;top:\d+(\.\d+)?px/)
})

test('portrait Card and Lines refuse a heading, a fourth word and the 06 devices', () => {
  const tall = (o) => ({ ...o, format: { width: 1080, height: 1920, fps: 30 } })
  assert.match(sceneProblems('Card', tall({ heading: 'x', lines: [{ text: 'one two three four' }] }), { engine: 'hyperframes' }).join('\n'), /a portrait Card holds 0 to 3 words and no heading \(this one has 4 words\)/)
  assert.match(sceneProblems('Lines', tall({ lines: [{ text: 'ok', value: '3' }] }), { engine: 'hyperframes' }).join('\n'), /the 06 devices are not drawn in a portrait cut yet/)
  assert.doesNotMatch(sceneProblems('Card', { lines: [{ text: 'one two three four' }], format: { width: 1920, height: 1080, fps: 30 } }, { engine: 'hyperframes' }).join('\n'), /portrait/)
})

test('a changed config look moves the card: the layout reads config, not literals', () => {
  const p = portraitOf({ shorts: { ...cfg.shorts, safeBox: { x0: 100, x1: 900, y0: 300, y1: 1200 } } })
  assert.equal(cardLayout({ lines: [{ text: 'x' }] }, p, ratio).card.x, 100)
  const small = portraitOf({ shorts: { ...cfg.shorts, look: { ...cfg.shorts.look, card: { ...cfg.shorts.look.card, maxFontPx: 60 } } } })
  assert.equal(cardLayout({ lines: [{ text: 'x' }] }, small, ratio).lines[0].size, 60)
})
