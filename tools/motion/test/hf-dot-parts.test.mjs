// Dot rig, Task 4: Dot's parts, cut from channels/story/dot/dot-canonical.svg (approved 2026-11-25), each its own
// element with a per-instance id, coloured only through the look's CSS variables.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CANON, MOUTHS, dotMarkup } from '../hf/Dot/parts.mjs'
import { colourLiterals } from '../lib/palette.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const canonical = fs.readFileSync(path.join(here, '../../../channels/story/dot/dot-canonical.svg'), 'utf8')
const dotDir = path.join(here, '../hf/Dot')

const PART_IDS = ['body', 'eye-l', 'lid-l', 'pupil-l', 'brow-l', 'eye-r', 'lid-r', 'pupil-r', 'brow-r', 'mouth', 'collar', 'tie', 'arm-l', 'arm-r', 'leg-l', 'leg-r', 'mug']
const ids = html => [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])

test('the body is the canonical body path, exactly', () => {
  const body = canonical.match(/<path d="(M195 [^"]+)" fill="#F45B32"/)[1]
  assert.equal(CANON.body, body)
  assert.match(dotMarkup('dot'), new RegExp(`id="dot-body"[^>]*d="${body.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"|d="${body.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*id="dot-body"`))
})

test('the eyes, brows, mouth, collar, tie and mug sit at the canonical numbers', () => {
  assert.deepEqual(CANON.eyes.l, { cx: 262, cy: 492, r: 27, lid: 488, pupil: { x: 268, y: 499, r: 9 } })
  assert.deepEqual(CANON.eyes.r, { cx: 342, cy: 486, r: 18, lid: 481, pupil: { x: 340, y: 490, r: 7 } })
  assert.equal(CANON.brows.l, 'M238 458 Q260 446 284 456')
  assert.equal(CANON.brows.r, 'M326 456 Q342 446 360 454')
  assert.equal(MOUTHS.neutral, 'M288 562 Q302 566 318 559')
  for (const piece of [CANON.collar, CANON.tie, CANON.mug.cup, CANON.mug.handle]) assert.ok(canonical.includes(piece), piece)
  const html = dotMarkup('dot')
  for (const piece of [CANON.brows.l, CANON.brows.r, MOUTHS.neutral, CANON.collar, CANON.tie]) assert.ok(html.includes(piece), piece)
})

test('every part has its own id under the instance id', () => {
  const got = new Set(ids(dotMarkup('dot')))
  for (const p of PART_IDS) assert.ok(got.has(`dot-${p}`), `dot-${p}`)
  assert.ok(got.has('dot'), 'the instance root')
  assert.ok(got.has('dot-boil'), 'the line boil filter')
})

test('two Dots in one page share no id', () => {
  const all = ids(dotMarkup('a') + dotMarkup('b'))
  assert.equal(new Set(all).size, all.length, all.filter((x, i) => all.indexOf(x) !== i).join(', '))
  assert.ok(!dotMarkup('b').includes('url(#a-'), 'b never points at a\'s filter or clips')
})

test('Dot is coloured only through the look variables', () => {
  const html = dotMarkup('dot')
  const used = [...html.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map(m => m[1])
  for (const c of used) assert.ok(['none', 'var(--c-accent)', 'var(--c-ink)', 'var(--paper-sheet)', 'var(--c-dim)', 'var(--c-mud, var(--c-dim))'].includes(c) || c.startsWith('url(#dot-'), c)
  // every file under hf/Dot/, the backdrops included
  for (const f of fs.readdirSync(dotDir, { recursive: true }).filter(f => fs.statSync(path.join(dotDir, f)).isFile())) {
    const text = fs.readFileSync(path.join(dotDir, f), 'utf8')
    assert.deepEqual(colourLiterals(text), [], f)
  }
})
