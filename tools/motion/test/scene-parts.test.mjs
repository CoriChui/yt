// The pure parts of the generic scenes: text fitting, quote marks, paper sheets, the deck, the loop, and the prop checks.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sceneProblems, CHECKED_HF_SCENES } from '../lib/props.mjs'
import { sceneProps } from './helpers/reveal-parity.mjs'
import { CARD, deckBehind, deckPose, deckProgress } from '../lib/deck.mjs'
import { FILL, FILL_MARGIN, fitSize, RATIO, rowsOf, stack } from '../lib/layout.mjs'
import { loopPath } from '../lib/loop.mjs'
import { pieces, sheetRows, sheetSize } from '../lib/notesText.mjs'
import { doneAt, markedWords, wordsShown } from '../lib/quoteMarks.mjs'

// ---- layout

test('rows: words wrap, a long word breaks, and a bigger size takes more rows', () => {
  assert.equal(rowsOf('one two three', 40, 1500), 1)
  const long = 'word '.repeat(40).trim()
  assert.ok(rowsOf(long, 80, 1500) > rowsOf(long, 40, 1500))
  assert.ok(rowsOf('x'.repeat(300), 40, 600) >= 7, 'a word longer than a row breaks across rows')
  assert.equal(rowsOf('', 40, 600), 1)
})

test('fitSize: the largest size that fits the box, never over max, never under min', () => {
  assert.equal(fitSize('Short', { w: 1500, h: 560, max: 88 }), 88)
  const text = 'a long quote that goes on and on and on '.repeat(6).trim()
  const s = fitSize(text, { w: 1500, h: 560, max: 88, min: 40, lh: 1.35 })
  assert.ok(s < 88 && s >= 40)
  assert.ok(rowsOf(text, s, 1500) * s * 1.35 <= 560 || s === 40, 'the text fits at that size')
  assert.equal(fitSize('word '.repeat(500), { w: 600, h: 100, max: 80, min: 36 }), 36, 'min when nothing fits')
})

test('stack: lines are placed top to bottom without overlap, inside the margins, whatever their length', () => {
  const cases = [['One'], ['One', 'Two', 'Three'], ['A fairly long line that has to wrap onto a second row at this size', 'Short', 'Another quite long line that is going to wrap too, I think'], ['a', 'b', 'c', 'd', 'e', 'f']]
  for (const lines of cases) {
    const boxes = stack(lines, { w: 1520, margin: 140 })
    boxes.forEach((b, i) => {
      assert.ok(b.y >= 140 - 1, `line ${i} starts inside the top margin`)
      assert.ok(b.y + b.h <= 1080 - 140 + 1, `line ${i} ends inside the bottom margin`)
      if (i) assert.ok(b.y >= boxes[i - 1].y + boxes[i - 1].h, `line ${i} does not overlap the one above`)
      assert.ok(b.rows <= 2 || b.size <= 30 || lines.length > 3, `line ${i} takes at most two rows`)
    })
  }
  const one = stack(['One'], {})[0]
  assert.ok(Math.abs(one.y + one.h / 2 - 540) < 2, 'a single line is centred')
})

test('stack with grow: a short list fills the frame height (92 percent), a line never takes another row, and the width still limits', () => {
  const lines = ['Three tries', 'Two failed', 'One worked']
  const boxes = stack(lines, { w: 1520, grow: true })
  const span = boxes[2].y + boxes[2].h - boxes[0].y
  assert.ok(span >= 0.85 * 1080 && span <= 0.92 * 1080 + 1, `spans ${span}`)
  assert.ok(boxes[0].y >= FILL_MARGIN - 1 && boxes[2].y + boxes[2].h <= 1080 - FILL_MARGIN + 1)
  assert.ok(boxes.every(b => b.rows === 1))
  assert.ok(boxes[0].size > stack(lines, { w: 1520 })[0].size)
  const wide = stack(['a line that is long enough to be limited by the width of the box long'], { w: 1520, grow: true })[0]
  assert.ok(wide.rows <= 2, 'the width limits it, not the height')
  assert.equal(FILL, 0.92)
})

test('stack: fewer lines are set bigger', () => {
  assert.ok(stack(['a', 'b'], {})[0].size > stack(['a', 'b', 'c', 'd', 'e'], {})[0].size)
})

