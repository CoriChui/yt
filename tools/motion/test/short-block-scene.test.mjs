// The text block on the page: the Short scene draws the key phrases in place of the type column, the captions overlay
// draws the chunks and the word bar, both from one plan. Without shorts.style.text both pages are what they were.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { build } from '../hf/Short/scene.mjs'
import { blockBody, build as buildCaptions, captionsBody } from '../hf/Captions/scene.mjs'
import { blockBeats, blockPlan, textOf } from '../lib/short-block.mjs'
import { shortTiming } from '../lib/short-props.mjs'
import { frameOf } from '../lib/short-time.mjs'
import { colourLiterals } from '../lib/palette.mjs'
import { stateAt } from './helpers/frames.mjs'
import { plainStyle } from './helpers/styles.mjs'

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const raw = { fps: 30, beats: [{ placeholder: 3 }, { placeholder: 3 }] }
const beats = { 1: { type: [{ text: 'ONE PROMPT', at: 0 }] }, 2: { type: [{ text: 'ROADS RACE', at: 0.3 }] } }
const motionStyle = { ease: 'out', durations: [0.25, 0.5] }
const block = (style = plainStyle()) => ({ ...style, text: { mode: 'block' } })
const props = (style, more = {}) => ({ beats, timing: shortTiming(raw), heroes: {}, style, kit: defaults.shorts.kit, safe: defaults.shorts.safeBox, seconds: 6, format: { width: 1080, height: 1920, fps: 30 }, ...more })
const ctx = { width: 540, height: 960, fps: 30, seconds: 6, media: {}, scratch: fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-block-')) }
const say = (s, t0) => s.split(' ').map((w, i) => ({ text: w, start: +(t0 + i * 0.35).toFixed(3), end: +(t0 + i * 0.35 + 0.3).toFixed(3) }))
const words = [...say('I typed one prompt', 0.2), ...say('Now the roads race across the map', 3.1)]
const capProps = (style) => ({ cues: [{ start: 0, end: 1, words: [{ text: 'Cueword', accent: false }] }], style, kit: defaults.shorts.kit, safe: defaults.shorts.safeBox, format: { width: 1080, height: 1920, fps: 30 }, block: { beats: blockBeats(shortTiming(raw), beats), words }, motionStyle })
// the frame lists of the divs whose style matches `re`, in page order
const listsOf = (html, re) => [...html.matchAll(/<div style="([^"]*)" data-frames="([^"]*)">/g)].filter((m) => re.test(m[1])).map((m) => JSON.parse(m[2].replace(/&quot;/g, '"')))
const page = async (p) => (await build(p, ctx)).files['index.html']

test('without a text key, or with mode column, the Short page and the captions page are unchanged', async () => {
  const off = await page(props(plainStyle()))
  assert.equal(await page(props({ ...plainStyle(), text: { mode: 'column' } })), off)
  assert.match(off, /IT|ONE PROMPT/)
  assert.doesNotMatch(off, /Martian Mono/)
  const cues = [{ start: 0, end: 0.8, words: [{ text: 'It', accent: false }] }]
  const cp = { cues, style: plainStyle(), kit: defaults.shorts.kit, safe: defaults.shorts.safeBox, format: { width: 1080, height: 1920, fps: 30 } }
  const a = (await buildCaptions(cp, ctx)).files['index.html']
  assert.equal((await buildCaptions({ ...cp, style: { ...plainStyle(), text: { mode: 'column' } } }, ctx)).files['index.html'], a)
  assert.ok(a.includes(captionsBody(cp, ctx)))
})

test('block mode: the type column is gone, the key phrases sit in the block in the accent role with a hard shadow', async () => {
  const html = await page(props(block(), { motionStyle }))
  const column = await page(props(plainStyle(), { motionStyle }))
  // the type column draws in the style face; the block in its own
  assert.ok((column.match(/ONE PROMPT/g) ?? []).length >= 1)
  const keys = [...html.matchAll(/font-family:'Martian Mono'[^"]*color:var\(--s-accent\);text-shadow:8px 8px 0 var\(--s-stage\)">([^<]*)</g)].map((m) => m[1])
  assert.deepEqual(keys, ['ONE PROMPT', 'ROADS RACE'])
  assert.equal((html.match(/ONE PROMPT/g) ?? []).length, 1)
  assert.match(html, /@font-face\{font-family:'Martian Mono'/)
  assert.match(html, /document\.fonts\.load\("800 1em \\"Martian Mono\\""\)/)
  assert.doesNotMatch(html, /text-shadow:[^;"]*\d+px \d+px [1-9]\d*px/)
})

test('a key phrase on the first frame is already up; a later one pops from text.pop.scale on the video ease', async () => {
  const html = await page(props(block(), { motionStyle }))
  const [first, second] = listsOf(html, /transform-origin/)
  assert.equal(stateAt(first, 0).display, 'block')
  assert.equal(stateAt(first, 0).scale, undefined)
  const at = frameOf(3.3)
  assert.equal(stateAt(second, at - 1).display, 'none')
  assert.deepEqual([stateAt(second, at).display, stateAt(second, at).scale, stateAt(second, at).opacity], ['block', 0.9, 0])
  const done = at + Math.ceil(motionStyle.durations[0] * 30)
  assert.equal(stateAt(second, done).scale, 1)
  assert.equal(stateAt(second, done).opacity, 1)
  // no overshoot: the scale never passes 1
  assert.ok(second.every(([, q]) => q.scale === undefined || q.scale <= 1))
})

test('the overlay draws the chunks in ink and one bar that steps under each spoken word, never the cues', async () => {
  const p = capProps(block())
  const html = (await buildCaptions(p, ctx)).files['index.html']
  assert.doesNotMatch(html, /Cueword/i)
  const chunks = [...html.matchAll(/color:var\(--s-ink\);text-shadow:[^"]*">([^<]*)</g)].map((m) => m[1])
  assert.ok(chunks.includes('I TYPED'))
  assert.ok(!chunks.some((c) => /PROMPT|ROADS/.test(c)))
  const plan = blockPlan({ beats: p.block.beats, words, text: textOf(p.style), safe: p.safe })
  const bars = listsOf(html, /background:var\(--s-accent\)/)
  assert.equal(bars.length, 2)
  const all = plan.flatMap((q) => q.bars)
  // each bar settles under its word by the end of its slide
  const settle = (b) => frameOf(b.start, 30) + Math.ceil(textOf(p.style).bar.moveSec * 30) + 1
  plan.forEach((q, i) => q.bars.forEach((b) => {
    const s = stateAt(bars[i], settle(b))
    assert.deepEqual([s.display, s.left, s.top, s.width], ['block', b.x, b.y, b.w], JSON.stringify(b))
  }))
  assert.equal(all[0].start, words[0].start)
  assert.equal(stateAt(bars[0], frameOf(words[0].start) - 1).display, 'none')
  assert.match(html, /@font-face\{font-family:'Martian Mono'/)
})

test('the block pieces write no colour literal', () => {
  const src = fs.readFileSync(new URL('../hf/_shorts/block.mjs', import.meta.url), 'utf8')
  assert.deepEqual(colourLiterals(src), [])
  assert.doesNotMatch(blockBody(capProps(block()), ctx), /#[0-9a-f]{3,8}\b|rgba?\(/i)
})

test('accent marked: the key phrase draws in ink with only the marked word in an accent span; phrase mode draws it whole in accent', async () => {
  const marked = { ...plainStyle(), text: { mode: 'block', accent: 'marked' } }
  const b = { 1: { type: [{ text: 'ONE PROMPT', at: 0, accent: ['one'] }] }, 2: { type: [{ text: 'ROADS RACE', at: 0.3, accent: ['RACE'] }] } }
  const html = await page({ ...props(marked, { motionStyle }), beats: b })
  assert.match(html, /color:var\(--s-ink\);text-shadow:8px 8px 0 var\(--s-stage\)">ROADS <span style="color:var\(--s-accent\)">RACE<\/span><\/div>/)
  assert.match(html, /<span style="color:var\(--s-accent\)">ONE<\/span> PROMPT/)
  // without the switch the same type lines draw whole in accent, no span
  const phrase = await page({ ...props(block(), { motionStyle }), beats: b })
  assert.doesNotMatch(phrase, /<span style="color:var\(--s-accent\)"/)
  assert.match(phrase, /color:var\(--s-accent\);text-shadow:8px 8px 0 var\(--s-stage\)">ROADS RACE</)
})

test('bar false: the captions page draws chunks and no bar element; the default still draws one', () => {
  const withBar = blockBody(capProps(block()), ctx)
  const noBar = blockBody(capProps({ ...plainStyle(), text: { mode: 'block', bar: false } }), ctx)
  assert.match(withBar, /background:var\(--s-accent\);box-shadow/)
  assert.doesNotMatch(noBar, /background:var\(--s-accent\)/)
  assert.match(noBar, /I TYPED/)
})
