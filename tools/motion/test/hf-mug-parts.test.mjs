// Mug rig, Task 4: the Mug's parts, cut from channels/ai-stories/mug/mug-canonical.svg (owner-approved 2026-12-03),
// one per id, per instance, coloured only through the look's CSS variables.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CANON, MOUTHS, MARKS, mugMarkup } from '../hf/Mug/parts.mjs'
import { paletteProblems } from '../lib/palette.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const canonical = fs.readFileSync(path.join(here, '../../../channels/ai-stories/mug/mug-canonical.svg'), 'utf8')
const pathsOf = svg => [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1])
const groupOf = (svg, id) => svg.match(new RegExp(`<g id="${id}"[\\s\\S]*?</g>`))[0]

test('the neutral Mug holds the canonical drawing\'s hair, head, torso, legs, shoes and mug paths exactly', () => {
  const m = mugMarkup('mug')
  for (const g of ['hair', 'torso', 'legs', 'shoes', 'mug-up', 'hand-l', 'hand-r']) {
    for (const d of pathsOf(groupOf(canonical, g))) assert.ok(m.includes(`d="${d}"`), `${g}: ${d.slice(0, 40)}`)
  }
  // the head's paths, the canonical mouth among them (it is the deadpan mouth, shown when the mug is down)
  for (const d of pathsOf(groupOf(canonical, 'head'))) assert.ok(m.includes(`d="${d}"`) || MOUTHS.deadpan === d, `head: ${d.slice(0, 40)}`)
})

test('two Mugs in one page share no id and point at no other instance', () => {
  const both = mugMarkup('a') + mugMarkup('b')
  const ids = [...both.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(ids).size, ids.length, 'an id appears twice')
  for (const [, ref] of mugMarkup('a').matchAll(/url\(#([^)]+)\)/g)) assert.ok(ref.startsWith('a-'), ref)
  for (const [, ref] of mugMarkup('b').matchAll(/url\(#([^)]+)\)/g)) assert.ok(ref.startsWith('b-'), ref)
})

test('the eyes are half-moons: the rim is the lower arc only, never a ring above the lid', () => {
  const m = mugMarkup('mug')
  for (const side of ['l', 'r']) {
    const rim = m.match(new RegExp(`id="mug-rim-${side}" d="([^"]+)"`))[1]
    assert.equal((rim.match(/A/g) ?? []).length, 1, 'one arc')
    const e = CANON.eyes[side]
    assert.ok(e.lid > e.cy - e.r, 'the neutral lid is inside the eye')
  }
})

test('colours come only from the look', () => {
  const m = mugMarkup('mug')
  for (const [, c] of m.matchAll(/(?:fill|stroke)="([^"]+)"/g)) assert.match(c, /^(var\(--(c|paper)-[a-z-]+\)|none)$/, c)
  assert.deepEqual(paletteProblems(path.join(here, '../hf')).filter(l => l.startsWith('Mug/')), [])
})

test('every mouth and mark is named for the expressions sheet', () => {
  for (const n of ['deadpan', 'sceptical', 'worried', 'shocked', 'smug', 'exhausted']) assert.ok(MOUTHS[n], n)
  for (const n of ['sweat', 'shock', 'bags', 'sigh', 'puff']) assert.ok(MARKS[n], n)
})
