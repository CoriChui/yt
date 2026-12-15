import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeStory, STORY_RULES } from '../lib/story.mjs'

const words = (n) => Array.from({ length: n }, () => 'word').join(' ')
const clip = (o) => ({ type: 'footage', src: 'A', in: 0, dur: 10, shows: 'artifact', ...o })
const run = (beats, opt = {}) => analyzeStory({ story: { thresholds: { silenceLongSec: 5, openingSec: 0 } }, media: { A: '/x/run.mp4' }, beats }, { thresholds: { silenceLongSec: 5, openingSec: 0 }, ...opt })
const of = (r, rule) => r.findings.filter((f) => f.rule === rule)

test('voice-overlap is a registered rule', () => assert.ok(STORY_RULES.includes('voice-overlap')))

test('long-silence uses the real heard interval, not the word-count estimate', () => {
  // the estimate for 40 words is about 14.5 s, which fills a 20 s beat except 5.2 s; the real line is only 2 s long
  const beats = [clip({ dur: 20, voice: words(40) })]
  const est = run(beats)
  assert.equal(of(est, 'long-silence').length, 1) // 5.2 s of estimated tail
  const real = run(beats, { voiceReal: { 1: [0.3, 2.3] } })
  const f = of(real, 'long-silence')
  assert.equal(f.length, 1)
  assert.match(f[0].detail, /17\.7 s/)
})

test('a beat with no real interval keeps its estimate while the others use the real one', () => {
  const beats = [clip({ dur: 10, voice: words(10) }), clip({ dur: 10, voice: words(40) })]
  const r = run(beats, { voiceReal: { 1: [0.3, 9.9] } })
  // beat 2 estimated: from 10.25 for ~14.5 s, so no silence over 5 s anywhere
  assert.equal(of(r, 'long-silence').length, 0)
})

test('voice-overlap: two heard lines talking over each other warn, and error in a final', () => {
  const beats = [clip({ dur: 6, voice: words(5) }), clip({ dur: 6, voice: words(5) })]
  const real = { 1: [0.3, 6.6], 2: [6.2, 11] }
  const r = run(beats, { voiceReal: real })
  const f = of(r, 'voice-overlap')
  assert.equal(f.length, 1)
  assert.equal(f[0].level, 'warn')
  assert.match(f[0].detail, /beat 1/)
  assert.equal(of(run(beats, { voiceReal: real, final: true }), 'voice-overlap')[0].level, 'error')
})

test('voice-overlap stays quiet for a small overlap, a clean join, and with no real voice', () => {
  const beats = [clip({ dur: 6, voice: words(5) }), clip({ dur: 6, voice: words(5) })]
  assert.equal(of(run(beats, { voiceReal: { 1: [0.3, 6.1], 2: [6.0, 11] } }), 'voice-overlap').length, 0)
  assert.equal(of(run(beats, { voiceReal: { 1: [0.3, 5], 2: [6.2, 11] } }), 'voice-overlap').length, 0)
  assert.equal(of(run(beats), 'voice-overlap').length, 0)
})
