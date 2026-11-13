// The reveal-parity probe: when each word of a real Remotion scene first shows, frame by frame, and when the HyperFrames page
// schedules the same word. Tasks 8 to 10 compare the two for Card, Lines and Quote.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { VISIBLE, assertParity, firstVisibleFrame, hfReveals, lastStretch, markupWords, remotionReveals, sceneProps } from './helpers/reveal-parity.mjs'
import { headingHtml, wordsHtml } from '../hf/_shared/kit.mjs'
import { tokensFromConfig } from '../lib/kit/tokens.mjs'

const slow = { timeout: 120000 }
const tokens = tokensFromConfig(undefined)
const pairs = r => r.words.map(w => [w.text, w.frame])
// the reviewer's voice case: a repeated word, punctuation, a word at 0 and a word not heard ("never")
const VOICE_TEXT = 'the the plan, never works'
const VOICE = [{ word: 'The', at: 0 }, { word: 'the', at: 0.5 }, { word: 'plan,', at: 0.9 }, { word: 'works', at: 1.4 }]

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

test('a word in the markup is as visible as its own opacity times every parent opacity', () => {
  const html = '<div style="opacity:0.5"><div><span style="display:inline-block;opacity:0.5">a</span></div></div><span style="display:inline-block;opacity:0.25;color:red">b</span><img src="x"/><span style="display:inline-block">c</span><span>d</span>'
  assert.deepEqual(markupWords(html), [{ text: 'a', opacity: 0.25, colour: false }, { text: 'b', opacity: 0.25, colour: true }, { text: 'c', opacity: 1, colour: false }])
  assert.equal(markupWords('<div style="opacity:0"><span style="display:inline-block;opacity:1">a</span></div>')[0].opacity, 0)
})

test('each frame must hold the last stretch of the last frame\'s words, or the probe stops', () => {
  const ref = ['a', 'b', 'a'].map(text => ({ text }))
  assert.deepEqual(lastStretch(['b', 'a'].map(text => ({ text })), ref, 3), [1, 2])
  assert.deepEqual(lastStretch([], ref, 0), [])
  assert.throws(() => lastStretch([{ text: 'b' }], ref, 2), /frame 2/)
  assert.throws(() => lastStretch([{ text: 'a' }, { text: 'a' }], ref, 1), /frame 1/)
})

test('the probe reads a Remotion Lines line with its own at', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'Two words', at: 1 }] }, { seconds: 2 }), { fps: 30, seconds: 2 })
  assert.deepEqual(pairs(r), [['Two', 31], ['words', 32]])
  assert.equal(r.litFrame, null)
})

test('the probe reads when a Remotion Quote lights its phrase, and which words light', slow, async () => {
  const props = sceneProps({ text: 'one two', who: 'A', source: 's', highlight: ['two'], wps: 4 }, { seconds: 2 })
  const r = await remotionReveals('Quote', props, { fps: 30, seconds: 2 })
  assert.deepEqual(pairs(r), [['one', 13], ['two', 20]])
  assert.deepEqual(r.words.map(w => w.lit), [false, true])
  assert.equal(r.litFrame, 29)
})

test('the probe keeps Card heading words in page order while their entrance is not drawn yet, repeated words too', slow, async () => {
  const r = await remotionReveals('Card', sceneProps({ heading: 'Hi there', lines: [{ text: 'Go' }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(pairs(r), [['Hi', 4], ['there', 5], ['Go', 8]])
  const rep = await remotionReveals('Card', sceneProps({ heading: 'the plan', lines: [{ text: 'the the plan', at: 0 }] }, { seconds: 2 }), { fps: 30, seconds: 2 })
  assert.deepEqual(pairs(rep), [['the', 4], ['plan', 5], ['the', 1], ['the', 2], ['plan', 4]])
})

test('the probe unescapes HTML characters in Remotion words, and keeps the empty word of a double space', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'a<b & it\'s "q"', at: 0 }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(pairs(r), [['a<b', 1], ['&', 2], ["it's", 4], ['"q"', 6]])
  const two = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'a  b', at: 0 }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(pairs(two), [['a', 1], ['', 2], ['b', 4]])
})

test('a word that never shows inside the shot has no frame', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'late', at: 5 }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  assert.deepEqual(r.words, [{ text: 'late', frame: null, lit: false }])
})

test('voice times that only partly match the text: Lines', slow, async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: VOICE_TEXT }], times: VOICE }, { seconds: 3 }), { fps: 30, seconds: 3 })
  // "never" is not heard, so the line keeps its own start from the first voice word and its words follow 0.06 s apart
  assert.deepEqual(pairs(r), [['the', 1], ['the', 2], ['plan,', 4], ['never', 6], ['works', 8]])
})

test('voice times that only partly match the text: Quote', slow, async () => {
  const props = sceneProps({ text: VOICE_TEXT, who: 'A', source: 's', highlight: ['works'], times: VOICE }, { seconds: 4 })
  const r = await remotionReveals('Quote', props, { fps: 30, seconds: 4 })
  assert.deepEqual(r.words.map(w => w.frame), [1, 11, 23, 28, 38])
  assert.deepEqual(r.words.map(w => w.lit), [false, false, false, false, true])
  assert.equal(r.litFrame, 47)
})

test('hfReveals reads data-at words, the lit time and the lit words the same way', () => {
  const html = `<div class="heading" data-enter="label" data-at="0">${wordsHtml("a<b it's", { at: 0.1, step: 0.15 })}</div><p><span class="w lit" data-at="1" data-lit-at="0.95" data-lit="--h-quote">two</span></p>`
  const r = hfReveals(html, { fps: 30, tokens, seconds: 2 })
  assert.deepEqual(pairs(r), [['a<b', 4], ["it's", 8], ['two', 31]])
  assert.deepEqual(r.words.map(w => w.lit), [false, false, true])
  assert.equal(r.litFrame, 29)
  assert.deepEqual(hfReveals(wordsHtml('x'), { fps: 30, tokens, seconds: 1 }), { words: [{ text: 'x', frame: 1, lit: false }], litFrame: null })
})

