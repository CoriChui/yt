// The Bars shot on HyperFrames: its prop checks, the shared scale, the grow and the times the page plays, and its page.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build, barsLayout, deviceItems, itemTimes, tonesOf, valueText } from '../hf/Bars/scene.mjs'
import { hfItemTimes } from '../lib/hf-times.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { sceneProps } from './helpers/reveal-parity.mjs'

const ROWS = [
  { label: 'Remotion', tone: 'tool-a', values: [34, 8.74] },
  { label: 'HyperFrames', tone: 'tool-b', values: [96.1, 15.86] },
  { label: 'Motion Canvas', tone: 'tool-c', values: [107.9, 10.77] },
  { label: 'Plain', tone: 'tool-d', values: [46.2, 9.15] },
]
const COLUMNS = [{ max: 110, unit: 'min' }, { max: 36, prefix: '$' }]
const base = { heading: 'round 1: failed runs not counted', columns: COLUMNS, rows: ROWS }
// a theme that adds one colour per tool, as a video's own look would
const withTools = props => ({ ...props, theme: { ...props.theme, colors: { ...props.theme.colors, 'tool-a': '#336699', 'tool-b': '#996633', 'tool-c': '#669933', 'tool-d': '#993366' } } })
const full = (props = base, o = { seconds: 4 }) => withTools(sceneProps(props, o))
const ctxOf = p => ({ width: p.format.width, height: p.format.height, fps: p.format.fps, seconds: p.seconds, look: p.theme })
const html = async p => (await build(p, ctxOf(p))).files['index.html']
const problems = (props, o) => sceneProblems('Bars', full(props, o))

test('a good Bars shot has no problems, and Bars is a checked scene', () => {
  assert.deepEqual(problems(base), [])
})

test('the prop checks name what is wrong', () => {
  assert.deepEqual(problems({}), ['Bars: needs 1 to 2 columns: [{ max, unit?, prefix?, digits? }]', 'Bars: needs 1 to 6 rows: [{ label, values, tone?, at? }]'])
  assert.match(problems({ ...base, columns: [{ unit: 'min' }, COLUMNS[1]] })[0], /columns\[0\]\.max is the shared scale/)
  assert.match(problems({ ...base, columns: [...COLUMNS, ...COLUMNS] })[0], /needs 1 to 2 columns/)
  assert.match(problems({ ...base, rows: [] })[0], /needs 1 to 6 rows/)
  assert.match(problems({ ...base, rows: [{ values: [1, 2] }] })[0], /rows\[0\] needs label/)
  assert.match(problems({ ...base, rows: [{ label: 'a', values: [1] }] })[0], /rows\[0\]\.values is one number/)
  assert.match(problems({ ...base, rows: [{ label: 'a', values: [1, -2] }] })[0], /rows\[0\]\.values is one number/)
  assert.match(problems({ ...base, rows: [{ label: 'a', tone: 'red', values: [1, 2] }] })[0], /rows\[0\]\.tone is one of .*tool-a/)
  assert.match(problems({ ...base, rows: [{ label: 'a', at: 'soon', values: [1, 2] }] })[0], /rows\[0\]\.at must be a number/)
  assert.deepEqual(problems({ ...base, rows: Array.from({ length: 7 }, (_, i) => ({ label: `r${i}`, values: [1, 1] })) }), ['Bars: needs 1 to 6 rows: [{ label, values, tone?, at? }]'])
})

