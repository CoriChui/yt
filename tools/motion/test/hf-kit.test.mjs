// The shared stage kit on HyperFrames: the page around a scene (fonts, look, backdrop, design box, grain), the words,
// heading, surface and entrance HTML, and the one browser script that turns their data-* attributes into tweens.
// schedule() runs here in node against a fake timeline that records its calls and a fake root read from the real HTML.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

import { DESIGN, enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml, wordsHtml } from '../hf/_shared/kit.mjs'
import { schedule } from '../hf/_shared/kit-browser.mjs'
import { FACES } from '../hf/_shared/fonts.mjs'
import { HEADING } from '../lib/heading.mjs'
import { EASE } from '../lib/kit/ease.mjs'
import { TOKENS, mergeTokens } from '../lib/kit/tokens.mjs'
import { grainStep } from '../lib/kit/timing.mjs'
import { hfSceneFiles, hfSceneHash } from '../lib/cache.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(here, '..')
const { config } = loadConfig(null)
const look = config.look.motion
const ctx = (o = {}) => ({ width: 1920, height: 1080, fps: 30, seconds: 3, look, ...o })

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

// ---------- a fake DOM read from the kit's own HTML, and a timeline that records ----------

const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

/** Every div and span in `html` as { id, cls, dataset, style, textContent }; a leaf span keeps its text. */
function elements(html) {
  const out = []
  for (const m of html.matchAll(/<(div|span)\b([^>]*)>([^<]*)/g)) {
    const attrs = Object.fromEntries([...m[2].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], unescape(a[2])]))
    const dataset = {}
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) dataset[camel(k.slice(5))] = v
    out.push({ tag: m[1], id: attrs.id ?? '', cls: (attrs.class ?? '').split(/\s+/).filter(Boolean), dataset, style: attrs.style ?? '', textContent: unescape(m[3]) })
  }
  return out
}

/** A root whose querySelectorAll knows `#id`, `.class`, `[data-x]` and their joins. */
function fakeRoot(html) {
  const els = elements(html)
  const matches = (el, sel) => {
    const m = sel.match(/^(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[data-([\w-]+)\])?$/)
    if (!m) throw new Error(`the fake root does not know the selector ${sel}`)
    const [, id, cls, data] = m
    return (!id || el.id === id) && (!cls || el.cls.includes(cls)) && (!data || camel(data) in el.dataset)
  }
  return { els, querySelectorAll: sel => els.filter(el => sel.split(',').some(s => matches(el, s.trim()))) }
}

function fakeTl() {
  const calls = []
  return {
    calls,
    fromTo(target, from, to, at) { calls.push({ m: 'fromTo', target, from, to, at }); return this },
    to(target, to, at) { calls.push({ m: 'to', target, to, at }); return this },
    set(target, to, at) { calls.push({ m: 'set', target, to, at }); return this },
  }
}

const end = c => c.at + (c.to.duration ?? 0)
const isGrain = c => c.target.id === 'grain'
const run = (html, tokens = TOKENS, o = { fps: 30, seconds: 3 }) => {
  const tl = fakeTl()
  const root = fakeRoot(html)
  schedule(tl, root, tokens, o)
  return { calls: tl.calls, root }
}
const on = (calls, el) => calls.filter(c => c.target === el)
const tween = (calls, el, prop) => on(calls, el).find(c => prop in c.to)

// ---------- the page ----------

test('kitPage writes the frame size, fps and length, and scales the design box to fit', () => {
  for (const [w, h, s] of [[1280, 720, '0.6666666666666666'], [1920, 1080, '1'], [3840, 2160, '2']]) {
    const html = kitPage(ctx({ width: w, height: h }), { body: '<p>x</p>' })
    assert.ok(html.includes(`data-width="${w}" data-height="${h}"`), `${w}x${h}`)
    assert.ok(html.includes('data-fps="30"') && html.includes('data-duration="3"'))
    assert.ok(html.includes(`#design{position:absolute;left:${(w - 1920) / 2}px;top:${(h - 1080) / 2}px;width:1920px;height:1080px;transform:scale(${s});transform-origin:50% 50%}`), `${w}x${h} scale ${s}`)
    assert.ok(html.includes('<div id="design"'))
  }
  // the same design-box HTML at every size: only the scale differs
  // the design box cut out by position: from the end of its open tag to the grain layer that follows it
  const inner = html => {
    const open = html.indexOf('<div id="design"')
    const from = html.indexOf('>', open) + 1
    const to = html.indexOf('</div><div id="grain"></div>', from)
    assert.ok(open > 0 && to > from, 'the design box is followed by the grain layer')
    return html.slice(from, to)
  }
  const body = surfaceHtml({ x: 160, y: 43, w: 1600, h: 994 }) + `<div>${wordsHtml('one two')}</div>`
  const boxes = [[1280, 720], [1920, 1080], [3840, 2160]].map(([width, height]) => inner(kitPage(ctx({ width, height }), { body })))
  assert.equal(boxes[0], body, 'the box holds exactly the body')
  assert.equal(boxes[1], body)
  assert.equal(boxes[2], body)
  assert.equal(DESIGN.w, 1920)
  assert.equal(DESIGN.h, 1080)
})

