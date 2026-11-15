// Card, Lines and Quote on the 06 Test run stage: the look as shotProps hands it to a HyperFrames kit shot, Martian Mono at
// width 112.5%, flat surfaces, accent as a colour only, and the same props, layout rules and reveal times as before.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build as buildCard } from '../hf/Card/scene.mjs'
import { build as buildLines } from '../hf/Lines/scene.mjs'
import { build as buildQuote } from '../hf/Quote/scene.mjs'
import { FACES } from '../hf/_shared/fonts.mjs'
import { fitSize, rowsOf, stack } from '../lib/layout.mjs'
import { sceneProblems } from '../lib/props.mjs'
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
    // a Card's secondary line is muted (readable); Lines keeps the dim colour for a dimmed or spent line
    assert.ok(lines.find(l => l.includes(comp === 'Card' ? 'color:var(--c-muted)' : 'color:var(--c-dim)')), `${comp}: the dim tone`)
    assert.ok(lines.find(l => l.includes('color:var(--c-fail)')), `${comp}: the fail tone is the fail colour`)
  }
})

test('Quote: marked words light in the highlight colour, in the same face, with no serif class', async () => {
  const html = await page('Quote')
  const marked = [...html.matchAll(/<span class="w" data-at="[^"]*" data-lit-at="[^"]*" data-lit="([^"]*)">([^<]*)<\/span>/g)]
  assert.deepEqual(marked.map(m => m[2]), ['nothing', 'broke'], 'the phrase words')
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

// ---- Quote on the 06 stage: ink body, and a marked phrase never splits across rows ----
import { markedRuns } from '../lib/quoteMarks.mjs'

async function quotePage(over, look06 = true) {
  const shot = { name: 's', composition: 'Quote', engine: look06 ? 'hyperframes' : 'remotion', props: { seconds: 4, who: 'Agent', text: 'The fix is one line: check the length first.', highlight: ['one line:'], ...over } }
  const p = shotProps({ shots: [shot] }, shot, { config, cut: null })
  return (await buildQuote(p, { width: 1920, height: 1080, fps: 30, seconds: 4, look: p.theme })).files['index.html']
}

test('Quote on the 06 stage: the whole body stays ink, only the marked phrase is the accent, nothing steps back', async () => {
  const html = await quotePage({})
  assert.ok(!html.includes('data-dim-at'), 'no word dims')
  assert.ok(html.includes('color:var(--c-ink);width:1500px'), 'the body is ink')
  assert.match(html, /data-lit="--h-quote"/)
  // the old look keeps dim-and-mark
  assert.ok((await quotePage({}, false)).includes('data-dim-at'))
})

test('markedRuns gives each phrase occurrence as one run of word numbers, and merges only overlapping ones', () => {
  const words = 'The fix is one line: check the line: again'.split(' ')
  assert.deepEqual(markedRuns(words, ['one line:']), [[3, 5]])
  assert.deepEqual(markedRuns(words, ['line:']), [[4, 5], [7, 8]])
  assert.deepEqual(markedRuns(words, ['one line:', 'fix is']), [[1, 3], [3, 5]], 'next to each other stay two runs')
  assert.deepEqual(markedRuns(words, ['one line:', 'line: check']), [[3, 6]], 'overlapping runs merge')
  assert.deepEqual(markedRuns(words, []), [])
})

test('Quote: a marked phrase is one nowrap unit, and the layout counts it as one unbreakable piece', async () => {
  const html = await quotePage({})
  const m = html.match(/<span class="phrase" style="white-space:nowrap">((?:(?!<\/span><\/span>)[\s\S])*?)<\/span><\/span>/)
  assert.ok(m, 'a phrase wrapper')
  assert.deepEqual([...(m[1] + '</span>').matchAll(/>([^<]+)<\/span>/g)].map(x => x[1]), ['one', 'line:'])
  // a one-word phrase needs no wrapper
  assert.ok(!(await quotePage({ highlight: ['fix'] })).includes('class="phrase"'))
})

test('Quote: no row of the real wrap breaks a marked phrase, whatever the size the fit picks', async () => {
  const cases = [
    { text: 'The fix is one line: check the length first.', highlight: ['one line:'] },
    { text: 'It passed on the first try and nothing broke at all today', highlight: ['nothing broke at all'] },
    { text: 'Short one', highlight: ['Short one'] },
  ]
  for (const c of cases) {
    const html = await quotePage(c)
    const size = Number(html.match(/class="words"[^>]*font-size:(\d+)px/)[1])
    const words = c.text.split(/\s+/)
    const runs = markedRuns(words, c.highlight)
    // the real wrap at one advance a character: greedy rows where a run moves whole
    const per = Math.floor(1500 / (size * MARTIAN))
    const rows = []
    let row = []
    const units = []
    for (let i = 0; i < words.length;) {
      const run = runs.find(r => r[0] === i)
      const to = run ? run[1] : i + 1
      units.push(words.slice(i, to).join(' '))
      i = to
    }
    let used = 0
    for (const u of units) {
      if (row.length && used + 1 + u.length > per) { rows.push(row); row = []; used = 0 }
      used += (row.length ? 1 : 0) + u.length
      row.push(u)
    }
    rows.push(row)
    for (const r of rows) assert.ok(r.join(' ').length <= per, `"${r.join(' ')}" fits a row at ${size} px`)
    for (const run of runs) assert.ok(units.includes(words.slice(run[0], run[1]).join(' ')))
  }
})

test('Quote: a phrase that cannot fit a row at the current size shrinks the text; one that cannot fit at 40 px is refused', async () => {
  const phrase = 'one two three four five six'
  const html = await quotePage({ text: `${phrase} and more words after it`, highlight: [phrase] })
  const size = Number(html.match(/class="words"[^>]*font-size:(\d+)px/)[1])
  assert.ok(phrase.length * size * MARTIAN * 1.1 <= 1500, `${size} px: the phrase (${phrase.length} characters) fits one row`)
  const long = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ')
  await assert.rejects(quotePage({ text: `${long} end`, highlight: [long] }), /marked phrase .* too long for one row/)
})

// ---- a heading must fit one row: headingBox is one row high, so a second row would run into the card ----
const problemsOf = (comp, props, engine = 'hyperframes') => {
  const shot = { name: 's', composition: comp, engine, props: { seconds: 4, ...props } }
  return sceneProblems(comp, shotProps({ shots: [shot] }, shot, { config, cut: null }), { engine })
}

test('a heading too long for one row at its size in the look\'s face is refused with its length and the most that fits', () => {
  // Martian Mono at 112.5% is 0.75 em plus 0.08 em tracking at 34 px: 1600 px holds 56 characters
  const ok = 'W'.repeat(56)
  const long = 'WHAT THE AGENT DID WHEN THE TESTS FAILED ON THE FIRST RUN'
  assert.equal(long.length, 57)
  for (const comp of ['Card', 'Lines']) {
    const props = { lines: [{ text: 'x' }] }
    assert.deepEqual(problemsOf(comp, { ...props, heading: ok }), [], `${comp}: 56 characters fit`)
    const bad = problemsOf(comp, { ...props, heading: long })
    assert.equal(bad.length, 1, `${comp}: ${bad.join('; ')}`)
    assert.match(bad[0], new RegExp(`^${comp}: heading is 57 characters and a heading fits one row at 56 at most`))
    assert.match(bad[0], /shorten it/)
  }
  // the old look draws in Inter (ratio 0.502): 80 fit
  const inter = { font: config.look.motion.font, mono: config.look.motion.mono }
  assert.deepEqual(problemsOf('Card', { lines: [{ text: 'x' }], heading: 'a'.repeat(80), theme: inter }), [])
  assert.equal(problemsOf('Card', { lines: [{ text: 'x' }], heading: 'a'.repeat(81), theme: inter }).length, 1)
  // a blank heading, or none, is never too long
  assert.deepEqual(problemsOf('Card', { lines: [{ text: 'x' }], heading: '   ' }), [])
})

test('the Quote refusal tells the editor to shorten the quote or split it across beats', () => {
  const text = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ')
  const bad = problemsOf('Quote', { who: 'A', source: 's', text })
  assert.equal(bad.length, 1, bad.join('; '))
  assert.match(bad[0], /too long for the Quote card/)
  assert.match(bad[0], /shorten it or split it across two beats/)
})
