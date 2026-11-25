// Where a Short's caption cue sits (Ruling 32): centred in the kit's word slot (under the spine when there is one), inside
// the type column, at the style's caption size, never under the kit's smallest text.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { captionBoxes } from '../lib/captions-layout.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const s = loadConfig(null).config.shorts
const cue = text => ({ words: text.split(' ').map(t => ({ text: t })) })
const opts = { safe: s.safeBox }

test('a caption cue sits inside the word slot and the safe box, its words in order', () => {
  for (const style of [plainStyle(), steppedStyle()]) {
    for (const text of ['It', 'failed', 'nine seconds flat', 'decompilation', 'supercalifragilisticexpialidocious']) {
      const [card, ...rows] = captionBoxes(cue(text), style, s.kit, opts)
      assert.ok(card.x >= 65 && card.x + card.w <= 888, `${text} ${JSON.stringify(card)}`)
      assert.ok(card.y >= s.kit.wordSlot.y0 && card.y + card.h <= s.kit.wordSlot.y1, `${text} ${JSON.stringify(card)}`)
      assert.ok(card.size >= s.kit.minTextPx)
      assert.equal(rows.map(r => r.text).join(' '), text)
    }
  }
})

test('one word is centred in the column at the style size; with a spine the cue sits under it', () => {
  const style = plainStyle()
  const { column, wordSlot, spine } = s.kit
  const [card, row] = captionBoxes(cue('It'), style, s.kit, opts)
  assert.equal(card.x + card.w / 2, (column.x0 + column.x1) / 2)
  assert.equal(row.x + row.w / 2, (column.x0 + column.x1) / 2)
  assert.equal(card.size, style.captions.size)
  assert.equal(card.y + card.h / 2, (wordSlot.y0 + wordSlot.y1) / 2)
  const [under] = captionBoxes(cue('It'), style, s.kit, { ...opts, spine: true })
  assert.ok(under.y >= spine.y + spine.h + 16, JSON.stringify(under))
  assert.ok(under.y + under.h <= wordSlot.y1)
})

test('plate none draws no card padding; plate panel pads the card', () => {
  const none = plainStyle()
  const panel = { ...plainStyle(), captions: { ...plainStyle().captions, plate: 'panel' } }
  const [a, ra] = captionBoxes(cue('It'), none, s.kit, opts)
  const [b, rb] = captionBoxes(cue('It'), panel, s.kit, opts)
  assert.equal(a.plate, 'none')
  assert.equal(b.plate, 'panel')
  assert.equal(a.w, ra.w)
  assert.ok(b.w > rb.w && b.h > rb.h)
})

test('a Short with a type column draws captions in the caption slot, clear of the word slot; without one nothing moves', () => {
  const style = plainStyle()
  const { captionSlot, wordSlot } = s.kit
  for (const text of ['It', 'nine seconds flat', 'supercalifragilisticexpialidocious']) {
    const [card] = captionBoxes(cue(text), style, s.kit, { ...opts, typed: true })
    assert.ok(card.y >= captionSlot.y0 && card.y + card.h <= captionSlot.y1, JSON.stringify(card))
    assert.ok(card.y >= wordSlot.y1, 'clear of the word slot')
    assert.ok(card.y + card.h <= s.safeBox.y1 && card.x >= s.safeBox.x0 && card.x + card.w <= s.safeBox.x1)
  }
  // no type column: byte for byte the same boxes as before the slot existed
  for (const text of ['It', 'nine seconds flat', 'decompilation']) {
    for (const o of [opts, { ...opts, spine: true }]) {
      assert.deepEqual(captionBoxes(cue(text), style, s.kit, { ...o, typed: false }), captionBoxes(cue(text), style, s.kit, o))
    }
  }
  const [still] = captionBoxes(cue('It'), style, s.kit, opts)
  assert.equal(still.y + still.h / 2, (wordSlot.y0 + wordSlot.y1) / 2)
  // a kit with no caption slot keeps the word slot, typed or not
  const { captionSlot: _c, ...bare } = s.kit
  assert.deepEqual(captionBoxes(cue('It'), style, bare, { ...opts, typed: true }), captionBoxes(cue('It'), style, bare, opts))
})