test('kitPage loads the kit script and schedules from the tokens, then runs the scene script', () => {
  const html = kitPage(ctx(), { tokens: { grain: 0.03 }, script: 'tl.to("#x", { opacity: 1 }, 0);' })
  assert.ok(html.includes('<script src="./vendor/gsap.min.js"></script><script src="./vendor/yt-kit.js"></script>'))
  const k = html.indexOf('YtKit.schedule(tl, document.getElementById(\'root\'), __ytTokens, { fps: 30, seconds: 3 })')
  assert.ok(k > 0)
  assert.ok(html.indexOf('tl.to("#x"') > k, 'the scene script runs after the kit schedules')
  // the kit's own names live in a block, so a scene script may use any name (TOKENS too)
  const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'))
  const kitBlock = script.slice(script.indexOf('\n{\n'), script.indexOf('\n}\n') + 3)
  assert.ok(kitBlock.includes('const __ytTokens = ') && kitBlock.includes('YtKit.schedule('), 'the kit lines are one block')
  assert.ok(script.indexOf('tl.to("#x"') > script.indexOf('\n}\n'), 'the scene script comes after the block')
  assert.doesNotThrow(() => new vm.Script(kitPage(ctx(), { script: 'const TOKENS = 1; const look = 2;' }).match(/<script>\n([\s\S]*?)<\/script>/)[1]), 'a scene script may declare TOKENS')
  const tokens = JSON.parse(html.match(/const __ytTokens = (\{.*\});/)[1])
  assert.deepEqual(tokens, mergeTokens({ grain: 0.03 }), 'the page carries the full token table with the overrides')
  assert.match(html, /window\.__hf\.buildReady\.fonts = /)
  assert.match(html, /document\.fonts\.check/)
  for (const f of FACES) assert.ok(html.includes(`@font-face{font-family:'${f.family}';src:url(./fonts/${f.file})`), f.family)
  assert.ok(html.includes('--c-ink:#ece6da'), 'the look as CSS variables')
})

