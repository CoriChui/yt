import { test } from 'node:test'
import assert from 'node:assert/strict'
import { voiceEnd, estimateVoice } from '../lib/voice-estimate.mjs'
import { spokenWords } from '../lib/story.mjs'

const config = { preview: { voice: { wpm: 165 } }, audio: { lead: 0.25 } }
const words = (n) => Array.from({ length: n }, () => 'word').join(' ')
const read3 = { fps: 30, beats: [{ durSec: 2 }, { durSec: 10 }, { durSec: 4 }] }
const raw3 = { beats: [{ voice: words(20) }, { voice: words(5) }, {}] }

test('voiceEnd is start + voiceAt + words at wpm, same as the meme formula', () => {
  const b = { voice: 'It counts down, one second at a time.', voiceAt: 0.25 }
  const w = b.voice.split(' ').length
  assert.ok(Math.abs(voiceEnd(b, 3, { wpm: 165, lead: 0.25 }) - (3 + 0.25 + (w * 60) / 165)) < 1e-9)
})

test('voiceEnd uses the lead when there is no voiceAt, and null for no voice', () => {
  assert.ok(Math.abs(voiceEnd({ voice: words(11) }, 1, { wpm: 60, lead: 0.5 }) - (1 + 0.5 + 11)) < 1e-9)
  assert.equal(voiceEnd({}, 1, { wpm: 165, lead: 0.25 }), null)
  assert.equal(voiceEnd({ voice: '   ' }, 1, { wpm: 165, lead: 0.25 }), null)
})

test('voiceEnd reads numerals as spoken', () => {
  const b = { voice: 'It took 165 words and 50%.' }
  assert.ok(spokenWords(b.voice) > b.voice.split(/\s+/).length)
  assert.ok(Math.abs(voiceEnd(b, 0, { wpm: 60, lead: 0 }) - spokenWords(b.voice)) < 1e-9)
})

test('voiceEnd never gives NaN for a bad wpm', () => {
  for (const wpm of [undefined, 0, -5, NaN, 'x', null]) {
    const v = voiceEnd({ voice: words(5) }, 0, { wpm, lead: 0.25 })
    assert.ok(Number.isFinite(v))
    assert.ok(Math.abs(v - (0.25 + (5 * 60) / 165)) < 1e-9)
  }
})

test('estimateVoice flags the overrun by the formula', () => {
  const out = estimateVoice(raw3, read3, { config })
  assert.equal(out.length, 3)
  assert.equal(out[2], null)
  assert.equal(out[0].n, 1)
  assert.equal(out[0].start, 0)
  assert.equal(out[0].beatEnd, 2)
  assert.ok(Math.abs(out[0].lineStart - 0.25) < 1e-9)
  assert.ok(Math.abs(out[0].end - (0.25 + (20 * 60) / 165)) < 1e-9)
  assert.ok(Math.abs(out[0].over - (out[0].end - 2)) < 1e-9)
  assert.equal(out[1].over, 0)
  assert.equal(out[1].start, 2)
  assert.equal(out[1].beatEnd, 12)
})

test('estimateVoice stays finite with no wpm or a voiceAt past the beat end', () => {
  const raw = { beats: [{ voice: words(3), voiceAt: 9 }] }
  const read = { fps: 30, beats: [{ durSec: 2 }] }
  for (const cfg of [{}, { preview: { voice: { wpm: 0 } } }, config]) {
    const [e] = estimateVoice(raw, read, { config: cfg })
    for (const k of ['start', 'end', 'lineStart', 'beatEnd', 'over']) assert.ok(Number.isFinite(e[k]), k)
    assert.ok(e.over > 0)
  }
})
