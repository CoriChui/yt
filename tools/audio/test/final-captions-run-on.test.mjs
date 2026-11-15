// Final captions for run-on lines: a line with voiceSpan is captioned across its group, and a pair's two halves are not
// broken into two cues at the cut.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { finalCaptions } from '../lib/final-captions.mjs'

const { config: defaults } = loadConfig(null)
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))
const span = (beat, voice, words) => ({ beat, voice, from: words[0].start, to: words.at(-1).end })
const OPT = { lead: 0.25, tail: 0.3, slack: 0.2 }
const caps = (cut, words, spans) => finalCaptions(words, cut, readCut(cut, { config: defaults }), spans, OPT)

test('a short pair is one caption that runs across the cut', () => {
  const FIRST = 'For sound, I asked,'
  const SECOND = 'plus a test screen.'
  const a = say(FIRST, 0.5)
  const b = say(SECOND, 2.8)
  const cut = (pair) => ({
    name: 't',
    fps: 30,
    beats: [
      { label: 'Sound', placeholder: 2, voice: FIRST, voiceAt: 0.25 },
      { label: 'Screen', placeholder: 2, voice: SECOND, ...(pair ? { voiceContinues: true } : { voiceAt: 0.25 }) },
    ],
  })
  const r = caps(cut(true), [...a, ...b], [span(1, FIRST, a), span(2, SECOND, b)])
  assert.equal(r.cues.length, 1, JSON.stringify(r.cues))
  assert.ok(r.cues[0].start < 2 && r.cues[0].end > 2.2, 'it starts before the cut and ends well after it')
  assert.equal(r.dropped.length, 0)
  // the same lines without the pair: two cues, cut at the beat
  assert.equal(caps(cut(false), [...a, ...b], [span(1, FIRST, a), span(2, SECOND, b)]).cues.length, 2)
})

test('a line with voiceSpan is captioned past its first beat, up to its group end', () => {
  const TWELVE = 'Then I got through rooms two and three and made it out.'
  const w = say(TWELVE, 1, 0.45)
  const cut = (spanned) => ({
    name: 't',
    fps: 30,
    beats: [
      { label: 'Room 2', placeholder: 1.5, voice: TWELVE, voiceAt: 0.25, ...(spanned ? { voiceSpan: 3 } : {}) },
      { label: 'Room 3', placeholder: 1.5 },
      { label: 'Room 4', placeholder: 1.5 },
      { label: 'Room 5', placeholder: 1.5 },
    ],
  })
  const r = caps(cut(true), w, [span(1, TWELVE, w)])
  const last = r.cues.at(-1)
  assert.ok(Math.abs(last.end - 5.5) < 0.05, `${last.end}`)
  assert.ok(r.cues.every((c) => c.end <= 6 + 0.2))
  // without voiceSpan the captions are cut at every beat
  const alone = caps(cut(false), w, [span(1, TWELVE, w)])
  assert.ok(alone.cues.length > r.cues.length)
})