test('every font-family in the page is an embedded face', () => {
  const html = kitPage(ctx(), { body: headingHtml('A title') + wordsHtml('one') })
  // var(--serif) is the accent face; --serif itself is written only from an embedded face (hf-look.test.mjs)
  const families = [...html.matchAll(/font-family:\s*([^;}]+)/g)].map(m => m[1].trim().replace(/^(['"])(.*)\1$/, '$2')).filter(f => f !== 'var(--serif)')
  assert.ok(families.length >= new Set(FACES.map(f => f.family)).size + 1)
  for (const f of families) assert.ok(FACES.some(x => x.family === f), `font-family ${f} is not embedded`)
  assert.ok(html.includes("#root{font-family:'Inter'}"), 'the root draws with the look face only')
  assert.ok(!/font:\s/.test(html), 'no font shorthand that could name a system face')
})

test('a look drawn in Martian Mono sets the root and .mono at width 112.5%; a look in Inter sets no width', () => {
  const { hf, ...old } = look
  const html = kitPage(ctx({ look: { ...old, ...hf, colors: { ...old.colors, ...hf.colors }, highlight: { ...old.highlight, ...hf.highlight }, backdrop: { ...old.backdrop, ...hf.backdrop } } }))
  assert.ok(html.includes("#root{font-family:'Martian Mono';font-stretch:112.5%}"))
  assert.ok(html.includes(".mono{font-family:'Martian Mono';font-stretch:112.5%}"))
  assert.ok(!kitPage(ctx()).includes('font-stretch:112.5%}'), 'the old look has no width')
  assert.ok(kitPage(ctx()).includes(".mono{font-family:'JetBrains Mono'}"))
})

test('kitPage stops with the look sentence for a system face', () => {
  assert.throws(() => kitPage(ctx({ look: { ...look, font: 'Arial, sans-serif' } })), /look\.motion\.font is "Arial, sans-serif": a HyperFrames shot draws only the embedded faces/)
  assert.throws(() => kitPage(ctx({ look: { ...look, glow: 'red' } })), /look\.motion\.glow "red"/)
})

test('kitPage draws the lib backdrop with its edge colour, the grid when it is on, and grain only above 0', () => {
  const html = kitPage(ctx())
  assert.ok(html.includes('background:radial-gradient(ellipse 46.9% 75% at 50% 45%, rgb(38,39,43) 0%'), 'the Remotion Backdrop gradient')
  assert.ok(html.includes('rgb(21, 22, 24)'), 'with the flat edge colour under it')
  assert.ok(!html.includes('id="grid"'), 'the grid is off by default')
  assert.ok(html.includes('<div id="grain"></div>'))
  assert.match(html, /#grain\{[^}]*opacity:0\.02[^}]*\}/)
  const gridded = kitPage(ctx({ look: { ...look, backdrop: { ...look.backdrop, grid: true } } }))
  assert.ok(gridded.includes('<div id="grid"></div>'))
  assert.ok(gridded.indexOf('id="grid"') < gridded.indexOf('id="design"'), 'the grid sits under the design box')
  const still = kitPage(ctx(), { tokens: { grain: 0 } })
  assert.ok(!still.includes('id="grain"'), 'nothing is drawn at grain 0')
})

test('kitFiles gives GSAP, the fonts and the kit bundle, which defines window.YtKit.schedule', async () => {
  const files = await kitFiles()
  assert.deepEqual(Object.keys(files).sort(), ['fonts/InstrumentSerif-Italic.woff2', 'fonts/InstrumentSerif-Regular.woff2', 'fonts/Inter.woff2', 'fonts/JetBrainsMono.ttf', 'fonts/MartianMono-VF.ttf', 'vendor/gsap.min.js', 'vendor/yt-kit.js'])
  for (const v of Object.values(files)) assert.ok(Buffer.isBuffer(v))
  assert.equal(await kitFiles().then(f => f['vendor/yt-kit.js']), files['vendor/yt-kit.js'], 'one bundle a process')
  const window = {}
  vm.runInNewContext(files['vendor/yt-kit.js'].toString('utf8'), { window })
  assert.equal(typeof window.YtKit.schedule, 'function')
  // the bundled copy schedules the same calls as the module
  const html = wordsHtml('a b') + `<div ${enterAttrs({ at: 0.1 })}></div>`
  const tl = fakeTl()
  window.YtKit.schedule(tl, fakeRoot(html), TOKENS, { fps: 30, seconds: 1 })
  assert.equal(tl.calls.length, run(html, TOKENS, { fps: 30, seconds: 1 }).calls.length)
})

// ---------- words, heading, surface, entrances ----------

test('wordsHtml: one span per word with its start, escaped, stepping where no start is given', () => {
  const html = wordsHtml('a <b> & "c"', { at: 1, step: 0.5 })
  const spans = [...html.matchAll(/<span class="w" data-at="([^"]*)">([^<]*)<\/span>/g)]
  assert.deepEqual(spans.map(m => m[1]), ['1', '1.5', '2', '2.5'])
  assert.deepEqual(spans.map(m => m[2]), ['a', '&lt;b&gt;', '&amp;', '&quot;c&quot;'])
  assert.equal(html, spans.map(m => m[0]).join(' '), 'words are joined by one space, like the Remotion Words')
  // given starts win; a word without one steps from `at` by its own index
  const own = [...wordsHtml("it's done now", { at: 2, starts: [0.4, undefined, 3] }).matchAll(/data-at="([^"]*)">([^<]*)</g)]
  assert.deepEqual(own.map(m => [m[1], m[2]]), [['0.4', 'it&#39;s'], [String(2 + 0.07), 'done'], ['3', 'now']])
  assert.deepEqual([...wordsHtml('x y').matchAll(/data-at="([^"]*)"/g)].map(m => m[1]), ['0', '0.07'])
})

test('headingHtml is empty for no heading or a blank one, and sits at HEADING.top in HEADING.size', () => {
  for (const h of [undefined, null, '', '   ']) assert.equal(headingHtml(h), '')
  const html = headingHtml('What <happened>')
  const [el, ...words] = elements(html)
  assert.ok(el.style.includes(`top:${HEADING.top}px`) && el.style.includes(`font-size:${HEADING.size}px`), el.style)
  assert.ok(el.style.includes('left:160px') && el.style.includes('width:1600px') && el.style.includes('text-align:center'))
  assert.ok(el.style.includes('text-transform:uppercase') && el.style.includes('letter-spacing:0.08em'))
  assert.ok(el.style.includes('color:var(--on-stage)'))
  assert.deepEqual(el.dataset, { enter: 'label', at: '0.1', dx: '0', dy: '10', scale: '1' })
  assert.deepEqual(words.map(w => [w.dataset.at, w.textContent]), [['0.1', 'What'], [String(0.1 + 0.05), '<happened>']])
  assert.equal(elements(headingHtml('A', { at: 0.4 }))[1].dataset.at, '0.4')
})

test('surfaceHtml keeps the box: left, top, width and height are the box, and no transform moves it', () => {
  const box = { x: 160, y: 123, w: 1600, h: 914 }
  for (const html of [surfaceHtml(box), surfaceHtml(box, { level: 3, radius: 28, hero: true, enter: { at: 0.05, dy: 24, scale: 0.97 } })]) {
    const els = elements(html)
    assert.equal(els.length, 1, 'one element')
    const st = els[0].style
    for (const s of ['position:absolute', 'left:160px', 'top:123px', 'width:1600px', 'height:914px', 'box-sizing:border-box']) assert.ok(st.split(';').includes(s), `${s} in ${st}`)
    assert.ok(!/(^|;)\s*(transform|translate|scale|margin|padding)\s*:/.test(st), 'nothing moves or resizes it')
    assert.ok(st.includes('var(--c-panel)') && st.includes('var(--light)') && st.includes('var(--shadow)'), 'shaded from the look')
  }
  // hero adds a glow layer, a plain surface has none
  assert.ok(surfaceHtml(box, { hero: true }).includes('var(--glow)'))
  assert.ok(!surfaceHtml(box).includes('var(--glow)'))
  assert.ok(surfaceHtml(box, { radius: 28 }).includes('border-radius:28px'))
  // enter adds the entrance attributes, scaled about the design-box centre like the Remotion Enter
  const [e] = elements(surfaceHtml(box, { enter: { at: 0.05, dy: 24, scale: 0.97 } }))
  assert.deepEqual(e.dataset, { enter: 'card', at: '0.05', dx: '0', dy: '24', scale: '0.97' })
  assert.ok(e.style.includes(`transform-origin:${960 - 160}px ${540 - 123}px`))
  // a higher level sits higher: its far shadow reaches further
  const reach = html => Math.max(...[...html.matchAll(/(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px rgb\(from var\(--shadow\)/g)].map(m => Number(m[2]) + Number(m[3])))
  assert.ok(reach(surfaceHtml(box, { level: 1 })) < reach(surfaceHtml(box, { level: 2 })))
  assert.ok(reach(surfaceHtml(box, { level: 2 })) < reach(surfaceHtml(box, { level: 3 })))
  assert.throws(() => surfaceHtml(box, { level: 4 }), /level 4: 1, 2 or 3/)
})

test('a surface in a look with no light, glow or shadow is flat: the panel colour, no rim, sheen, shadow or glow', () => {
  const box = { x: 160, y: 123, w: 1600, h: 914 }
  const flat = { ...look, light: null, glow: null, shadow: null }
  const [e] = elements(surfaceHtml(box, { level: 2, radius: 28, hero: true, look: flat, enter: { at: 0.05, dy: 24, scale: 0.97 } }))
  assert.ok(e.style.includes('background:var(--c-panel)'), e.style)
  for (const bad of ['--light', '--shadow', '--glow', 'box-shadow', 'gradient']) assert.ok(!e.style.includes(bad), `${bad} in ${e.style}`)
  assert.ok(e.style.includes('left:160px') && e.style.includes('border-radius:28px'))
  assert.equal(e.dataset.enter, 'card')
  // a look with only a shadow keeps just the shadow layers
  const [s] = elements(surfaceHtml(box, { hero: true, look: { ...flat, shadow: '#000000' } }))
  assert.ok(s.style.includes('var(--shadow)') && !s.style.includes('var(--light)') && !s.style.includes('var(--glow)'))
})

test('layer 2 of a flat surface is the second panel colour', () => {
  const [e] = elements(surfaceHtml({ x: 0, y: 0, w: 10, h: 10 }, { layer: 2, look: { ...look, light: null, glow: null, shadow: null } }))
  assert.ok(e.style.includes('background:var(--c-panel-hi)'), e.style)
  assert.throws(() => surfaceHtml({ x: 0, y: 0, w: 10, h: 10 }, { layer: 3 }), /layer 3: 1 or 2/)
})

test('the heading has a text shadow only when the look has a shadow colour', () => {
  assert.ok(elements(headingHtml('A'))[0].style.includes('text-shadow'))
  assert.ok(elements(headingHtml('A', { look: { ...look, shadow: '#000000' } }))[0].style.includes('text-shadow'))
  assert.ok(!elements(headingHtml('A', { look: { ...look, shadow: null } }))[0].style.includes('text-shadow'))
})

test('the surface takes one light direction: every shadow falls the same way and the lit edge faces the light', () => {
  const html = surfaceHtml({ x: 0, y: 0, w: 100, h: 100 }, { hero: true })
  const casts = [...html.matchAll(/(?:^|[:,]\s*)(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px rgb\(from var\(--shadow\)/g)].map(m => [Number(m[1]), Number(m[2])])
  assert.ok(casts.length >= 2)
  const dir = casts.map(([x, y]) => Math.atan2(y, x))
  for (const d of dir) assert.ok(Math.abs(d - dir[0]) < 0.02, 'one direction for all shadows (to the px rounding)')
  assert.ok(casts.every(([, y]) => y > 0), 'shadows fall below')
  const rim = html.match(/inset (-?[\d.]+)px (-?[\d.]+)px 0 rgb\(from var\(--light\)/)
  assert.ok(rim, 'an edge highlight in the light colour')
  assert.ok(Math.abs(Math.atan2(Number(rim[2]), Number(rim[1])) - dir[0]) < 0.02, 'the lit edge is the edge toward the light')
  // the glow sits under every shadow (the last layer) and has no offset
  const shadow = html.match(/box-shadow:([^;"]*)/)[1]
  assert.match(shadow, /, 0px 0px [\d.]+px [\d.]+px rgb\(from var\(--glow\) r g b \/ [\d.]+\)$/)
})

test('enterAttrs writes the kind, start, move and scale, and refuses a kind it does not know', () => {
  assert.equal(enterAttrs({ at: 0.2 }), 'data-enter="card" data-at="0.2" data-dx="0" data-dy="30" data-scale="1"')
  assert.equal(enterAttrs({ kind: 'strip', at: 1, dx: -40, dy: 0, scale: 0.9 }), 'data-enter="strip" data-at="1" data-dx="-40" data-dy="0" data-scale="0.9"')
  assert.throws(() => enterAttrs({ kind: 'zoom', at: 0 }), /enter kind "zoom": one of tile, label, card, big, strip, layout/)
  assert.throws(() => enterAttrs({ kind: 'card' }), /enter at undefined: a time in seconds/)
})

// ---------- schedule ----------

test('schedule: a word fades in at its data-at over text.opacitySec, linear, and clears blur, tracking and rise', () => {
  const { calls, root } = run(wordsHtml('Hello there', { at: 0.4, step: 0.1 }))
  const [a, b] = root.els
  const t = TOKENS.text
  const op = tween(calls, a, 'opacity')
  assert.deepEqual([op.m, op.from, op.at, op.to.opacity, op.to.duration, op.to.ease], ['fromTo', { opacity: 0 }, 0.4, 1, t.opacitySec, EASE.linear])
  const bl = tween(calls, a, 'filter')
  assert.deepEqual([bl.from.filter, bl.to.filter, bl.to.duration, bl.to.ease, bl.at], [`blur(${t.blur}px)`, 'blur(0px)', t.blurSec, EASE.linear, 0.4])
  const tr = tween(calls, a, 'letterSpacing')
  assert.deepEqual([tr.from.letterSpacing, tr.from.marginRight, tr.to.letterSpacing, tr.to.marginRight, tr.to.duration, tr.to.ease], [`${t.trackEm}em`, `${-t.trackEm * 5}em`, '0em', '0em', t.trackSec, EASE.out])
  const ri = tween(calls, a, 'y')
  assert.deepEqual([ri.from.y, ri.to.y, ri.to.duration, ri.to.ease, ri.at], [t.rise, 0, 0.3, EASE.out, 0.4])
  assert.equal(tween(calls, b, 'opacity').at, 0.5)
  assert.equal(on(calls, a).length, 4)
  // a token table with no blur, tracking or rise schedules the fade only
  const bare = mergeTokens({ text: { blur: 0, trackEm: 0, rise: 0 } })
  const r2 = run(wordsHtml('x'), bare)
  assert.deepEqual(r2.calls.filter(c => !isGrain(c)).map(c => Object.keys(c.to).filter(k => k !== 'duration' && k !== 'ease')), [['opacity']])
})

test('schedule: an entrance uses its kind duration, fade, soft blur and curve', () => {
  const html = `<div ${enterAttrs({ at: 0.05, dy: 24, scale: 0.97 })}></div><div ${enterAttrs({ kind: 'label', at: 0.1, dy: 10 })}></div>`
  const { calls, root } = run(html)
  const [card, label] = root.els
  const op = tween(calls, card, 'opacity')
  assert.deepEqual([op.from.opacity, op.to.opacity, op.to.duration, op.to.ease, op.at], [0, 1, 0.27, EASE.linear, 0.05])
  const mv = tween(calls, card, 'scale')
  assert.deepEqual([mv.from, mv.to.x, mv.to.y, mv.to.scale, mv.to.duration, mv.to.ease, mv.at], [{ x: 0, y: 24, scale: 0.97 }, 0, 0, 1, 0.57, EASE.inOut, 0.05])
  const soft = tween(calls, card, 'filter')
  assert.deepEqual([soft.from.filter, soft.to.filter, soft.to.ease, soft.at], ['blur(7px)', 'blur(0px)', EASE.linear, 0.05])
  assert.ok(Math.abs(soft.to.duration - 0.27 * 1.15) < 1e-12)
  const lm = tween(calls, label, 'y')
  assert.deepEqual([lm.from.y, lm.to.duration, lm.to.ease], [10, TOKENS.dur.label, EASE.out])
  assert.equal(tween(calls, label, 'opacity').to.duration, TOKENS.fade.label)
  // every kind on its own curve
  const kinds = { tile: ['tile', 'out'], label: ['label', 'out'], card: ['card', 'inOut'], big: ['dolly', 'dolly'], strip: ['strip', 'slide'], layout: ['layout', 'fan'] }
  for (const [kind, [dur, ease]] of Object.entries(kinds)) {
    const r = run(`<div ${enterAttrs({ kind, at: 1 })}></div>`)
    const m = tween(r.calls, r.root.els[0], 'scale')
    assert.equal(m.to.duration, TOKENS.dur[dur], kind)
    assert.equal(m.to.ease, EASE[ease], kind)
    assert.equal(tween(r.calls, r.root.els[0], 'opacity').to.duration, TOKENS.fade[kind], kind)
    assert.equal(tween(r.calls, r.root.els[0], 'filter').from.filter, `blur(${TOKENS.soft[kind]}px)`, kind)
  }
})

test('schedule: a dim goes to tokens.dim over 0.3 s; a lit colour switches at lit-at + 1e-6; a show is a step', () => {
  const html = '<span data-dim-at="2.1"><span class="w" data-at="0.4">one</span></span><span data-lit-at="2.1" data-lit="--h-quote">two</span><span data-show-at="1.2">”</span><span data-fade-at="0.4">“</span>'
  const { calls, root } = run(html)
  const [dim, , lit, show, fade] = root.els
  const d = on(calls, dim)
  assert.equal(d.length, 1, 'the dim is the only tween on the outer span')
  assert.deepEqual([d[0].m, d[0].from, d[0].to.opacity, d[0].to.duration, d[0].to.ease, d[0].at], ['fromTo', { opacity: 1 }, TOKENS.dim, 0.3, EASE.linear, 2.1])
  const l = on(calls, lit)
  assert.deepEqual(l.map(c => [c.m, c.to, c.at]), [['set', { color: 'var(--h-quote)' }, 2.1 + 1e-6]])
  const s = on(calls, show)
  assert.deepEqual(s.map(c => [c.m, c.to, c.at]), [['set', { opacity: 1 }, 1.2]])
  assert.match(kitPage(ctx()), /\[data-show-at\]\{opacity:0\}/, 'a show starts hidden')
  const f = on(calls, fade)
  assert.deepEqual(f.map(c => [c.m, c.from, c.to.opacity, c.to.duration, c.to.ease, c.at]), [['fromTo', { opacity: 0 }, 1, TOKENS.text.opacitySec, EASE.linear, 0.4]])
  assert.throws(() => run('<span data-lit-at="1" data-lit="red">x</span>'), /data-lit "red": a look variable like --h-quote/)
})

test('with real GSAP, a frame is the same whatever was seen before it: an entrance, a fade or a word dimmed later', async () => {
  const { gsap } = await import('gsap')
  const cases = {
    entrance: `<div ${enterAttrs({ at: 0.05 })} data-dim-at="2.1"></div>`,
    fade: '<span data-fade-at="0.05" data-dim-at="2.1">x</span>',
    word: '<span class="w" data-at="0.05" data-dim-at="2.1">x</span>',
    show: '<span data-show-at="0.05" data-dim-at="2.1">x</span>',
  }
  for (const [name, html] of Object.entries(cases)) {
    // a fresh page for every seek order, as the engine opens one per worker
    const frame = order => {
      const root = fakeRoot(html)
      const el = root.els[0]
      el.opacity = name === 'show' ? 0 : 1 // what the page CSS gives before any tween: shown, or hidden for a show
      const tl = gsap.timeline({ paused: true })
      schedule(tl, root, TOKENS, { fps: 30, seconds: 3 })
      for (const t of order) tl.seek(t)
      return Math.round(el.opacity * 1e6) / 1e6
    }
    for (const t of [0.02, 1, 2.25, 2.9]) {
      const want = frame([t])
      for (const before of [[2.9], [1, 2.9], [2.25]]) assert.equal(frame([...before, t]), want, `${name}: ${t} s after seeing ${before.join(', ')}`)
    }
    assert.equal(frame([0.02]), 0, `${name}: hidden before it arrives`)
    assert.equal(frame([1]), 1, `${name}: shown once it arrived`)
    assert.equal(frame([2.9]), TOKENS.dim, `${name}: dimmed after the dim`)
  }
})

test('with real GSAP, a show lands on the frame exactly at its time, like the Remotion closing quote mark (t >= s)', async () => {
  const { gsap } = await import('gsap')
  for (const [s, f] of [[0.4, 12], [1.2, 36], [0.1, 3]]) {
    // a fresh page, then the frames seeked in order; the opacity after the last one
    const at = (...frames) => {
      const root = fakeRoot(`<span data-show-at="${s}">x</span>`)
      root.els[0].opacity = 0
      const tl = gsap.timeline({ paused: true })
      schedule(tl, root, TOKENS, { fps: 30, seconds: 2 })
      for (const frame of frames) tl.seek(frame / 30)
      return root.els[0].opacity
    }
    assert.equal(at(f - 1), 0, `${s} s: hidden the frame before`)
    assert.equal(at(f), 1, `${s} s: shown on frame ${f}, whose time is ${s} s`)
    // a worker that drew a later frame first lands on the same picture going back
    assert.equal(at(f + 20, f), 1, `${s} s: shown on frame ${f} after seeing frame ${f + 20}`)
    assert.equal(at(f + 20, f - 1), 0, `${s} s: hidden on frame ${f - 1} after seeing frame ${f + 20}`)
  }
})

test('only the first tween of a property on an element draws its start on creation; later ones wait for their time', () => {
  const html = `<div ${enterAttrs({ at: 0.05 })} data-dim-at="2.1"></div><span data-fade-at="0.4" data-dim-at="1">y</span>`
  const { calls, root } = run(html)
  const [a, b] = root.els
  const op = el => on(calls, el).filter(c => c.m === 'fromTo' && 'opacity' in c.to).sort((x, y) => x.at - y.at)
  for (const el of [a, b]) {
    const [first, ...later] = op(el)
    assert.notEqual(first.to.immediateRender, false, 'the first one sets the start state')
    assert.ok(later.length && later.every(c => c.to.immediateRender === false))
  }
  // tweens on properties nothing else touches keep the default
  assert.ok(on(calls, a).filter(c => !('opacity' in c.to)).every(c => !('immediateRender' in c.to)))
})

test('a hold stays still: after the last reveal only grain steps are scheduled, and nothing drifts with the default tokens', () => {
  const body = headingHtml('A heading') + surfaceHtml({ x: 160, y: 123, w: 1600, h: 914 }, { hero: true, enter: { at: 0.05, dy: 24, scale: 0.97 } })
    + `<div>${wordsHtml('one two three', { at: 0.25, step: 0.06 })}</div><span data-dim-at="1.5"><span class="w" data-at="0.9">four</span></span>`
  const html = kitPage(ctx({ seconds: 4 }), { body })
  const { calls, root } = run(html, TOKENS, { fps: 30, seconds: 4 })
  const reveals = calls.filter(c => !isGrain(c))
  const last = Math.max(...reveals.map(end))
  assert.ok(last < 2, `everything lands by ${last}`)
  assert.ok(calls.filter(c => c.at > last).every(isGrain), 'only grain after the last reveal')
  const design = root.els.find(e => e.id === 'design')
  assert.equal(on(calls, design).length, 0, 'the design box never moves with the default tokens')
  // a channel drift is the Remotion plain-hold formula: through scale s in the middle of the shot
  const drifting = mergeTokens({ drift: { rate: 0.01, peak: 0.01 } })
  const r = run(kitPage(ctx({ width: 1280, height: 720, seconds: 4 }), { body, tokens: drifting }), drifting, { fps: 30, seconds: 4 })
  const dd = on(r.calls, r.root.els.find(e => e.id === 'design'))
  assert.equal(dd.length, 1)
  const s = 1280 / 1920
  assert.deepEqual([dd[0].at, dd[0].to.duration, dd[0].to.ease], [0, 4, EASE.linear])
  assert.ok(Math.abs(dd[0].from.scale - s * (1 - 0.01 * 2)) < 1e-12 && Math.abs(dd[0].to.scale - s * (1 + 0.01 * 2)) < 1e-12)
})

test('grain steps every 2 frames by grainStep, and nothing is drawn at grain 0', () => {
  const { calls } = run(kitPage(ctx({ fps: 30, seconds: 1 })), TOKENS, { fps: 30, seconds: 1 })
  const g = calls.filter(isGrain)
  assert.equal(g.length, 15)
  g.forEach((c, i) => {
    const [gx, gy] = grainStep(2 * i)
    assert.equal(c.m, 'set')
    assert.deepEqual(c.to, { backgroundPosition: `${gx}px ${gy}px` })
    // half a frame early, so a seek to the frame's own time always lands past the step
    assert.equal(c.at, Math.max(0, (2 * i - 0.5) / 30))
  })
  const still = mergeTokens({ grain: 0 })
  const r = run(kitPage(ctx({ seconds: 1 }), { tokens: still }), still, { fps: 30, seconds: 1 })
  assert.equal(r.calls.length, 0)
  // a grain element left in by hand is not stepped either when the tokens say 0
  assert.equal(run('<div id="grain"></div>', still, { fps: 30, seconds: 1 }).calls.length, 0)
})

// ---------- the render key ----------

test('hfSceneFiles lists what a kit scene is drawn from, absolute and sorted, and hfSceneHash hashes exactly those', () => {
  // a copy of the real hf folder at the same depth, with lib and core linked in, plus a scene that uses the kit
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-kit-'))
  made.push(root)
  const motion = path.join(root, 'tools', 'motion')
  fs.mkdirSync(motion, { recursive: true })
  fs.cpSync(path.join(MOTION, 'hf'), path.join(motion, 'hf'), { recursive: true })
  fs.symlinkSync(path.join(MOTION, 'lib'), path.join(motion, 'lib'))
  fs.symlinkSync(path.join(MOTION, '..', 'core'), path.join(root, 'tools', 'core'))
  fs.mkdirSync(path.join(motion, 'hf', 'Kitted'))
  fs.writeFileSync(path.join(motion, 'hf', 'Kitted', 'scene.mjs'), "import { kitPage } from '../_shared/kit.mjs'\nexport const build = () => kitPage\n")
  const hf = path.join(motion, 'hf')
  const files = hfSceneFiles(hf, 'Kitted')
  assert.deepEqual(files, [...files].sort())
  assert.ok(files.every(f => path.isAbsolute(f)))
  const rel = files.map(f => path.relative(motion, f))
  for (const f of ['hf/Kitted/scene.mjs', 'hf/_shared/kit.mjs', 'hf/_shared/kit-browser.mjs', 'hf/_shared/fonts/Inter.woff2', 'lib/kit/ease.mjs', 'lib/kit/timing.mjs', 'lib/heading.mjs', 'lib/backdrop.mjs']) assert.ok(rel.includes(f), f)
  assert.ok(!rel.includes('lib/palette.mjs'), 'a lib file the scene never reaches does not count')
  assert.match(hfSceneHash(hf, 'Kitted'), /^[0-9a-f]{40}$/)
})
