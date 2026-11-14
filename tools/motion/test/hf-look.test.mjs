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

// the blue stage overlay (look.motion.hf), as shotProps lays it over look.motion for a kit shot
const { hf, ...partA } = look
const isPlain = v => v && typeof v === 'object' && !Array.isArray(v)
const blue = Object.fromEntries([...new Set([...Object.keys(partA), ...Object.keys(hf)])].map(k => [k, isPlain(hf[k]) && isPlain(partA[k]) ? { ...partA[k], ...hf[k] } : hf[k] ?? partA[k]]))

test('cssVars writes --on-stage, --num and --panel-fade, with fallbacks when the overlay is absent', () => {
  const css = cssVars(lookOf(blue))
  for (const s of ['--on-stage:#ffffff', '--num:#ffd23a', '--panel-fade:#eef2ff', '--c-ink:#0b1440', '--shadow:#061048']) assert.ok(css.includes(s), s)
  const old = cssVars(lookOf(partA))
  for (const s of ['--on-stage:#ece6da', '--num:#f2b33d', '--panel-fade:#26263a']) assert.ok(old.includes(s), s)
})

test('lookProblems names an onStage, number, panelFade, backdrop lit or mid that is not #rrggbb', () => {
  const text = lookProblems({ ...blue, onStage: 'white', number: '#ffd', panelFade: 1, backdrop: { ...blue.backdrop, lit: 'blue', mid: '#12345' } }).join('\n')
  for (const k of ['look.motion.onStage "white"', 'look.motion.number "#ffd"', 'look.motion.panelFade "1"', 'look.motion.backdrop.lit "blue"', 'look.motion.backdrop.mid "#12345"']) assert.ok(text.includes(k), k)
  assert.deepEqual(lookProblems(blue), [])
})

test('the blue backdrop has four stops; a look without lit and mid keeps the two-stop gradient', () => {
  const html = page(ctx(blue))
  assert.ok(html.includes('radial-gradient(ellipse at 50% 45%, #3d6dff 0%, #1f45e0 30%, #1736c4 62%, #0b1a6b 100%)'))
  assert.ok(html.includes('html,body{margin:0;background:#0b1a6b}'))
  assert.ok(page(ctx(partA)).includes('radial-gradient(ellipse at 50% 45%, #26272b 0%, #151618 100%)'))
})

test('the blue stage look carries the italic serif: serifFace, --serif, and a sentence for a serif that is not embedded', () => {
  const l = lookOf(blue)
  assert.equal(l.serifFace.family, 'Instrument Serif')
  assert.equal(l.serifFace.style, 'italic')
  assert.ok(cssVars(l).includes("--serif:'Instrument Serif'"))
  assert.equal(lookOf(partA).serifFace, undefined)
  assert.ok(!cssVars(lookOf(partA)).includes('--serif'))
  assert.match(lookProblems({ ...blue, serif: 'Georgia, serif' }).join('\n'), /look\.motion\.serif is "Georgia, serif"/)
})

test('a kit page carries the .accent and .serif rules and ships the serif files', async () => {
  const { kitPage, kitFiles } = await import('../hf/_shared/kit.mjs')
  const html = kitPage(ctx(blue), {})
  assert.ok(html.includes('.accent{font-family:var(--serif);font-style:italic;font-weight:400;color:var(--c-accent)}'))
  assert.ok(html.includes('.serif{font-family:var(--serif);font-style:italic;font-weight:400}'))
  const files = Object.keys(await kitFiles())
  for (const f of ['fonts/InstrumentSerif-Regular.woff2', 'fonts/InstrumentSerif-Italic.woff2']) assert.ok(files.includes(f), f)
})
