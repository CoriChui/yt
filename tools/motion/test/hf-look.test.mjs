// The look on HyperFrames: config look.motion checked, resolved and written as CSS variables, and the stage that uses it.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { DEPTH, cssVars, lookOf, lookProblems } from '../hf/_shared/look.mjs'
import { page } from '../hf/_shared/stage.mjs'
import { backdropOf } from '../lib/backdrop.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const { config } = loadConfig(null)
const look = config.look.motion
const ctx = (l = look) => ({ width: 1920, height: 1080, fps: 30, seconds: 2, look: l })

test('lookOf on the config look gives Inter, JetBrains Mono, the backdrop and the three new colours', () => {
  const l = lookOf(look)
  assert.equal(l.face.family, 'Inter')
  assert.equal(l.monoFace.family, 'JetBrains Mono')
  assert.deepEqual(l.backdrop, backdropOf(look.backdrop))
  assert.equal(l.light, '#fff8ec')
  assert.equal(l.glow, '#cdd8ff')
  assert.equal(l.shadow, '#04050c')
  assert.deepEqual(lookProblems(look), [])
  assert.ok(Object.isFrozen(DEPTH))
})

test('lookProblems names a missing colour, a bad light, glow or shadow, and a face that is not embedded', () => {
  const colors = { ...look.colors }
  delete colors.ink
  const highlight = { ...look.highlight }
  delete highlight.quote
  const p = lookProblems({ ...look, colors, highlight, light: 'white', glow: 'red', shadow: undefined, font: 'Comic Sans, sans-serif', mono: 'Menlo' })
  const text = p.join('\n')
  assert.match(text, /colors\.ink/)
  assert.match(text, /highlight\.quote/)
  assert.match(text, /look\.motion\.light "white": a colour written #rrggbb/)
  assert.match(text, /look\.motion\.glow "red": a colour written #rrggbb/)
  assert.match(text, /look\.motion\.shadow/)
  assert.match(text, /look\.motion\.font is "Comic Sans/)
  assert.match(text, /look\.motion\.mono is "Menlo"/)
  assert.throws(() => lookOf({ ...look, glow: 'red' }), /glow "red"/)
})

test('cssVars writes only values from the look', () => {
  const css = cssVars(lookOf(look))
  assert.ok(css.startsWith(':root{') && css.endsWith('}'))
  for (const s of ['--c-ink:#ece6da', '--h-quote:#f2b33d', '--shadow:#04050c', '--light:#fff8ec', '--glow:#cdd8ff', '--edge:#151618']) assert.ok(css.includes(s), s)
  const other = cssVars(lookOf({ ...look, shadow: '#101010', colors: { ...look.colors, ink: '#abcdef' } }))
  assert.ok(other.includes('--shadow:#101010') && other.includes('--c-ink:#abcdef'))
})

test('page keeps the IntoTheScreen backdrop for a config look, and the page behind the root is the edge colour', () => {
  const html = page(ctx())
  assert.ok(html.includes('radial-gradient(ellipse at 50% 45%, #26272b 0%, #151618 100%)'))
  assert.ok(html.includes('html,body{margin:0;background:#151618}'))
  assert.ok(!html.includes('#000'))
})

test('page({ backdrop }) replaces the root background', () => {
  const html = page(ctx(), { backdrop: 'linear-gradient(#111, #222)' })
  assert.ok(html.includes('background:linear-gradient(#111, #222)'))
  assert.ok(!html.includes('radial-gradient'))
})

// the 06 stage overlay (look.motion.hf), as shotProps lays it over look.motion for a kit shot
const { hf, ...partA } = look
const isPlain = v => v && typeof v === 'object' && !Array.isArray(v)
const stage06 = Object.fromEntries([...new Set([...Object.keys(partA), ...Object.keys(hf)])].map(k => [k, isPlain(hf[k]) && isPlain(partA[k]) ? { ...partA[k], ...hf[k] } : hf[k] !== undefined ? hf[k] : partA[k]]))

test('the hf defaults are the 06 Test run values, and the note names 06', () => {
  assert.deepEqual(hf.colors, { bg: '#101010', panel: '#1a1a1a', panelHi: '#222222', line: '#2a2a2a', ink: '#f2f2f2', muted: '#8c8c8c', dim: '#4a4a4a', match: '#00cc66', fail: '#ff3b30', accent: '#3ad6ff' })
  assert.deepEqual(hf.highlight, { fail: '#ff3b30', point: '#3ad6ff', pass: '#00cc66', quote: '#3ad6ff', number: '#ffd60a' })
  assert.equal(hf.onStage, '#f2f2f2')
  assert.equal(hf.number, '#ffd60a')
  assert.equal(hf.owner, '#ffffff')
  assert.match(hf.why, /06 Test run/)
})

test('the 06 stage is flat: one backdrop colour, and no grain, light, glow, shadow, card fade or serif in the defaults', () => {
  assert.deepEqual(hf.backdrop, { centre: '#101010', edge: '#101010' })
  assert.equal(hf.light, null)
  assert.equal(hf.glow, null)
  assert.equal(hf.shadow, null)
  assert.equal(hf.grain, 0)
  for (const k of ['serif', 'panelFade']) assert.ok(!(k in hf), k)
  assert.deepEqual(lookProblems(stage06), [])
  const css = page(ctx(stage06))
  assert.ok(css.includes('html,body{margin:0;background:#101010}'))
})

test('lookOf takes a null light, glow or shadow as off, and a colour as on', () => {
  const l = lookOf(stage06)
  assert.equal(l.light, null)
  assert.equal(l.glow, null)
  assert.equal(l.shadow, null)
  assert.equal(lookOf({ ...stage06, shadow: '#000000' }).shadow, '#000000')
  assert.match(lookProblems({ ...stage06, glow: 'red' }).join('\n'), /look\.motion\.glow "red"/)
})

test('cssVars writes the 06 colours, --c-muted, --c-panel-hi and --owner with fallbacks, and no light, glow or shadow when they are off', () => {
  const css = cssVars(lookOf(stage06))
  for (const s of ['--c-ink:#f2f2f2', '--c-muted:#8c8c8c', '--c-panel-hi:#222222', '--c-line:#2a2a2a', '--c-dim:#4a4a4a', '--on-stage:#f2f2f2', '--num:#ffd60a', '--owner:#ffffff', '--h-quote:#3ad6ff', '--edge:#101010', '--panel-fade:#1a1a1a']) assert.ok(css.includes(s), s)
  for (const s of ['--light', '--glow', '--shadow:']) assert.ok(!css.includes(s), s)
  assert.ok(!css.includes('--c-muted:#8c8c8c;--c-muted'), 'one --c-muted')
  const old = cssVars(lookOf(partA))
  for (const s of ['--on-stage:#ece6da', '--num:#f2b33d', '--panel-fade:#26263a', '--c-muted:#7c7c8c', '--c-panel-hi:#26263a', '--owner:#ece6da', '--light:#fff8ec', '--shadow:#04050c']) assert.ok(old.includes(s), s)
})

test('lookProblems names an onStage, number, owner, muted, panelHi or panelFade that is not #rrggbb', () => {
  const bad = { ...stage06, onStage: 'white', number: '#ffd', owner: 'x', panelFade: 1, colors: { ...stage06.colors, muted: 'grey', panelHi: '#12345' } }
  const text = lookProblems(bad).join('\n')
  for (const k of ['look.motion.onStage "white"', 'look.motion.number "#ffd"', 'look.motion.owner "x"', 'look.motion.panelFade "1"', 'look.motion.colors.muted "grey"', 'look.motion.colors.panelHi "#12345"']) assert.ok(text.includes(k), k)
})

test('a look with no serif has no serifFace and no --serif; a serif that is not embedded gets a sentence', () => {
  const l = lookOf(stage06)
  assert.equal(l.serifFace, undefined)
  assert.ok(!cssVars(l).includes('--serif'))
  assert.match(lookProblems({ ...stage06, serif: 'Georgia, serif' }).join('\n'), /look\.motion\.serif is "Georgia, serif"/)
  const withSerif = lookOf({ ...stage06, serif: "'Instrument Serif', Georgia, serif" })
  assert.equal(withSerif.serifFace.style, 'italic')
  assert.ok(cssVars(withSerif).includes("--serif:'Instrument Serif'"))
})

test('a kit page carries the .accent and .serif rules and ships the serif files only for a look with a serif', async () => {
  const { kitPage, kitFiles } = await import('../hf/_shared/kit.mjs')
  const html = kitPage(ctx({ ...stage06, serif: "'Instrument Serif', Georgia, serif" }), {})
  assert.ok(html.includes('.accent{font-family:var(--serif);font-style:italic;font-weight:400;color:var(--c-accent)}'))
  assert.ok(!kitPage(ctx(stage06), {}).includes('.accent{'))
  const files = Object.keys(await kitFiles())
  for (const f of ['fonts/InstrumentSerif-Regular.woff2', 'fonts/InstrumentSerif-Italic.woff2']) assert.ok(files.includes(f), f)
})
