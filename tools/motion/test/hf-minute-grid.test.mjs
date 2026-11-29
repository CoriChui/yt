// The MinuteGrid shot on HyperFrames: its prop checks, the pack row (one bar a row on one shared scale, "+N min" past the fastest), the race and the times the page plays, and its page.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { END_HOLD, TEXT_PX, build, deviceItems, itemTimes, minuteGridLayout, plusOf, racePlan, revealTimeAt } from '../hf/MinuteGrid/scene.mjs'
import { tweenStyleWarnings } from '../lib/tween-style.mjs'
import { hfItemTimes } from '../lib/hf-times.mjs'
import { headingLayout } from '../lib/heading.mjs'
import { colourLiterals } from '../lib/palette.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { sceneProps } from './helpers/reveal-parity.mjs'
import fs from 'node:fs'

const ROWS = [
  { label: 'Remotion', minutes: 34.0, tokens: 8.1, frame: 'frame:~/a.mp4@1' },
  { label: 'Plain Claude', minutes: 46.2, tokens: 4.0, frame: 'frame:~/b.mp4@1' },
  { label: 'HyperFrames', minutes: 96.1, tokens: 26.9, note: 'incl. failed runs', frame: 'frame:~/c.mp4@1' },
  { label: 'Motion Canvas', minutes: 107.9, tokens: 11.4, note: 'incl. failed runs', frame: 'frame:~/d.mp4@1' },
]
const base = { heading: 'Round 1: failed runs not counted', rows: ROWS }
const full = (props = base, o = { seconds: 5 }) => sceneProps(props, o)
const media = Object.fromEntries(ROWS.map(r => [r.frame, '/x']))
const ctxOf = p => ({ width: p.format.width, height: p.format.height, fps: p.format.fps, seconds: p.seconds, look: p.theme, media })
const html = async p => (await build(p, ctxOf(p))).files['index.html']
const problems = (props, o) => sceneProblems('MinuteGrid', full(props, o))
const tweensOf = page => [...page.matchAll(/data-tween="([^"]+)"/g)].map(m => JSON.parse(m[1].replace(/&quot;/g, '"'))[0])

test('a good MinuteGrid shot has no problems, and MinuteGrid is a checked scene', () => {
  assert.deepEqual(problems(base), [])
})

test('the prop checks name what is wrong, one sentence a missing prop', () => {
  assert.deepEqual(problems({}), ['MinuteGrid: needs 1 to 5 rows: [{ label, minutes, tokens?, note?, frame, at? }]'])
  assert.match(problems({ ...base, rows: [] })[0], /needs 1 to 5 rows/)
  assert.match(problems({ ...base, rows: Array.from({ length: 6 }, () => ROWS[0]) })[0], /needs 1 to 5 rows/)
  assert.deepEqual(problems({ ...base, rows: [{ minutes: 5, frame: 'file:~/a.png' }] }), ['MinuteGrid: rows[0] needs label'])
  assert.match(problems({ ...base, rows: [{ label: 'a', frame: 'file:~/a.png' }] })[0], /rows\[0\]\.minutes is a number of minutes/)
  assert.match(problems({ ...base, rows: [{ label: 'a', minutes: 181, frame: 'file:~/a.png' }] })[0], /rows\[0\]\.minutes is a number of minutes, 0.5 to 180/)
  assert.match(problems({ ...base, rows: [{ label: 'a', minutes: 5 }] })[0], /rows\[0\] needs frame/)
  assert.match(problems({ ...base, rows: [{ label: 'a', minutes: 5, frame: 'file:~/a.png', tokens: 'many' }] })[0], /rows\[0\]\.tokens is millions of tokens/)
  assert.match(problems({ ...base, rows: [{ label: 'a', minutes: 5, frame: 'file:~/a.png', note: 3 }] })[0], /rows\[0\]\.note is text/)
  assert.match(problems({ ...base, rows: [{ label: 'a', minutes: 5, frame: 'file:~/a.png', at: 'soon' }] })[0], /rows\[0\]\.at must be a number/)
})

test('a long heading, a missing glyph, a text line too wide and a shot too short are refused', () => {
  assert.match(problems({ ...base, heading: 'x'.repeat(200) })[0], /heading is 200 characters/)
  assert.match(problems({ ...base, rows: [{ ...ROWS[0], label: 'a rocket 🚀' }] })[0], /does not draw/)
  assert.match(problems({ ...base, rows: [{ ...ROWS[2], label: 'a very very long label that eats the whole line' }] })[0], /rows\[0\] needs \d+ px/)
  assert.match(problems(base, { seconds: 2 }).join(' '), /seconds is 2 and the race needs/)
})

