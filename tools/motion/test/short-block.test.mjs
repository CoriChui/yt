// The Short text block (shorts.style.text mode "block"): the chunks, which words are the accent key phrase, the bar
// against the voice's word times, the measured widths and the wrap inside the safe box.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { TEXT_DEFAULTS, blockBand, blockBoxes, blockGlyphProblems, blockMotion, blockPlan, chunkBeat, evenSplit, isBlock, lineWidth, textOf } from '../lib/short-block.mjs'
import { plainStyle } from './helpers/styles.mjs'

const safe = loadConfig(null).config.shorts.safeBox
const text = textOf({ text: { mode: 'block' } })
// words of a sentence, each 0.3 s long with 0.05 s between, from `t0`
const say = (s, t0 = 0, step = 0.35) => s.split(' ').map((w, i) => ({ text: w, start: +(t0 + i * step).toFixed(3), end: +(t0 + i * step + 0.3).toFixed(3) }))
const inside = (b) => b.x >= safe.x0 && b.x + b.w <= safe.x1 && b.y >= safe.y0 && b.y + b.h <= safe.y1

test('no text key, or a mode other than block, leaves the block off', () => {
  assert.equal(textOf(plainStyle()), null)
  assert.equal(isBlock(plainStyle()), false)
  assert.equal(textOf({ ...plainStyle(), text: { mode: 'column' } }), null)
  assert.equal(isBlock({ ...plainStyle(), text: { mode: 'block' } }), true)
})

test('every key has a default, and a partial shadow or bar keeps the rest', () => {
  const t = textOf({ text: { mode: 'block', size: 120, shadow: { x: 4 } } })
  assert.equal(t.size, 120)
  assert.deepEqual(t.shadow, { x: 4, y: TEXT_DEFAULTS.shadow.y, role: 'stage' })
  assert.deepEqual(t.bar, { ...TEXT_DEFAULTS.bar })
  assert.equal(t.face, 'Martian Mono')
  assert.equal(t.words, 4)
})

test('widths come from the font: Martian Mono 800 at width 75 is 0.6 em a character, tracking between them', () => {
  const plain = { ...text, tracking: 0 }
  // the browser draws "ROADS RACE" 840 px wide at 140 px (measured in Chrome)
  assert.equal(lineWidth('ROADS RACE', plain, 140), 840)
  assert.equal(Math.round(lineWidth('ROADS RACE', text, 140) * 100) / 100, 840 - 9 * 0.03 * 140)
})

test('a run splits evenly into chunks of at most text.words words', () => {
  assert.deepEqual(evenSplit([1, 2, 3, 4, 5], 4).map((c) => c.length), [3, 2])
  assert.deepEqual(evenSplit([1, 2, 3, 4], 4).map((c) => c.length), [4])
  assert.deepEqual(evenSplit([1, 2, 3, 4, 5, 6, 7, 8, 9], 4).map((c) => c.length), [3, 3, 3])
  assert.deepEqual(evenSplit([1, 2, 3, 4, 5, 6, 7], 3).map((c) => c.length), [3, 2, 2])
})

test('chunks skip key phrase words, cut at sentence ends and pauses, and hold to the next chunk or the beat end', () => {
  const words = say('Now the roads race across the whole map.')
  const keys = new Set(['roads', 'race'])
  const c = chunkBeat(words, keys, text, 4)
  assert.deepEqual(c.map((x) => x.words.map((w) => w.text).join(' ')), ['Now the', 'across the whole map.'])
  assert.equal(c[0].start, 0)
  assert.equal(c[0].end, words[4].start)
  assert.equal(c[1].end, 4)
  const two = chunkBeat([...say('It works.'), ...say('Then it fails', 1)], new Set(), text, 3)
  assert.deepEqual(two.map((x) => x.words.length), [2, 3])
  const pause = chunkBeat([...say('one two'), ...say('three four', 1.5)], new Set(), text, 3)
  assert.deepEqual(pause.map((x) => x.words.length), [2, 2])
})

test('the key phrase is the beat type line in force, on top; the chunk sits under its rows', () => {
  const [p] = blockPlan({ beats: [{ beat: 1, start: 0, end: 4, key: [{ text: 'ONE PROMPT', at: 0.8 }, { text: 'GTA 6-STYLE', at: 2.1 }] }], words: say('This took one prompt and a lot of waiting'), text, safe })
  assert.deepEqual(p.keys.map((k) => [k.text, k.start, k.end]), [['ONE PROMPT', 0.8, 2.1], ['GTA 6-STYLE', 2.1, 4]])
  assert.equal(p.keys[0].lines[0].y, text.top)
  const rows = Math.max(...p.keys.map((k) => k.lines.length))
  for (const c of p.chunks) assert.equal(c.lines[0].y, text.top + rows * p.pitch)
  assert.ok(p.chunks.every((c) => c.words.every((w) => !['ONE', 'PROMPT'].includes(w.text))))
  assert.deepEqual(p.chunks.map((c) => c.lines.map((l) => l.text).join(' ')), ['THIS TOOK', 'AND A LOT', 'OF WAITING'])
})

