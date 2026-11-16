import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { captionBoxes } from '../lib/captions-layout.mjs'

const s = loadConfig(null).config.shorts
const cue = text => ({ words: text.split(' ').map(t => ({ text: t })) })

test('a caption card stays inside the safe box and the band', () => {
  for (const text of ['It', 'failed', 'nine seconds flat', 'decompilation', 'supercalifragilistic']) {
    const [card, ...rows] = captionBoxes(cue(text), s.look.captions, s.safeBox, s.captionBand)
    assert.ok(card.x >= 65 && card.x + card.w <= 888 && card.y >= 700 && card.y + card.h <= 1000, `${text} ${JSON.stringify(card)}`)
    assert.ok(rows.length <= s.look.captions.maxRows)
    assert.equal(rows.map(r => r.text).join(' '), text)
  }
})

test('one word is centred on x 540 at the look size; a long chunk wraps', () => {
  const [card, row] = captionBoxes(cue('It'), s.look.captions, s.safeBox, s.captionBand)
  assert.equal(card.x + card.w / 2, 540)
  assert.equal(row.x + row.w / 2, 540)
  assert.equal(card.size, 72)
  assert.equal(card.y + card.h / 2, 850)
  const long = captionBoxes(cue('nine seconds flat'), s.look.captions, s.safeBox, s.captionBand)
  assert.equal(long.length, 3)
})
