// The Short text block (shorts.style.text mode "block"): the chunks, which words are the accent key phrase, the bar
// against the voice's word times, the measured widths and the wrap inside the safe box.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { TEXT_DEFAULTS, blockBand, blockBeats, blockBoxes, blockGlyphProblems, blockMotion, blockPlan, chunkBeat, evenSplit, isBlock, lineWidth, textOf } from '../lib/short-block.mjs'
import { shortShotProblems } from '../lib/short-props.mjs'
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

// ---- owner notes 2026-11-26: bar off, reading order, accent only on marked words ----

test('bar false (or bar { on: false }) draws no bar; the default keeps it', () => {
  const beat = { beat: 7, start: 0, end: 4, key: [{ text: 'ROADS RACE', at: 0.3 }] }
  const words = say('Now the roads race across the whole map.')
  const run = (t) => blockPlan({ beats: [beat], words, text: textOf({ text: { mode: 'block', ...t } }), safe })[0]
  assert.ok(run({}).bars.length > 0)
  assert.equal(run({ bar: false }).bars.length, 0)
  assert.equal(run({ bar: { on: false } }).bars.length, 0)
  assert.equal(run({ bar: { h: 8 } }).bars[0].h, 8)
  assert.equal(textOf({ text: { mode: 'block', bar: false } }).bar.moveSec, TEXT_DEFAULTS.bar.moveSec)
  assert.equal(blockBoxes(run({ bar: false }), textOf({ text: { mode: 'block', bar: false } })).some((b) => b.what === 'the word bar'), false)
})

test('order spoken: no key phrase line, the spoken words in spoken order, each line of a chunk at its first word, punch words from the type lines', () => {
  const beat = { beat: 1, start: 0, end: 4, key: [{ text: 'ONE PROMPT', at: 0.8, accent: ['one'] }, { text: 'GTA 6-STYLE', at: 2.1, accent: ['6-style'] }] }
  const words = say('I gave Robots one prompt and waited')
  const mk = (t) => textOf({ text: { mode: 'block', ...t } })
  const run = (t, b = beat, w = words) => blockPlan({ beats: [b], words: w, text: mk(t), safe })[0]
  const p = run({ order: 'spoken', accent: 'marked' })
  assert.deepEqual(p.keys, [], 'no key phrase line')
  // every spoken word, in the order it is said
  assert.equal(p.chunks.flatMap((c) => c.words.map((w) => w.text)).join(' '), 'I GAVE ROBOTS ONE PROMPT AND WAITED')
  assert.deepEqual(p.chunks.flatMap((c) => c.lines.map((l) => l.text)).join(' ').split(' '), p.chunks.flatMap((c) => c.words.map((w) => w.text)))
  // lines start at the top and go down, one pitch each; the chunk starts at the first row
  p.chunks.forEach((c) => c.lines.forEach((l, i) => assert.equal(l.y, mk({}).top + i * p.pitch)))
  // a line shows when its first word is said, top line first, never before the chunk
  for (const c of p.chunks) {
    assert.equal(c.lines[0].at, c.start)
    c.lines.forEach((l, i) => i && assert.ok(l.at >= c.lines[i - 1].at))
    const firsts = c.lines.map((l) => c.words.find((w) => w.y === l.y).start)
    assert.deepEqual(c.lines.map((l) => l.at), firsts)
  }
  // the punch words of the type lines, wherever they fall
  assert.deepEqual(p.chunks[0].accent, ['one', '6-style'])
  // accent phrase (default): every word of the type lines is a punch word
  assert.deepEqual(run({ order: 'spoken' }).chunks[0].accent, ['one', 'prompt', 'gta', '6-style'])
  // no type lines: no punch words and the same words
  const bare = run({ order: 'spoken' }, { beat: 1, start: 0, end: 4 })
  assert.deepEqual(bare.chunks[0].accent, [])
  assert.equal(bare.chunks.flatMap((c) => c.words.length).reduce((a, b) => a + b, 0), 7)
  // voice order is unchanged: key phrase lines, chunks without a line time or punch list
  const voice = run({})
  assert.equal(voice.keys.length, 2)
  assert.ok(voice.chunks.every((c) => !('accent' in c) && c.lines.every((l) => !('at' in l))))
  // a bar (on by default) still follows the voice in spoken order, under the chunk words
  assert.ok(run({ order: 'spoken' }).bars.length > 0)
  assert.equal(run({ order: 'spoken', bar: false }).bars.length, 0)
})