test('"+N" is each row\'s rounded minutes less the fastest row\'s, and the fastest row has none, wherever it sits', () => {
  assert.deepEqual(plusOf(ROWS), [null, 12, 62, 74])
  assert.deepEqual(plusOf([ROWS[3], ROWS[0], ROWS[1]]), [74, null, 12])
  assert.deepEqual(plusOf([{ minutes: 20.2 }, { minutes: 20.4 }, { minutes: 21 }]), [null, null, 1], 'a row that rounds to the fastest gets no label')
})

test('rows start one sibling stagger apart (0.33 s) from 0.25 s, or at their own at, and QA reads the same times', () => {
  const p = full()
  const t = itemTimes(p, p.tokens)
  assert.deepEqual(t.map(x => Math.round(x * 100) / 100), [0.25, 0.58, 0.91, 1.24])
  assert.equal(itemTimes({ rows: [{ at: 2 }, {}] }, p.tokens)[0], 2)
  assert.deepEqual(hfItemTimes('MinuteGrid', p, p.tokens).times, t)
  const d = deviceItems(p, p.tokens)
  assert.equal(d.length, 4 + 4 + 3, 'a figure and a tokens line a row, and a "+N min" on every row but the fastest')
  assert.deepEqual(d.slice(0, 2).map(x => [x.text, x.group]), [['34 min', 'rows[0]'], ['8.1M tokens', 'rows[0]']])
  assert.ok(d.some(x => x.text === '+12 min' && x.group === 'rows[1]'))
  assert.ok(!d.some(x => x.group === 'rows[0]' && x.text.startsWith('+')))
})

test('one line a row at any minutes up to 180, all on one shared scale that keeps the slowest bar and its label inside the margin', () => {
  for (const minutes of [[0.5, 1], [34, 46.2, 96.1, 107.9], [5, 59, 61, 120, 180]]) {
    const rows = minutes.map((m, i) => ({ ...ROWS[i % 4], minutes: m }))
    const L = minuteGridLayout({ ...base, rows })
    assert.ok(L.fits)
    assert.equal(new Set(L.rows.map(r => r.barY - r.y)).size, 1, 'every row has its one bar at the same place under its top')
    L.rows.forEach((g, i) => {
      assert.ok(Math.abs(g.len - rows[i].minutes * L.px) < 0.01, 'a bar is its minutes on the shared scale')
      assert.ok(L.barX + g.len <= 1800, 'the bar stays inside the right margin')
      assert.ok(Math.abs(g.winLen - Math.min(...minutes) * L.px) < 0.01, 'the ink part ends on the fastest row\'s minutes')
    })
  }
  const L = minuteGridLayout(full())
  const slow = L.barX + L.rows[3].len
  assert.ok(slow > 1500 && slow < 1700, `the slowest bar ends ${slow}, leaving room for "+74 min" and no more`)
  assert.ok(L.rows[0].y >= L.area.y0 && L.rows[3].y + L.rows[3].h <= L.area.y1)
  assert.ok(L.axis, 'the axis shows when a run passes the hour')
  const five = minuteGridLayout({ ...base, rows: [...ROWS, ROWS[0]] })
  assert.ok(five.fits && five.thumbH <= 157)
})

test('the race: one front, every bar to the finish line together, the winner lands first, the rest by their minutes, all landed before END_HOLD', () => {
  const p = full()
  const plan = racePlan(p, p.tokens)
  assert.equal(plan.leg, 0.6)
  assert.equal(plan.label, 0.45)
  assert.ok(plan.raceAt > 1.24, 'the race starts once every row is in')
  assert.equal(plan.rows[0].end, plan.winAt)
  assert.equal(plan.rows[0].labelEnd, plan.winAt, 'the fastest row has no label to wait for')
  const ends = plan.rows.map(r => r.end)
  assert.deepEqual([...ends].sort((a, b) => a - b), ends, 'a longer run lands later')
  assert.ok(Math.abs(plan.rows[3].end - (plan.runAt + plan.leg)) < 0.002, 'the slowest bar lands as the front stops')
  plan.rows.forEach(r => assert.ok(r.labelEnd <= p.seconds - END_HOLD, `${r.labelEnd} is in the last ${END_HOLD} s`))
  assert.deepEqual(racePlan({ ...p, motionStyle: { ease: 'reveal', durations: [0.55, 0.45, 0.6] } }, p.tokens).leg, 0.6)
  assert.ok(Math.abs(revealTimeAt(0.5) - 0.13) < 0.05 && revealTimeAt(0) === 0 && revealTimeAt(1) === 1)
})

