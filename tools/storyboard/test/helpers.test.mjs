import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { lint } from '../../roughcut/lib/lint.mjs'
import { loadFixtureCut, syntheticCut } from './helpers.mjs'

const { config } = loadConfig(null)
const here = dirname(fileURLToPath(import.meta.url))

test('the fixture cut has the shape the page tests need', () => {
  const cut = loadFixtureCut()
  assert.equal(cut.beats.length, 12)
  assert.ok(new Set(cut.beats.map(b => b.scene)).size >= 3)
  const peaks = cut.beats.filter(b => b.peak)
  assert.equal(peaks.length, 2)
  assert.equal(new Set(peaks.map(b => b.peak)).size, 2)
  assert.ok(cut.beats.some(b => b.goal))
  assert.ok(cut.beats.some(b => b.decisions?.length))
  assert.equal(cut.beats.filter(b => b.voice).length, 4)
  assert.ok(cut.beats.some(b => b.meme))
  assert.ok(cut.beats.some(b => !b.shows && !b.meme))
  assert.ok(cut.beats.some(b => b.shows === 'explain' && b.placeholder))
  assert.ok(cut.beats.every(b => b.placeholder))
})

test('the fixture has one voice line that overruns its beat at 165 wpm', () => {
  const over = loadFixtureCut().beats.filter(b => b.voice && (b.voice.split(/\s+/).length / 165) * 60 > b.placeholder)
  assert.equal(over.length, 1)
})

test('the fixture is parsed fresh on every call', () => {
  loadFixtureCut().beats.length = 0
  assert.equal(loadFixtureCut().beats.length, 12)
})

test('the fixture holds no path from a real video', () => {
  assert.ok(!readFileSync(join(here, 'fixtures', 'placeholder-cut.json'), 'utf8').includes('motion-design-comparison'))
})

test('syntheticCut makes n beats that add up to the total and pass lint', () => {
  for (const [n, total] of [[36, 272], [80, 900]]) {
    const cut = syntheticCut(n, total)
    assert.equal(cut.beats.length, n)
    // a plain sum is fine inside a test: it checks the helper, not the page
    const sum = cut.beats.reduce((a, b) => a + b.placeholder, 0)
    assert.ok(Math.abs(sum - total) < 0.01, `sum ${sum}`)
    assert.equal(cut.fps, 30)
    assert.ok(cut.beats.every(b => b.placeholder > 0))
    assert.deepEqual(lint(cut, { config }).problems, [])
  }
})

test('syntheticCut puts a peak on every 12th beat and voice on every 3rd', () => {
  const cut = syntheticCut(36, 272)
  cut.beats.forEach((b, i) => {
    assert.equal(Boolean(b.peak), (i + 1) % 12 === 0)
    assert.equal(Boolean(b.voice), (i + 1) % 3 === 0)
  })
})

test('the storyboard timeline config is in the defaults and the schema holds it', () => {
  const sb = config.storyboard
  assert.equal(sb.timeline.minBlockPx, 6)
  assert.deepEqual(sb.timeline.tickBreaks, [300, 900])
  assert.equal(sb.timeline.lanePx, 1100)
  assert.equal(sb.draftHeight, 1080)
  // the defaults alone are not a whole video.json, so wrap the storyboard block in a minimal one
  const wrap = storyboard => ({ slug: 'x', title: 'x', pitch: { id: 'x' }, storyboard })
  assert.deepEqual(validate('video', wrap(sb)), [])
  assert.ok(validate('video', wrap({ ...sb, timeline: { ...sb.timeline, minBlockPx: 1 } })).length > 0)
  assert.ok(validate('video', wrap({ ...sb, timeline: { ...sb.timeline, tickBreaks: [300] } })).length > 0)
  assert.ok(validate('video', wrap({ ...sb, draftHeight: 100 })).length > 0)
  assert.ok(validate('video', wrap({ ...sb, sheetBeats: 0 })).length > 0)
})