test('a value over its column max is refused, because the scale is shared', () => {
  const bad = problems({ ...base, rows: [{ label: 'a', values: [120, 2] }] })
  assert.equal(bad.length, 1)
  assert.match(bad[0], /rows\[0\]\.values\[0\] is 120, over the column's max 110/)
})

test('a heading that does not fit one row, a missing glyph and a column with no room are refused', () => {
  assert.match(problems({ ...base, heading: 'x'.repeat(200) })[0], /heading is 200 characters/)
  assert.match(problems({ ...base, rows: [{ label: 'a rocket 🚀', values: [1, 2] }] })[0], /does not draw/)
  const wide = problems({ ...base, rows: [{ label: 'a very very long label that eats the card whole and then some more of it', values: [1, 2] }] })
  assert.match(wide.join(' '), /room for a bar of .* px at most/)
})

test('tones are the theme colours, so a video that adds colours can use them', () => {
  assert.ok(tonesOf(full().theme).includes('tool-a'))
  assert.ok(tonesOf(full().theme).includes('accent'))
  assert.deepEqual(tonesOf(undefined), [])
})

test('values read as prefix, number at the column digits, then unit', () => {
  assert.equal(valueText(34, { unit: 'min' }), '34 min')
  assert.equal(valueText(8.74, { prefix: '$' }), '$9')
  assert.equal(valueText(8.74, { prefix: '$', digits: 2 }), '$8.74')
})

test('rows start one sibling stagger apart (0.33 s) from 0.25 s, or at their own at', () => {
  const p = full()
  const t = itemTimes(p, p.tokens)
  assert.deepEqual(t.map(x => Math.round(x * 100) / 100), [0.25, 0.58, 0.91, 1.24])
  assert.equal(itemTimes({ rows: [{ at: 2 }, {}] }, p.tokens)[0], 2)
  assert.deepEqual(hfItemTimes('Bars', p, p.tokens).times, t, 'QA reads the same times')
  // each value lands 0.6 s after its row starts
  const d = deviceItems(p, p.tokens)
  assert.equal(d.length, 8)
  assert.deepEqual(d.slice(0, 2).map(x => [x.text, x.at, x.group]), [['34 min', 0.85, 'rows[0].values'], ['$9', 0.85, 'rows[0].values']])
})

test('the layout: every row inside the card, bars never past their room, labels and values on one row', () => {
  const p = full()
  const L = barsLayout(p, p.theme)
  assert.equal(L.rows.length, 4)
  assert.ok(L.rows[0].y >= L.card.y && L.rows[3].y + L.rowH <= L.card.y + L.card.h)
  assert.ok(L.size <= 40 && L.barH <= 66)
  L.cols.forEach(c => assert.ok(c.barMax >= 120 && c.x + c.barMax + c.room <= L.card.x + L.card.w, 'a full bar and its value stay in the card'))
  assert.ok(L.cols[1].x > L.cols[0].x + L.cols[0].barMax)
})

test('the page: bars grow from 0 on the ease-out over 0.6 s, lengths on one shared scale, values appear as bars land', async () => {
  const p = full()
  const page = await html(p)
  const L = barsLayout(p, p.theme)
  const grows = [...page.matchAll(/class="bar" data-tween="([^"]+)"/g)].map(m => JSON.parse(m[1].replace(/&quot;/g, '"'))[0])
  assert.equal(grows.length, 8)
  for (const g of grows) {
    assert.equal(g.dur, 0.6)
    assert.equal(g.ease, 'reveal')
    assert.deepEqual(g.from, { width: 0 })
  }
  // minutes: 107.9 of 110 is the longest; length is value / max of the column times the column's room
  assert.equal(grows[0].to.width, Math.round((34 / 110) * L.cols[0].barMax))
  assert.equal(grows[4].to.width, Math.round((107.9 / 110) * L.cols[0].barMax))
  assert.equal(grows[1].to.width, Math.round((8.74 / 36) * L.cols[1].barMax))
  assert.deepEqual(grows.filter((_, i) => i % 2 === 0).map(g => g.at), [0.25, 0.58, 0.91, 1.24])
  const fades = [...page.matchAll(/data-fade-at="([^"]+)"/g)].map(m => Number(m[1]))
  assert.deepEqual(fades.slice(0, 2), [0.85, 0.85], 'the value shows when its bar has landed')
  assert.ok(page.includes('var(--c-tool-a)') && page.includes('var(--c-tool-d)'), 'colours are look variables')
  assert.ok(['round', 'failed', 'counted'].every(w => page.includes(`>${w}</span>`)), 'the heading words are on the page')
  assert.match(page, /opacity:0\.55/, 'the second column is the row colour, dimmed')
  // a hold stays still: nothing after the last bar lands moves
  assert.ok(!/data-tween="[^"]*rotation/.test(page))
})

test('two cards given the same columns draw the same value at the same length', async () => {
  const a = full({ ...base, rows: [{ label: 'One', tone: 'tool-a', values: [55, 18] }] })
  const b = full({ ...base, rows: [{ label: 'One', tone: 'tool-a', values: [55, 18] }, { label: 'Two', tone: 'tool-b', values: [11, 2] }] })
  const w = async p => JSON.parse([...(await html(p)).matchAll(/class="bar" data-tween="([^"]+)"/g)][0][1].replace(/&quot;/g, '"'))[0].to.width
  assert.equal(await w(a), await w(b))
})

test('a tone that is not a theme colour stops the build with the list', async () => {
  const p = full({ ...base, rows: [{ label: 'a', tone: 'red', values: [1, 2] }] })
  await assert.rejects(build(p, ctxOf(p)), /Bars: rows\[0\]\.tone "red" is one of/)
})