test('a beat\'s block piece: top replaces text.top, avoid comes back on the beat and nothing changes without it', () => {
  const key = [{ text: 'ONE PROMPT', at: 0, accent: ['one'] }]
  const timing = [{ beat: 1, start: 0, dur: 4 }]
  const words = say('I gave Robots one prompt')
  const mk = (beats) => blockPlan({ beats: blockBeats(timing, beats), words, text: textOf({ text: { mode: 'block', order: 'spoken' } }), safe })[0]
  const plain = mk({ 1: { type: key } })
  assert.equal(plain.chunks[0].lines[0].y, 460)
  assert.equal('avoid' in plain, false)
  const moved = mk({ 1: { type: key, block: { top: 330, avoid: [{ x: 68, y: 820, w: 818, h: 200, what: 'the prompt box' }] } } })
  assert.equal(moved.chunks[0].lines[0].y, 330)
  assert.deepEqual(moved.avoid, [{ x: 68, y: 820, w: 818, h: 200, what: 'the prompt box' }])
  assert.ok(blockBand([moved], textOf({ text: { mode: 'block' } })).y0 < blockBand([plain], textOf({ text: { mode: 'block' } })).y0)
  // the piece is checked
  const bad = (block) => shortShotProblems({ beats: { 1: { type: key, block } } }).join('|')
  assert.match(bad({ top: 'x' }), /block is/)
  assert.match(bad({ size: 20 }), /block is/)
  assert.equal(mk({ 1: { type: key, block: { size: 100 } } }).size, 100)
  assert.equal(plain.size, 140)
  assert.equal(bad({ size: 100 }), '')
  assert.match(bad({ avoid: [{ x: 1, y: 2, w: 0, h: 3 }] }), /block is/)
  assert.equal(bad({ top: 330, avoid: [{ x: 1, y: 2, w: 3, h: 4 }] }), '')
})

test('accent marked: only the words a type line names are accent, the rest of the key phrase is ink; phrase mode is unchanged', () => {
  const key = [{ text: 'ROADS RACE', at: 0.3, accent: ['race'] }]
  const run = (t, k = key) => blockPlan({ beats: [{ beat: 7, start: 0, end: 4, key: k }], words: [], text: textOf({ text: { mode: 'block', ...t } }), safe })[0]
  assert.deepEqual(run({ accent: 'marked' }).keys[0].accent, ['race'])
  assert.equal('accent' in run({}).keys[0], false)
  assert.equal('accent' in run({ accent: 'phrase' }).keys[0], false)
  // a marked line with no accent list has no accent word
  assert.deepEqual(run({ accent: 'marked' }, [{ text: 'ROADS RACE', at: 0 }]).keys[0].accent, [])
  // blockBeats carries the list from the Short's type lines
  assert.deepEqual(blockBeats([{ beat: 7, start: 2, dur: 3 }], { 7: { type: [{ text: 'ROADS RACE', at: 0.3, accent: ['RACE'] }, { text: 'X' }] } })[0].key, [{ text: 'ROADS RACE', at: 2.3, accent: ['RACE'] }, { text: 'X', at: 2 }])
})

test('a type line accent list must name words of that line', () => {
  const p = (accent) => ({ timing: [{ beat: 1, start: 0, dur: 3 }], beats: { 1: { type: [{ text: 'ROADS RACE', at: 0, accent }] } } })
  assert.deepEqual(shortShotProblems(p(['race'])), [])
  assert.deepEqual(shortShotProblems(p(['RACE,'])), [])
  assert.match(shortShotProblems(p(['map']))[0], /accent \["map"\]; it is a list of words of that line/)
  assert.match(shortShotProblems(p('race'))[0], /it is a list of words/)
})