test('a mono face is wider than a sans one', () => {
  assert.ok(RATIO.mono > RATIO.sans)
  const t = 'the quick brown fox jumps over the lazy dog and keeps running'
  assert.ok(rowsOf(t, 60, 800, RATIO.mono) >= rowsOf(t, 60, 800, RATIO.sans))
})

// ---- quote

test('markedWords: a phrase lights every place it occurs, ignoring case and punctuation', () => {
  const words = 'The fix works. It works because the loop ends.'.split(' ')
  assert.deepEqual([...markedWords(words, ['works'])].sort((a, b) => a - b), [2, 4])
  assert.deepEqual([...markedWords(words, ['the loop ends'])].sort((a, b) => a - b), [6, 7, 8])
  assert.deepEqual([...markedWords(words, ['IT WORKS'])].sort((a, b) => a - b), [3, 4])
  assert.equal(markedWords(words, ['nothing here']).size, 0)
  assert.equal(markedWords(words, []).size, 0)
  assert.equal(markedWords(words, ['']).size, 0)
})

test('words come in at a steady pace: the first at the start, all by the last word time', () => {
  const o = { start: 0.4, wps: 5, total: 10 }
  assert.equal(wordsShown(0, o), 0)
  assert.equal(wordsShown(0.4, o), 1)
  assert.equal(wordsShown(0.65, o), 2)
  assert.equal(wordsShown(99, o), 10)
  assert.equal(wordsShown(doneAt(10, { start: 0.4, wps: 5 }), o), 10)
  assert.ok(wordsShown(doneAt(10, { start: 0.4, wps: 5 }) - 0.05, o) < 10)
})

// ---- notes

test('pieces: a lit phrase and covered words are split out, covering wins, matching ignores case', () => {
  assert.deepEqual(pieces('write one test now', 'one test', []), [
    { text: 'write ', covered: false, lit: false },
    { text: 'one test', covered: false, lit: true },
    { text: ' now', covered: false, lit: false },
  ])
  assert.deepEqual(pieces('keep the Secret out', '', ['secret']).map((p) => [p.text, p.covered]), [['keep the ', false], ['Secret', true], [' out', false]])
  const both = pieces('the secret plan', 'secret plan', ['secret'])
  assert.ok(both.every((p) => !p.lit), 'a covered word is never lit')
  assert.ok(both.some((p) => p.covered))
  assert.deepEqual(pieces('plain', '', []), [{ text: 'plain', covered: false, lit: false }])
  assert.deepEqual(pieces('a (b) c', 'a (b)', []).map((p) => p.text), ['a (b)', ' c'], 'regex characters in a phrase are plain text')
})

test('sheetRows: a sheet holds a number of rows, wrapped lines count, and one sheet is bigger than two', () => {
  assert.ok(sheetSize(1).w > sheetSize(2).w)
  const few = sheetRows(['a', 'b', 'c'], 2)
  assert.equal(few.rows, 3)
  assert.ok(few.room >= 10)
  const wrapped = sheetRows(['word '.repeat(60)], 2)
  assert.ok(wrapped.rows > 1)
  assert.ok(sheetRows(Array(30).fill('line'), 2).rows > sheetRows(Array(30).fill('line'), 2).room)
})

test('two sheets sit inside the frame, apart from each other and from the edges', () => {
  const S = sheetSize(2)
  const leftEdge = 960 - 60 - S.w
  const rightEdge = 960 + 60 + S.w
  assert.ok(leftEdge >= 96 && 1920 - rightEdge >= 96, 'at least 5 percent of the width from each edge')
  assert.ok(S.h <= 1080 * FILL && S.h + 24 >= 1080 * 0.85, 'a sheet fills the frame height (full height, no caption reserve)')
  assert.ok(sheetSize(1).h <= 1080 * FILL && sheetSize(1).h + 24 >= 1080 * 0.85)
})

// ---- deck

test('the deck starts with nothing in front, then each transition brings the next card forward', () => {
  const ends = [4, 8, 11, 14]
  assert.equal(deckProgress(0, ends), -1)
  assert.ok(Math.abs(deckProgress(5, ends) - 0) < 1e-9)
  assert.ok(Math.abs(deckProgress(9, ends) - 1) < 1e-9)
  assert.ok(Math.abs(deckProgress(15, ends) - 3) < 1e-9)
  const mid = deckProgress(7.8, ends)
  assert.ok(mid > 0 && mid < 1, 'part way through the second transition')
})

test('the stack behind the front card shrinks: 3 behind for the first of four, none for the last', () => {
  assert.deepEqual([0, 1, 2, 3].map((p) => deckBehind(p, 4)), [3, 2, 1, 0])
})

