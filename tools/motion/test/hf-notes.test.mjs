// The Notes shot on HyperFrames: its prop checks (the Remotion Notes checks plus the heading, glyph and sheet-rows-at-this-face
// rules), the sheets' tilt, slide and fade, the marker and the divider frame by frame against the Remotion Notes, and the
// covered text.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build, notesFitProblems, revealPlan } from '../hf/Notes/scene.mjs'
import { assertParity, hfReveals, remotionFrames, remotionReveals } from './helpers/reveal-parity.mjs'
import { hfFrames } from './helpers/hf-frames.mjs'
import { ctxOf, domOf, full, px } from './helpers/stage3.mjs'
import { sceneProblems } from '../lib/props.mjs'

const slow = { timeout: 240000 }
const hf = props => sceneProblems('Notes', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Notes', props)
const mono = { ...full({}).theme, font: "'Martian Mono', Menlo, monospace", mono: "'Martian Mono', Menlo, monospace" }
const PAGE = { file: 'notes.md', lines: ['hello world', 'the key is sk-1234 here'], glow: 'world' }
const TWO = [PAGE, { file: 'b.md', lines: ['second page'], glow: 'second' }]

test('HF_CHECKS.Notes gives the same problems as CHECKS.Notes, plus the heading rules, missing glyphs and rows at this face', () => {
  const shapes = [{ pages: [PAGE] }, {}, { pages: [] }, { pages: [PAGE, PAGE, PAGE] }, { pages: [{ lines: 'x' }] }, { pages: [{ lines: [] }] }, { pages: [{ ...PAGE, from: 'top' }] },
    { pages: [{ ...PAGE, glow: 'missing' }] }, { pages: [{ ...PAGE, from: 'left' }, { ...PAGE, from: 'left' }] }, { pages: [PAGE], cover: 'x' }, { pages: [PAGE], cover: ['a', 'b'] },
    { pages: [{ lines: Array.from({ length: 40 }, (_, i) => `line ${i}`) }] }]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  for (const ok of [{ heading: '' }, { heading: null }, { heading: '  ' }, { heading: 'Real files' }]) assert.deepEqual(hf(full({ pages: [PAGE], ...ok })), [], JSON.stringify(ok))
  assert.deepEqual(hf(full({ pages: [PAGE], heading: 7 })), ['Notes: heading is text (leave it out, or write "", for no heading)'])
  assert.deepEqual(hf(full({ pages: [{ file: 'a 🚀', lines: ['ok', 'go ✨'] }] })), [
    'Notes: pages[0].file has "🚀", which JetBrains Mono does not draw: use another character',
    'Notes: pages[0].lines[1] has "✨", which JetBrains Mono does not draw: use another character',
  ])
})

test('Notes refuses a page whose rows no longer fit the sheet at this face, naming the page once', () => {
  // 11 lines of 44 characters: one row each in a 49-character row (Remotion's mono), two each at the wider face
  const lines = Array.from({ length: 11 }, () => 'word '.repeat(9).trim())
  const props = { pages: [{ file: 'f.md', lines }] }
  assert.deepEqual(remotion(full(props)), [])
  const bad = notesFitProblems(props, mono)
  assert.equal(bad.length, 1)
  assert.match(bad[0], /^pages\[0\] has 22 rows and the sheet holds 12 at this face's width: cut lines$/)
  assert.deepEqual(hf({ ...full(props), theme: mono }).map(m => m.replace(/^Notes: /, '')), bad)
  // already over Remotion's own limit: one message, not two
  const huge = { pages: [{ lines: Array.from({ length: 40 }, (_, i) => `line ${i}`) }] }
  assert.equal(hf({ ...full(huge), theme: mono }).length, 1)
})

const sheets = html => {
  const els = domOf(html)
  const wraps = els.filter(e => e.style.rotate !== undefined)
  const lit = els.find(e => e.style['background-size']?.endsWith('% 100%'))
  const divider = els.find(e => e.style.width === '3px' && e.style.height === '840px')
  return {
    sheets: wraps.map(w => ({ rot: px(w.style.rotate), opacity: px(w.style.opacity), x: Number(w.style.transform.match(/translate\(([-\d.e]+)px/)[1]) })),
    lit: lit ? px(lit.style['background-size']) : null,
    divider: divider ? px(divider.style.opacity) : null,
  }
}

async function frames(props, label, seconds = 4) {
  const p = full(props, { seconds })
  const page = (await build(p, ctxOf(p))).files['index.html']
  const want = (await remotionFrames('Notes', p, { fps: 30, seconds })).map(sheets)
  const op = e => e.opacity ?? Number(e.style.opacity ?? 1)
  const got = await hfFrames(page, { tokens: p.tokens, fps: 30, seconds }, els => ({
    sheets: p.pages.map((_, i) => ({ rot: els.find(e => e.id === `sheet${i}`).rotation ?? 0, opacity: op(els.find(e => e.id === `enter${i}`)), x: els.find(e => e.id === `enter${i}`).x ?? 0 })),
    lit: els.find(e => e.id === 'lit0') ? (els.find(e => e.id === 'lit0')['--lit'] ?? 0) * 100 : null,
    divider: els.find(e => e.id === 'divider') ? op(els.find(e => e.id === 'divider')) : null,
  }))
  let seen = 0
  want.forEach((w, f) => {
    const g = got[f]
    w.sheets.forEach((s, i) => {
      // Remotion draws a sheet from the frame its fade is over 0; before that it is not in the markup
      seen++
      assert.ok(Math.abs(s.rot - g.sheets[i].rot) < 1e-4, `${label} frame ${f} sheet ${i}: tilt ${s.rot} vs ${g.sheets[i].rot}`)
      assert.ok(Math.abs(s.opacity - g.sheets[i].opacity) < 1e-5, `${label} frame ${f} sheet ${i}: fade ${s.opacity} vs ${g.sheets[i].opacity}`)
      assert.ok(Math.abs(s.x - g.sheets[i].x) < 1e-2, `${label} frame ${f} sheet ${i}: slide ${s.x} vs ${g.sheets[i].x}`)
    })
    if (w.lit !== null && w.sheets.length === p.pages.length) assert.ok(Math.abs(w.lit - g.lit) < 1e-3, `${label} frame ${f}: marker ${w.lit} vs ${g.lit}`)
    if (w.divider !== null) assert.ok(Math.abs(w.divider - g.divider) < 1e-5, `${label} frame ${f}: divider ${w.divider} vs ${g.divider}`)
  })
  assert.ok(seen > 40, `${label}: compared ${seen} sheet frames`)
  return want
}

test('Notes: one sheet comes in, tilts, and lights its phrase on the Remotion frames', slow, async () => {
  const w = await frames({ pages: [PAGE], glowAt: 1 }, 'one sheet')
  assert.ok(w.some(f => f.lit > 0 && f.lit < 100) && w.some(f => f.lit === 100), 'the marker sweeps')
})
test('Notes: two sheets from their own sides, with the divider, the default glow time and their own times', slow, async () => {
  const w = await frames({ pages: TWO }, 'two sheets, defaults')
  assert.ok(w.some(f => f.divider > 0 && f.divider < 1))
  await frames({ pages: [{ ...TWO[0], from: 'right', at: 0.4 }, { ...TWO[1], from: 'left', at: 1.7 }], glowAt: 2.2 }, 'two sheets, own sides')
})

test('Notes heading words reveal on the Remotion frames; the plan names the sheets and the marker', slow, async () => {
  const p = full({ pages: TWO, heading: 'Real files here', glowAt: 2 })
  const page = (await build(p, ctxOf(p))).files['index.html']
  assertParity(await remotionReveals('Notes', p, { fps: 30, seconds: 3 }), hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 3 }), 'notes heading')
  const plan = revealPlan(p, p.tokens)
  assert.deepEqual(plan.words.map(w => w.text), ['Real', 'files', 'here'])
  assert.deepEqual(plan.marks, [{ what: 'sheet', at: 0.2 }, { what: 'sheet', at: 1 }, { what: 'marker', at: 2 }])
  assert.deepEqual(revealPlan(full({ pages: [{ lines: ['a'] }] }), p.tokens).marks, [{ what: 'sheet', at: 0.2 }])
})

test('Notes covers private words with a solid patch in the sheet colour, and draws the sheet in the paper colours', async () => {
  const p = full({ pages: [PAGE], cover: ['sk-1234'] })
  const els = domOf((await build(p, ctxOf(p))).files['index.html'])
  const patch = els.find(e => e.text === 'sk-1234')
  assert.match(patch.attrs.style, /background:var\(--paper-sheet\);color:transparent;box-shadow:0 0 0 3px var\(--paper-sheet\)/)
  const sheet = els.find(e => e.id === 'enter0')
  assert.match(sheet.attrs.style, /background:var\(--paper-sheet\)/)
  assert.match(sheet.attrs.style, /padding:60px/)
  assert.equal(els.find(e => e.text === 'notes.md').style.color, 'var(--paper-graphite)')
  assert.ok(els.find(e => e.text === 'notes.md').cls.includes('mono'))
})

test('Notes stops with a sentence when the look has no paper colours', async () => {
  const p = full({ pages: [PAGE] })
  const { paper, ...rest } = p.theme
  await assert.rejects(build({ ...p, theme: rest }, ctxOf({ ...p, theme: rest })), /Notes: the look has no paper \(look\.motion\.paper: sheet, ink, graphite, rule\)/)
})
