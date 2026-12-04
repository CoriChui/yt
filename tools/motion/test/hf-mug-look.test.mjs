// Mug rig, Task 1: the ai-stories channel's look. Colours sampled 2026-12-03 from the owner-picked parts sheet
// (channels/ai-stories/mug/reference/parts-v1.png, 20-colour octree quantize at quarter size, outline blends set aside):
//   paper #FAF3EA, ink #212121, suit #525B65, tie #B1604D, mug #F7E1C7, coffee #3E332A, skin #F4D0AE, hair #3A393A,
//   shirt #F5EBDD, grey #A7A198. The tie red is the accent. The story channel's resolved look stays as it was
// (fixture saved before this task).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { cssVars, lookOf, lookProblems } from '../hf/_shared/look.mjs'
import { lookFor } from '../lib/shots.mjs'

const WANT = {
  bg: '#FAF3EA', ink: '#212121', dim: '#A7A198', accent: '#B1604D',
  suit: '#525B65', mug: '#F7E1C7', coffee: '#3E332A', skin: '#F4D0AE', hair: '#3A393A', shirt: '#F5EBDD',
}
const DOT = '#F45B32'
const kitShot = { engine: 'hyperframes' }
const channel = id => {
  const { config, errors } = loadChannelConfig(id)
  assert.deepEqual(errors, [])
  return config
}

/** Every colour string anywhere in a look. */
function colours(o) {
  if (typeof o === 'string') return /^#[0-9a-f]{6}$/i.test(o) ? [o.toUpperCase()] : []
  if (!o || typeof o !== 'object') return []
  return Object.values(o).flatMap(colours)
}

test('the ai-stories look passes the look check', () => {
  assert.deepEqual(lookProblems(channel('ai-stories').look.motion), [])
})

test('a Mug shot on ai-stories gets the sampled colours as CSS variables', () => {
  const l = lookFor(kitShot, 'Mug', channel('ai-stories').look.motion)
  assert.deepEqual(lookProblems(l), [])
  for (const [k, v] of Object.entries(WANT)) assert.equal(l.colors[k]?.toUpperCase(), v, `colors.${k}`)
  assert.equal(l.paper.sheet.toUpperCase(), WANT.bg)
  assert.equal(l.paper.ink.toUpperCase(), WANT.ink)
  const css = cssVars(lookOf(l))
  for (const v of ['--c-ink', '--c-bg', '--c-dim', '--c-accent', '--c-suit', '--c-mug', '--c-coffee', '--c-skin', '--c-hair', '--c-shirt', '--paper-sheet', '--paper-ink']) {
    assert.match(css, new RegExp(`${v}:`))
  }
})

test('no Dot orange anywhere in the ai-stories look', () => {
  assert.equal(colours(channel('ai-stories').look.motion).includes(DOT), false)
})

test("the story channel's look is unchanged", () => {
  const want = JSON.parse(fs.readFileSync(new URL('./fixtures/mug-look/story-dot-look.json', import.meta.url), 'utf8'))
  assert.deepEqual(JSON.parse(JSON.stringify(lookFor(kitShot, 'Dot', channel('story').look.motion))), want)
})