test('hfReveals lights the words the browser colours: data-lit-at on the word or a parent, never the class alone', () => {
  const lit = (at, text) => `<span class="w" data-at="0" data-lit-at="${at}" data-lit="--h-quote">${text}</span>`
  // the class is not what the browser colours: a word with class lit and no data-lit-at stays unlit
  const wrong = hfReveals(`<span class="w lit" data-at="0">a</span>${lit(0.5, 'b')}`, { fps: 30, tokens, seconds: 2 })
  assert.deepEqual(wrong.words.map(w => w.lit), [false, true])
  const parent = hfReveals(`<span data-lit-at="0.5" data-lit="--h-quote">${wordsHtml('c d')}</span>${wordsHtml('e')}`, { fps: 30, tokens, seconds: 2 })
  assert.deepEqual(parent.words.map(w => w.lit), [true, true, false])
  assert.equal(parent.litFrame, 16)
})

test('hfReveals takes the earliest lit frame over the page, not the first in page order', () => {
  const lit = (at, text) => `<span class="w" data-at="0" data-lit-at="${at}" data-lit="--h-quote">${text}</span>`
  const r = hfReveals(`${lit(1, 'a')} ${lit(0.5, 'b')} ${lit(3, 'c')}`, { fps: 30, tokens, seconds: 2 })
  assert.equal(r.litFrame, 16)
  assert.deepEqual(r.words.map(w => w.lit), [true, true, false], 'a word that lights after the shot ends is not lit')
})

test('hfReveals waits for a parent entrance or fade, and has no frame past the end of the shot', () => {
  const late = `<div data-enter="label" data-at="0.5">${wordsHtml('Hi', { at: 0.1 })}</div><div data-fade-at="1"><b>${wordsHtml('yo', { at: 0 })}</b></div>`
  assert.deepEqual(pairs(hfReveals(late, { fps: 30, tokens, seconds: 2 })), [['Hi', 16], ['yo', 31]])
  // a show is a step that lands on the frame exactly at its time, as the browser does (hf-kit.test.mjs) and Remotion's t >= s
  assert.deepEqual(pairs(hfReveals(`<span data-show-at="0.4">${wordsHtml('q')}</span>`, { fps: 30, tokens, seconds: 2 })), [['q', 12]])
  const end = `${wordsHtml('in out', { at: 0.5, step: 1 })}<span class="w lit" data-at="0" data-lit-at="1.5" data-lit="--h-quote">z</span>`
  const r = hfReveals(end, { fps: 30, tokens, seconds: 1 })
  assert.deepEqual(pairs(r), [['in', 16], ['out', null], ['z', 1]])
  assert.equal(r.litFrame, null)
  assert.equal(r.words[2].lit, false, 'a word that would light after the shot ends is not lit')
  assert.throws(() => hfReveals(late, { fps: 30, tokens }), /seconds/)
})

test('assertParity passes on the same reveals and fails on a late heading entrance, a lone null or a different lit word', slow, async () => {
  const remo = await remotionReveals('Card', sceneProps({ heading: 'Hi there', lines: [{ text: 'Go' }] }, { seconds: 1 }), { fps: 30, seconds: 1 })
  const good = hfReveals(`${headingHtml('Hi there')}${wordsHtml('Go', { at: 0.25 })}`, { fps: 30, tokens, seconds: 1 })
  assertParity(remo, good, 'card')
  const late = hfReveals(`${headingHtml('Hi there', { at: 0.5 })}${wordsHtml('Go', { at: 0.25 })}`, { fps: 30, tokens, seconds: 1 })
  assert.throws(() => assertParity(remo, late, 'card'), /card.*Hi/s)
  const lateEnter = hfReveals(`<div data-enter="label" data-at="0.5">${wordsHtml('Hi there', { at: 0.1, step: 0.05 })}</div>${wordsHtml('Go', { at: 0.25 })}`, { fps: 30, tokens, seconds: 1 })
  assert.throws(() => assertParity(remo, lateEnter, 'card'), /Hi/)
  const w = (text, frame, lit = false) => ({ text, frame, lit })
  assertParity({ words: [w('a', 3), w('b', null)], litFrame: null }, { words: [w('a', 3), w('b', null)], litFrame: null }, 'both null')
  assert.throws(() => assertParity({ words: [w('a', null)], litFrame: null }, { words: [w('a', null)], litFrame: null }, 'none'), /none.*no word shows/s)
  assert.throws(() => assertParity({ words: [], litFrame: null }, { words: [], litFrame: null }, 'empty'), /empty.*no word shows/s)
  assert.throws(() => assertParity({ words: [w('a', 3)], litFrame: null }, { words: [w('a', null)], litFrame: null }, 'one null'), /one null/)
  assert.throws(() => assertParity({ words: [w('a', 3)], litFrame: 5 }, { words: [w('a', 3)], litFrame: null }, 'lit'), /lit/)
  assert.throws(() => assertParity({ words: [w('a', 3, true), w('b', 4)], litFrame: 5 }, { words: [w('a', 3), w('b', 4, true)], litFrame: 5 }, 'which'), /which/)
  assert.throws(() => assertParity({ words: [w('a', 3)], litFrame: null }, { words: [w('a', 3), w('b', 4)], litFrame: null }, 'count'), /count/)
})
