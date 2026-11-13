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