test('the front card is tilted a little, a card that left slid off to the left, and every card is opaque', () => {
  const front = deckPose(0)
  assert.equal(front.rot, -1)
  assert.equal(front.x, 0)
  assert.ok(deckPose(-0.5).x < 0 && deckPose(-0.5).rot < -1)
  for (const pos of [-1, -0.5, 0, 0.5, 1, 2, 3, 3.5, 4]) {
    assert.equal(deckPose(pos).opacity, 1, `opaque at ${pos}`)
    assert.equal(deckPose(pos).content, 1, `content at ${pos}`)
  }
  assert.ok(CARD.left + CARD.w + deckPose(-1).x < 0, 'a card that has slid out is off the 1920 wide frame')
  assert.equal(deckPose(4).x, deckPose(3).x, 'the last stack slot sits exactly behind the one in front of it')
})

test('the deck stays inside the frame with its margins, tilt and stack offsets included', () => {
  for (const pos of [0, 1, 2, 3, 4]) {
    const p = deckPose(pos)
    const cx = CARD.left + CARD.w / 2 + p.x
    const cy = CARD.top + CARD.h / 2 + p.y
    const r = (p.rot * Math.PI) / 180
    const halfW = (Math.abs(Math.cos(r)) * CARD.w + Math.abs(Math.sin(r)) * CARD.h) / 2
    const halfH = (Math.abs(Math.sin(r)) * CARD.w + Math.abs(Math.cos(r)) * CARD.h) / 2
    assert.ok(cx - halfW >= 96 && cx + halfW <= 1920 - 96, `x at ${pos}`)
    assert.ok(cy - halfH >= 24 && cy + halfH <= 1080 - 24, `y at ${pos}`)
  }
})

// ---- loop

test('the loop path closes on itself, wobbles a little and gives its exact length', () => {
  const a = loopPath(100, 100, 400, 100, 12, 0.012, -2.2)
  assert.match(a.d, /^M[\d. ]+L/)
  assert.ok(a.len > 2 * (400 + 100), 'longer than the box outline is wide')
  const b = loopPath(100, 100, 400, 100, 16, 0.018, -2.0)
  assert.notEqual(a.d, b.d)
  // every point is outside the box, a little
  for (const m of a.d.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)) {
    const x = Number(m[1])
    const y = Number(m[2])
    assert.ok(x > 60 && x < 540 && y > 60 && y < 240)
  }
})

// ---- prop checks

// the shape checks every scene starts from, run through the scene's own check list with the look the renderer adds
const problems = (comp, props, opts) => sceneProblems(comp, sceneProps(props ?? {}, { seconds: 4 }), opts)
const ok = { image: 'file:~/a.png' }
test('prop checks: a good shot has no problems, and a scene that is not listed is not checked', () => {
  assert.deepEqual(problems('Picture', ok), [])
  assert.deepEqual(sceneProblems('Whatever', null), [])
  assert.deepEqual(CHECKED_HF_SCENES.sort(), ['Bars', 'Card', 'Deck', 'Doodle', 'Dot', 'Focus', 'IntoTheScreen', 'Lines', 'MinuteGrid', 'Mug', 'Notes', 'Picture', 'Quote', 'Short', 'Stack', 'StandIn', 'StarterDepth', 'StarterLight', 'StarterShader', 'TestCard'])
})

test('prop checks: Picture', () => {
  assert.match(problems('Picture', {})[0], /Picture: needs image/)
  assert.match(problems('Picture', { ...ok, fit: 'stretch' })[0], /fit is/)
  assert.match(problems('Picture', { ...ok, push: 0.5 })[0], /push/)
  assert.match(problems('Picture', { ...ok, loop: { x: 0.5, y: 0.1, w: 0.2, h: 0.2 } })[0], /loop needs/)
  assert.match(problems('Picture', { ...ok, loop: { x: 0.9, y: 0.1, w: 0.2, h: 0.2, at: 1 } })[0], /inside the frame/)
  assert.deepEqual(problems('Picture', { ...ok, push: 0.05, fit: 'contain', loop: { x: 0.1, y: 0.1, w: 0.2, h: 0.2, at: 1 } }), [])
})