test('the page: two windows open behind the one front on the kit ease, ink to the finish line and the accent past it, a notch an hour, "+N" at the bar end', async () => {
  const p = full()
  const page = await html(p)
  const plan = racePlan(p, p.tokens)
  const L = minuteGridLayout(p)
  const tw = tweensOf(page)
  const windows = tw.filter(t => t.from?.width === 0)
  assert.equal(windows.length, 2)
  assert.deepEqual(windows.map(t => [t.at, t.dur, t.ease]), [[plan.raceAt, 0.6, 'reveal'], [plan.runAt, 0.6, 'reveal']])
  assert.ok(Math.abs(windows[0].to.width - L.rows[0].winLen) < 0.01 && Math.abs(windows[0].to.width + windows[1].to.width - L.rows[3].len) < 0.01)
  const labels = tw.filter(t => t.from?.x !== undefined)
  assert.equal(labels.length, 3)
  labels.forEach((t, k) => assert.deepEqual([t.at, t.dur, t.ease], [plan.rows[k + 1].end, 0.45, 'reveal']))
  assert.deepEqual(tweenStyleWarnings(page, { ease: 'reveal', durations: [0.45, 0.55, 0.6], tolerance: 0.05 }), [], 'the video\'s one ease and durations')
  for (const w of ['+12', '+62', '+74']) assert.ok(page.includes(`>${w}<span`), w)
  assert.ok(!page.includes('>+0<'))
  assert.ok(page.includes('background:var(--c-accent)'), 'the part past the finish line is the accent colour')
  assert.ok(!page.includes('background:var(--c-panel-hi)'), 'no square grid any more')
  assert.ok(page.includes('>0</div>') && page.includes('>60</div>'), 'the axis under the last row')
  assert.ok(!page.includes('>120</div>'), 'no hour mark past the slowest run')
  // bars over the hour are cut there: Plain Claude (46) is one ink and one accent piece, HyperFrames (96) has its accent cut in two
  const pieces = [...page.matchAll(/height:16px;border-radius:[^;]+;background:var\(--c-(ink|accent)\)/g)].map(m => m[1])
  assert.deepEqual(pieces, ['ink', 'ink', 'ink', 'ink', 'accent', 'accent', 'accent', 'accent', 'accent'])
  assert.ok(page.includes(`data-fade-at="${plan.rows[0].end}"`), 'the winner\'s figure shows when the front reaches the line')
  assert.ok(page.includes(`data-fade-at="${plan.rows[3].end}"`), 'the slowest figure shows when its bar ends')
  for (const w of ['34', '8.1M tokens', 'Plain Claude', 'incl. failed runs']) assert.ok(page.includes(w), w)
  assert.equal((page.match(/incl\. failed runs/g) ?? []).length, 2)
  assert.ok(['Round', 'failed', 'counted'].every(w => page.includes(`>${w}</span>`) || page.includes(`>${w}:</span>`)), 'the heading words are on the page')
  assert.equal((page.match(/<img src="\.\/frame:/g) ?? []).length, 4, 'a picture a row')
  assert.ok(!/data-tween="[^"]*rotation/.test(page), 'a hold stays still')
})

test("the small text (tokens, note, '+N min', the axis) is drawn at 30 px or more, up from the old card's 22 px note and 20 px marks", () => {
  for (const k of ['tokens', 'note', 'plus', 'plusUnit', 'axis', 'unit']) assert.ok(TEXT_PX[k] >= 30, `${k} is ${TEXT_PX[k]} px`)
})

test('a row with no tokens and no note draws neither, and the note alone still lands with the figure', async () => {
  const p = full({ ...base, rows: [{ label: 'One', minutes: 20, frame: ROWS[0].frame }, { label: 'Two', minutes: 30, note: 'only note', frame: ROWS[1].frame }] })
  const page = await html(p)
  assert.ok(!page.includes('M tokens'))
  assert.ok(page.includes('only note'))
})

test('a picture the shot does not carry stops the build with a sentence', async () => {
  const p = full()
  await assert.rejects(build(p, { ...ctxOf(p), media: {} }), /MinuteGrid: rows\[0\]\.frame "frame:~\/a\.mp4@1" is not a picture the shot carries/)
})

test('the heading box is exposed to the heading-overlap rule, and the scene takes every colour from the look', () => {
  const h = headingLayout('MinuteGrid', base)
  assert.ok(h.heading && h.boxes.length === 1 && h.boxes[0].y0 > h.heading.y1)
  const src = fs.readFileSync(new URL('../hf/MinuteGrid/scene.mjs', import.meta.url), 'utf8')
  assert.deepEqual(colourLiterals(src), [])
})
