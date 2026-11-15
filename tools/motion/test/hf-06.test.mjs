// Card, Lines and Quote on the 06 Test run stage: the look as shotProps hands it to a HyperFrames kit shot, Martian Mono at
// width 112.5%, flat surfaces, accent as a colour only, and the same props, layout rules and reveal times as before.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build as buildCard } from '../hf/Card/scene.mjs'
import { build as buildLines } from '../hf/Lines/scene.mjs'
import { build as buildQuote } from '../hf/Quote/scene.mjs'
import { FACES } from '../hf/_shared/fonts.mjs'
import { fitSize, rowsOf, stack } from '../lib/layout.mjs'
import { shotProps } from '../lib/shots.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const { config } = loadConfig(null)
const SCENES = { Card: buildCard, Lines: buildLines, Quote: buildQuote }
const PROPS = {
  Card: { heading: 'Test run', lines: [{ text: 'All green' }, { text: 'nothing skipped', tone: 'dim' }, { text: 'the point', tone: 'accent' }, { text: 'one failed', tone: 'fail' }] },
  Lines: { heading: 'Test run', lines: [{ text: 'All green' }, { text: 'one failed', tone: 'fail' }, { text: 'two match', tone: 'match' }, { text: 'spent', tone: 'dim' }, { text: 'the point', tone: 'accent' }] },
  Quote: { who: 'the owner', time: '15:04', text: 'It works on the first try and nothing broke', highlight: ['nothing broke'], seconds: 4 },
}

async function page(comp) {
  const shot = { name: 's', composition: comp, engine: 'hyperframes', props: { seconds: 4, ...PROPS[comp] } }
  const p = shotProps({ shots: [shot] }, shot, { config, cut: null })
  const ctx = { width: 1920, height: 1080, fps: 30, seconds: p.seconds, look: p.theme }
  return (await SCENES[comp](p, ctx)).files['index.html']
}

for (const comp of Object.keys(SCENES)) {
  test(`${comp} on the 06 stage: Martian Mono at 112.5%, the 06 colours, and a flat page`, async () => {
    const html = await page(comp)
    assert.ok(html.includes("#root{font-family:'Martian Mono';font-stretch:112.5%}"))
    for (const c of ['--c-ink:#f2f2f2', '--c-panel:#1a1a1a', '--c-muted:#8c8c8c', '--c-dim:#4a4a4a', '--c-accent:#3ad6ff', '--c-match:#00cc66', '--c-fail:#ff3b30', '--h-number:#ffd60a', '--edge:#101010']) assert.ok(html.includes(c), c)
    // the stage is one flat colour: nothing drawn behind or around anything
    assert.ok(html.includes('html,body{margin:0;background:#101010}'))
    for (const bad of ['box-shadow', 'text-shadow', 'id="grain"', 'id="grid"', '--light', '--glow', '--shadow']) assert.ok(!html.includes(bad), bad)
    assert.ok(!/class="[^"]*\b(serif|accent)\b/.test(html), 'no serif face in the default look')
    // type: weights 400, 500 and 700 only
    const weights = new Set([...html.replace(/@font-face\{[^}]*\}/g, '').matchAll(/font-weight:\s*(\d+)/g)].map(m => m[1]))
    for (const w of weights) assert.ok(['400', '500', '700'].includes(w), `weight ${w}`)
    // the card is flat: its fill is the panel colour alone
    for (const m of html.matchAll(/<div class="surface"[^>]*style="([^"]*)"/g)) assert.ok(m[1].includes('background:var(--c-panel)') && !m[1].includes('gradient'), m[1])
  })
}

test('Card and Lines: an accent line is the accent colour in the same face and size as its neighbours', async () => {
  for (const comp of ['Card', 'Lines']) {
    const html = await page(comp)
    const lines = [...html.matchAll(/<div class="line"[^>]*style="([^"]*)"/g)].map(m => m[1])
    const accent = lines.find(l => l.includes('color:var(--c-accent)'))
    assert.ok(accent, `${comp}: an accent line`)
    assert.ok(!accent.includes('font-family') && !accent.includes('font-style'), 'no other face or style')
    assert.ok(accent.includes('font-weight:500'), 'the same weight as the other lines')
    assert.ok(lines.find(l => l.includes('color:var(--c-dim)')), `${comp}: the dim tone is the dim colour`)
    assert.ok(lines.find(l => l.includes('color:var(--c-fail)')), `${comp}: the fail tone is the fail colour`)
  }
})

test('Quote: marked words light in the highlight colour, in the same face, with no serif class', async () => {
  const html = await page('Quote')
  const marked = [...html.matchAll(/<span class="w" data-at="[^"]*" data-lit-at="[^"]*" data-lit="([^"]*)">([^<]*)<\/span>/g)]
  assert.deepEqual(marked.map(m => m[2]), ['nothing', 'broke'])
  assert.ok(marked.every(m => m[1] === '--h-quote'))
  assert.ok(html.includes('--h-quote:#3ad6ff'))
  // the who row is a label: its text is muted, its name 700
  assert.ok(html.includes('color:var(--c-muted)'))
  assert.ok(html.includes('font-weight:700">the owner</span>'))
})

// ---- widths: Martian Mono at 112.5% is 0.75 em a character, much wider than Inter (0.502) ----
const MARTIAN = FACES.find(f => f.family === 'Martian Mono').ratio
const INTER = FACES.find(f => f.family === 'Inter').ratio

/** The rows a browser would break `text` into at `size` in `w`, one real advance (MARTIAN em) a character, a word never split unless it is longer than a row. */
function realRows(text, size, w) {
  const per = Math.floor(w / (size * MARTIAN))
  const rows = []
  let row = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!row) row = word
    else if (row.length + 1 + word.length <= per) row += ` ${word}`
    else { rows.push(row); row = word }
  }
  if (row) rows.push(row)
  return rows
}

test('layout at the Martian Mono ratio: the estimate never promises fewer rows than a real wrap, and no row is wider than its box', () => {
  const texts = ['All green', 'The test ran twice and the cache kept the old frames around', 'one two three four five six seven eight nine ten eleven twelve', 'a']
  for (const w of [1440, 1520, 1500]) {
    for (const text of texts) {
      for (const size of [132, 96, 64, 40]) {
        const est = rowsOf(text, size, w, MARTIAN)
        const real = realRows(text, size, w)
        assert.ok(est >= real.length, `${text.slice(0, 20)} at ${size} in ${w}: ${est} estimated, ${real.length} real`)
        for (const r of real) assert.ok(r.length * size * MARTIAN <= w || !r.includes(' '), `a row "${r}" is wider than ${w}`)
      }
    }
  }
})

test('a line that fitted in Inter shrinks or wraps in Martian Mono by the same rules', () => {
  const text = 'The test ran twice and the cache kept the old frames around'
  const inter = fitSize(text, { w: 1520, h: 300, max: 92, min: 30, lh: 1.25, ratio: INTER })
  const martian = fitSize(text, { w: 1520, h: 300, max: 92, min: 30, lh: 1.25, ratio: MARTIAN })
  assert.ok(martian < inter, `${martian} against ${inter}`)
  const boxes = stack([text, 'short'], { w: 1520, h: 700, margin: 0, grow: true, ratio: MARTIAN })
  assert.ok(boxes[0].rows >= 2 && boxes[0].y + boxes[0].h <= 700)
})