test('prop checks: Doodle', () => {
  const pop = { image: 'file:~/a.png', at: 0.3, hold: 2, x: 0.5, y: 0.5, h: 0.4, tilt: -3 }
  assert.deepEqual(problems('Doodle', { pop }), [])
  assert.match(problems('Doodle', {})[0], /needs pop/)
  assert.deepEqual(problems('Doodle', { pop: { ...pop, hold: undefined } }), [], 'no hold: the card leaves as the shot ends')
  assert.match(problems('Doodle', { pop: { ...pop, hold: 'long' } })[0], /pop\.hold/)
  assert.match(problems('Doodle', { pop: { ...pop, x: 3 } })[0], /pop\.x/)
  assert.match(problems('Doodle', { pop: { ...pop, h: 1.4 } })[0], /pop\.h/)
})

test('prop checks: Lines', () => {
  assert.deepEqual(problems('Lines', { lines: [{ text: 'a' }, { text: 'b', at: 1 }] }), [])
  assert.match(problems('Lines', { lines: [] })[0], /1 to 6 lines/)
  assert.match(problems('Lines', { lines: Array(7).fill({ text: 'x' }) })[0], /1 to 6 lines/)
  assert.match(problems('Lines', { lines: [{ text: '' }] })[0], /lines\[0\] needs text/)
  assert.match(problems('Lines', { lines: [{ text: 'a', at: 'soon' }] })[0], /at must be a number/)
})

test('prop checks: a Quote needs its text, who and source, and a highlight must be in the text', () => {
  const q = { text: 'The loop ends here.', who: 'Agent', source: 'log, line 4' }
  assert.deepEqual(problems('Quote', q), [])
  assert.deepEqual(problems('Quote', { ...q, highlight: ['loop ends'] }), [])
  assert.match(problems('Quote', { ...q, source: undefined })[0], /needs source/)
  assert.match(problems('Quote', { ...q, source: '  ' })[0], /needs source/)
  assert.match(problems('Quote', { ...q, who: '' })[0], /needs who/)
  assert.equal(problems('Quote', {}).length, 3)
  assert.match(problems('Quote', { ...q, highlight: ['not there'] })[0], /highlight "not there" is not in the text/)
})

test('prop checks: Deck', () => {
  const card = (t, extra) => ({ title: t, image: 'file:~/a.png', ...extra })
  assert.deepEqual(problems('Deck', { cards: [card('a'), card('b', { at: 2 }), card('c', { at: 4 })] }), [])
  assert.match(problems('Deck', { cards: [card('a')] })[0], /2 to 8 cards/)
  assert.match(problems('Deck', { cards: [card('a'), { title: 'b' }] })[0], /cards\[1\] needs image or video/)
  assert.match(problems('Deck', { cards: [card('a'), { image: 'x' }] })[0], /cards\[1\] needs title/)
  assert.match(problems('Deck', { cards: [card('a'), card('b', { at: 4 }), card('c', { at: 2 })] }).join(), /must rise/)
})

test('prop checks: Notes', () => {
  const page = { lines: ['a line', 'another'], glow: 'another' }
  assert.deepEqual(problems('Notes', { pages: [page] }), [])
  assert.deepEqual(problems('Notes', { pages: [{ ...page, from: 'left' }, { lines: ['x'], from: 'right' }], cover: ['secret'] }), [])
  assert.match(problems('Notes', { pages: [] })[0], /1 or 2 pages/)
  assert.match(problems('Notes', { pages: [{ lines: [] }] })[0], /needs lines/)
  assert.match(problems('Notes', { pages: [{ ...page, glow: 'missing' }] })[0], /glow "missing" is not in its lines/)
  assert.match(problems('Notes', { pages: [{ lines: Array(40).fill('line') }] })[0], /cut lines/)
  assert.match(problems('Notes', { pages: [{ ...page, from: 'left' }, { ...page, from: 'left' }] }).join(), /different sides/)
})

test('Doodle exit: with a hold it starts at + hold; without one it ends with the shot, so the stage is never left empty', async () => {
  const { exitStart } = await import('../lib/popMotion.mjs')
  assert.equal(exitStart({ at: 0.3, hold: 2.2 }, 4, 0.44), 2.5)
  assert.ok(Math.abs(exitStart({ at: 0.3 }, 4, 0.44) - 3.56) < 1e-9)
  assert.ok(Math.abs(exitStart({ at: 0.3 }, 7, 0.44) - 6.56) < 1e-9, 'a longer shot, a later exit')
  assert.equal(exitStart({ at: 0.3 }, 0.5, 0.44), 0.8, 'a very short shot keeps the card up half a second first')
})
