// The reveal-parity probe: when each word of a real Remotion scene first shows, frame by frame, and when the HyperFrames page
// schedules the same word. Tasks 8 to 10 compare the two for Card, Lines and Quote.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { VISIBLE, firstVisibleFrame, hfReveals, remotionReveals, sceneProps } from './helpers/reveal-parity.mjs'
import { wordsHtml } from '../hf/_shared/kit.mjs'
import { tokensFromConfig } from '../lib/kit/tokens.mjs'

const slow = { timeout: 120000 }

test('firstVisibleFrame is the first frame whose fade is past VISIBLE', () => {
  assert.equal(VISIBLE, 0.002)
  assert.equal(firstVisibleFrame(0.1, 30, 0.3), 4)
  assert.equal(firstVisibleFrame(0.25 - 0.15, 30, 0.3), 4)
  assert.equal(firstVisibleFrame(0, 30, 0.3), 1)
  assert.equal(firstVisibleFrame(-1, 30, 0.3), 0, 'a word that started before the shot shows on frame 0')
  assert.equal(firstVisibleFrame(1, 60, 0.3), 61)
})

test('sceneProps adds the config tokens, theme and a 1920 x 1080 format', () => {
  const p = sceneProps({ lines: [] }, { seconds: 2 })
  assert.deepEqual(p.format, { width: 1920, height: 1080, fps: 30 })
  assert.equal(p.seconds, 2)
  assert.equal(typeof p.theme.colors.ink, 'string')
  assert.equal(typeof p.tokens.text.opacitySec, 'number')
  assert.equal(sceneProps({}, { fps: 60, seconds: 1 }).format.fps, 60)
})

test('the probe reads a Remotion Lines line with its own at', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'Two words', at: 1 }] }, { seconds: 2 }), { fps: 30, seconds: 2 })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['Two', 31], ['words', 32]])
  assert.equal(r.litFrame, null)
})

test('the probe reads when a Remotion Quote lights its phrase', slow, async () => {
  const props = sceneProps({ text: 'one two', who: 'A', source: 's', highlight: ['two'], wps: 4 }, { seconds: 2 })
  const r = await remotionReveals('Quote', props, { fps: 30, seconds: 2 })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['one', 13], ['two', 20]])
  assert.equal(r.litFrame, 29)
})

test('the probe keeps Card heading words in page order while their entrance is not drawn yet', slow, async () => {
  const r = await remotionReveals('Card', sceneProps({ heading: 'Hi there', lines: [{ text: 'Go' }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['Hi', 4], ['there', 5], ['Go', 8]])
})

test('the probe unescapes HTML characters in Remotion words', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'a<b & it\'s "q"', at: 0 }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['a<b', 1], ['&', 2], ["it's", 4], ['"q"', 6]])
})

test('a word that never shows inside the shot has no frame', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'late', at: 5 }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(r.words, [{ text: 'late', frame: null }])
})

test('hfReveals reads data-at words and the lit time the same way', () => {
  const tokens = tokensFromConfig(undefined)
  const html = `<div class="heading" data-enter="label" data-at="0">${wordsHtml("a<b it's", { at: 0.1, step: 0.15 })}</div><p><span class="w lit" data-at="1" data-lit-at="0.95" data-lit="--h-quote">two</span></p>`
  const r = hfReveals(html, { fps: 30, tokens })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['a<b', 4], ["it's", 8], ['two', 31]])
  assert.equal(r.litFrame, 29)
  assert.deepEqual(hfReveals(wordsHtml('x'), { fps: 30, tokens }), { words: [{ text: 'x', frame: 1 }], litFrame: null })
})
