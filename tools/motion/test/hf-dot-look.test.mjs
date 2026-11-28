// Dot rig, Task 2: the story channel's look. Paper, ink and grey, with Dot's orange as the accent and nowhere else,
// on every HyperFrames kit shot too (the look.motion.hf overlay must not lay the dark 06 stage over it).
// agent-devlog's resolved look stays as it was (fixture saved before the story look was added).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { cssVars, lookOf, lookProblems } from '../hf/_shared/look.mjs'
import { lookFor } from '../lib/shots.mjs'

const DOT = '#F45B32', INK = '#252525', PAPER = '#F7F5EF', GREY = '#A6A6A6'
const kitShot = { engine: 'hyperframes' }
const story = () => {
  const { config, errors } = loadChannelConfig('story')
  assert.deepEqual(errors, [])
  return config
}

/** Every colour string anywhere in a look, with its path. */
function colours(o, at = 'look') {
  if (typeof o === 'string') return /^#[0-9a-f]{6}$/i.test(o) ? [[at, o]] : []
  if (!o || typeof o !== 'object') return []
  return Object.entries(o).flatMap(([k, v]) => colours(v, `${at}.${k}`))
}

test('the story look passes the look check', () => {
  assert.deepEqual(lookProblems(story().look.motion), [])
})

test('a kit shot on the story channel draws paper, ink, grey and the Dot orange accent', () => {
  const l = lookFor(kitShot, 'Card', story().look.motion)
  assert.deepEqual(lookProblems(l), [])
  assert.equal(l.colors.bg.toUpperCase(), PAPER)
  assert.equal(l.colors.ink.toUpperCase(), INK)
  assert.equal(l.colors.dim.toUpperCase(), GREY)
  assert.equal(l.colors.accent.toUpperCase(), DOT)
  assert.equal(l.backdrop.centre.toUpperCase(), PAPER)
  assert.equal(l.backdrop.edge.toUpperCase(), PAPER)
  assert.deepEqual(Object.fromEntries(Object.entries(l.paper).map(([k, v]) => [k, v.toUpperCase()])).sheet, PAPER)
  const css = cssVars(lookOf(l))
  for (const v of ['--c-accent', '--c-ink', '--c-bg', '--c-dim', '--paper-sheet', '--paper-ink', '--paper-graphite']) assert.match(css, new RegExp(`${v}:`))
})

test('the Dot orange is the accent and no other colour of the story look', () => {
  const look = story().look.motion
  const orange = colours(look).filter(([, c]) => c.toUpperCase() === DOT).map(([at]) => at)
  assert.deepEqual(orange.sort(), ['look.colors.accent', 'look.hf.colors.accent'])
})

test("agent-devlog's look is unchanged", () => {
  const { config } = loadChannelConfig('agent-devlog')
  const want = JSON.parse(fs.readFileSync(new URL('./fixtures/dot-look/agent-devlog-card-look.json', import.meta.url), 'utf8'))
  assert.deepEqual(JSON.parse(JSON.stringify(lookFor(kitShot, 'Card', config.look.motion))), want)
})