test('a chunk wraps at a word inside the safe box; a too-wide word shrinks the whole beat, never cut', () => {
  const [p] = blockPlan({ beats: [{ beat: 1, start: 0, end: 5, key: [{ text: 'ROADS RACE', at: 0 }] }], words: say('across the whole wide map'), text, safe })
  assert.equal(p.size, 140)
  for (const b of blockBoxes(p, text)) assert.ok(inside(b), JSON.stringify(b))
  // "ACROSS THE WHOLE" is wider than the line at 140 px, so it wraps
  assert.ok(p.chunks.some((c) => c.lines.length > 1))
  const [q] = blockPlan({ beats: [{ beat: 1, start: 0, end: 3, key: [] }], words: say('internationalization works'), text, safe })
  assert.ok(q.size < 140)
  assert.ok(q.chunks[0].lines.some((l) => l.text === 'INTERNATIONALIZATION'))
  for (const b of blockBoxes(q, text)) assert.ok(inside(b), JSON.stringify(b))
})

test('the bar sits under each spoken word from its start to the next, and jumps to a key word in the key phrase', () => {
  const words = say('Now the roads race across the whole map.')
  const [p] = blockPlan({ beats: [{ beat: 7, start: 0, end: 4, key: [{ text: 'ROADS RACE', at: 0.3 }] }], words, text, safe })
  assert.equal(p.bars.length, words.length)
  p.bars.forEach((b, i) => assert.equal(b.start, words[i].start))
  for (let i = 0; i + 1 < p.bars.length; i++) assert.equal(p.bars[i].end, p.bars[i + 1].start)
  assert.equal(p.bars.at(-1).end, 4)
  // "roads" puts the bar under ROADS in the key phrase, "race" under RACE
  const k = p.keys[0]
  assert.equal(p.bars[2].x, k.words[0].x)
  assert.equal(p.bars[3].x, k.words[1].x)
  assert.equal(p.bars[2].w, k.words[0].w)
  assert.ok(p.bars[2].y < p.chunks[0].lines[0].y + p.pitch)
  // under "across": its own box, a line below the key phrase, at the baseline plus the gap
  const across = p.chunks[1].words[0]
  assert.equal(p.bars[4].x, across.x)
  assert.equal(p.bars[4].y, Math.round((across.y + p.baseline + text.bar.gap) * 100) / 100)
  // a new chunk cuts the bar into place with it; inside a chunk it slides
  assert.equal(p.bars[0].move, false)
  assert.equal(p.bars[1].move, true)
  assert.equal(p.bars[4].move, false)
  assert.equal(p.bars[5].move, true)
})

test('the bar under the second word of a line starts after the first word and a space', () => {
  const [p] = blockPlan({ beats: [{ beat: 1, start: 0, end: 2, key: [] }], words: say('a big map'), text, safe })
  const [a, b] = p.chunks[0].words
  assert.equal(a.x, text.x)
  assert.equal(Math.round(b.x), Math.round(text.x + lineWidth('A ', text) + text.tracking * text.size))
})

test('before the voice the block is the key phrases alone', () => {
  const [p] = blockPlan({ beats: [{ beat: 1, start: 0, end: 2, key: [{ text: 'ONE PROMPT', at: 0.2 }] }], text, safe })
  assert.equal(p.chunks.length, 0)
  assert.equal(p.bars.length, 0)
  assert.equal(p.keys.length, 1)
})

test('a word the face cannot draw is named', () => {
  const plan = blockPlan({ beats: [{ beat: 2, start: 0, end: 2, key: [{ text: 'ЖДИ ✓', at: 0 }] }], text, safe })
  assert.deepEqual(blockGlyphProblems(plan, text), [{ beat: 2, text: 'ЖДИ ✓', missing: ['✓'] }])
})

test('the band runs from the first caps to the lowest box', () => {
  const plan = blockPlan({ beats: [{ beat: 1, start: 0, end: 4, key: [{ text: 'ROADS RACE', at: 0 }] }], words: say('across the whole map'), text, safe })
  const band = blockBand(plan, text)
  assert.ok(band.y0 > text.top && band.y0 < text.top + text.size / 2)
  assert.ok(band.y1 > text.top + 2 * text.size)
})

test('the pop eases with the video motionStyle and lasts its shortest duration; without one the Short style motion', () => {
  const style = plainStyle()
  const m = blockMotion(text, style, { ease: 'out', durations: [0.5, 0.25, 0.9] })
  assert.equal(m.popSec, 0.25)
  assert.ok(m.ease(0.5) > 0.5 && m.ease(1) === 1)
  const n = blockMotion(text, style, null)
  assert.equal(n.popSec, style.motion.enterSec)
  assert.equal(blockMotion({ ...text, pop: { scale: 0.9, sec: 0.2 } }, style).popSec, 0.2)
})
