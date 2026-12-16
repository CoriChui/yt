import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../../core/lib/project.mjs'
import { linePicture } from '../lib/picture.mjs'

const { config } = loadConfig(null)
const beat = over => ({ label: 'b', src: 'A', in: 0, dur: 2, evidence: 'footage', ...over })
const cut = beats => ({ media: { A: '/m/a.mp4' }, beats })
const run = [
  beat({ label: 'Reply', voice: 'It hit the base and ChatGPT wins.', voiceSpan: 1, dur: 5.8 }),
  beat({ label: 'HUD', dur: 3 }),
]
const word = (w, start, end) => ({ word: w, start, end })
const timedAt = at => ({
  beats: [{ start: 0, end: 5.8 }, { start: 5.8, end: 8.8 }],
  words: [[word('It', 0, 0.2), word('hit', 0.2, 0.4), word('the', 0.4, 0.5), word('base', 0.5, 0.9), word('and', at - 0.3, at), word('ChatGPT', at, at + 0.5), word('wins.', at + 0.5, at + 0.9)], null],
})

test('span: a name heard over the next beat counts when that beat shows it', () => {
  const ocr = { 2: 'CHATGPT 40%' }
  assert.deepEqual(linePicture(cut(run), { config, ocrByBeat: ocr, timed: timedAt(6.1) }), [])
})

test('span: without word times a name shown on any beat of the span passes', () => {
  assert.deepEqual(linePicture(cut(run), { config, ocrByBeat: { 2: 'CHATGPT 40%' } }), [])
})

test('span: a name heard over the first beat is not cleared by the next beat', () => {
  const r = linePicture(cut(run), { config, ocrByBeat: { 2: 'CHATGPT 40%' }, timed: timedAt(2.0) })
  assert.equal(r.length, 1)
  assert.match(r[0], /named but not on screen: ChatGPT/)
})

test('span: a name no beat of the span shows still fails', () => {
  assert.equal(linePicture(cut(run), { config, ocrByBeat: { 2: 'GEMINI' }, timed: timedAt(6.1) }).length, 1)
  assert.equal(linePicture(cut(run), { config, ocrByBeat: { 2: 'GEMINI' } }).length, 1)
})

test('span: a beat outside the span never counts', () => {
  const three = [...run, beat({ label: 'Later' })]
  assert.equal(linePicture(cut(three), { config, ocrByBeat: { 3: 'CHATGPT' } }).length, 1)
  assert.equal(linePicture(cut(three), { config, ocrByBeat: { 3: 'CHATGPT' }, timed: timedAt(6.1) }).length, 1)
})

test('span: the word window reaches 0.5 s back and 1 s on', () => {
  // said at 4.9-5.4 on beat 1: the window ends at 6.4, past the start of beat 2 (5.8), so beat 2 counts
  assert.deepEqual(linePicture(cut(run), { config, ocrByBeat: { 2: 'CHATGPT' }, timed: timedAt(4.9) }), [])
  // said at 3.0-3.5: the window ends at 4.5, short of beat 2
  assert.equal(linePicture(cut(run), { config, ocrByBeat: { 2: 'CHATGPT' }, timed: timedAt(3.0) }).length, 1)
})

test('span: with word times the first beat showing the name does not clear a word heard over the next beat', () => {
  const r = linePicture(cut(run), { config, ocrByBeat: { 1: 'ChatGPT', 2: 'GEMINI' }, timed: timedAt(7.0) })
  assert.equal(r.length, 1)
})
