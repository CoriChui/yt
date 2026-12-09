// Captions to text, and the narrator measures: pace, sentences, person, and the lexicon against a talk.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { captionFile, captionFiles, captionText, parseVtt } from '../lib/captions.mjs'
import { lexicon, lexiconText, pace, paceText, videoPace } from '../lib/measure.mjs'

// A rolling auto-caption: each cue repeats the line before and adds the new words with timing tags.
const ROLLING = `WEBVTT
Kind: captions
Language: en

00:00:00.000 --> 00:00:02.000 align:start position:0%

I<00:00:00.200><c> made</c><00:00:00.400><c> a</c><00:00:00.600><c> game.</c>

00:00:02.000 --> 00:00:02.010 align:start position:0%
I made a game.


00:00:02.010 --> 00:00:04.000 align:start position:0%
I made a game.
It<00:00:02.300><c> was</c><00:00:02.600><c> kind</c><00:00:02.800><c> of</c><00:00:03.000><c> bad.</c> [Music]

00:00:04.000 --> 00:00:06.000 align:start position:0%
It was kind of bad. [Music]
&gt;&gt; So I fixed it, and then it worked.
`

const PLAIN = `WEBVTT

1
00:00:10.000 --> 00:00:20.000
this is the base and this is the plan

2
00:00:20.000 --> 00:00:40.000
we built it and it was kind of fine i think
`

function caps(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-caps-')))
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t)
  return dir
}

test('a rolling auto-caption reads once, without tags, repeats, [Music] or >> marks', () => {
  assert.equal(captionText(ROLLING), 'I made a game. It was kind of bad. So I fixed it, and then it worked.')
  const cues = parseVtt(ROLLING)
  assert.equal(cues[0].start, 0)
  assert.equal(cues.at(-1).end, 6)
  assert.equal(captionText(PLAIN), 'this is the base and this is the plan we built it and it was kind of fine i think')
})

test('caption file names: channel (dots allowed), id, language; en-orig wins over en', () => {
  assert.deepEqual(captionFile('/x/Brainless..ekOp35B1Bdg.en-orig.vtt'), { channel: 'Brainless.', id: 'ekOp35B1Bdg', lang: 'en-orig' })
  assert.deepEqual(captionFile('PolyMars.IGLVagsaTwc.en.vtt'), { channel: 'PolyMars', id: 'IGLVagsaTwc', lang: 'en' })
  assert.equal(captionFile('notes.txt'), null)
  const dir = caps({ 'A.aaaaaaaaaaa.en.vtt': PLAIN, 'A.aaaaaaaaaaa.en-orig.vtt': ROLLING, 'B.bbbbbbbbbbb.en.vtt': PLAIN, 'readme.md': 'x' })
  const got = captionFiles([dir])
  assert.deepEqual(got.map((f) => [f.channel, f.id, path.basename(f.file)]), [['A', 'aaaaaaaaaaa', 'A.aaaaaaaaaaa.en-orig.vtt'], ['B', 'bbbbbbbbbbb', 'B.bbbbbbbbbbb.en.vtt']])
})

test('one video\'s pace: words a minute, marks, sentence length only when punctuated, first person, the first two sentences', () => {
  const r = videoPace(ROLLING)
  assert.equal(r.words, 17)
  assert.equal(r.sec, 6)
  assert.equal(r.wpm, 170)
  assert.equal(r.punctuated, true)
  assert.equal(r.wordsPerSentence, 5.7)
  assert.equal(r.firstPerson, 117.6)
  assert.deepEqual(r.firstSentences, ['I made a game.', 'It was kind of bad.'])
  const p = videoPace(PLAIN)
  assert.equal(p.wpm, 40)
  assert.equal(p.punctuated, false)
  assert.equal(p.wordsPerSentence, null)
  assert.equal(p.firstSentences, null)
  assert.match(p.opening, /^this is the base/)
})

test('the field: per channel averages, the median channel, the range, and who sits inside a target range', () => {
  const dir = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': ROLLING, 'A.aaaaaaaaaab.en-orig.vtt': ROLLING, 'B.bbbbbbbbbbb.en.vtt': PLAIN })
  const r = pace(captionFiles([dir]), { range: [150, 170] })
  assert.deepEqual(r.channels.map((c) => [c.channel, c.videos, c.wpm]), [['A', 2, 170], ['B', 1, 40]])
  assert.deepEqual([r.field.channels, r.field.videos, r.field.medianWpm, r.field.minWpm, r.field.maxWpm], [2, 3, 105, 40, 170])
  assert.deepEqual(r.field.inRange, ['A'])
  const t = paceText(r)
  assert.match(t, /A +2 videos +170 wpm/)
  assert.match(t, /median channel 105 wpm \(40 to 170\); inside 150-170: A/)
})

test('the lexicon: markers per 1,000 words by group, n-grams by how many channels use them, and a talk beside them', () => {
  const dir = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': ROLLING, 'B.bbbbbbbbbbb.en.vtt': PLAIN })
  const r = lexicon(captionFiles([dir]), { minChannels: 2, talk: 'This is the base. I think it was kind of fine.' })
  assert.deepEqual(r.field, { channels: 2, videos: 2, words: 37 })
  assert.equal(r.markers.person.i, 81.1)
  assert.equal(r.markers.softeners['kind of'], 54.1)
  assert.equal(r.markers.pointing['this is'], 54.1)
  assert.equal(r.markerChannels.softeners['kind of'], 2)
  assert.equal(r.markerChannels.tense['it was'], 2)
  assert.ok(r.ngrams['2'].some((g) => g.gram === 'kind of' && g.channels === 2))
  assert.ok(!r.ngrams['2'].some((g) => g.gram === 'a game'), 'one channel only')
  assert.equal(r.talk.words, 11)
  assert.equal(r.talk.markers.pointing['this is'], 90.9)
  const t = lexiconText(r)
  assert.match(t, /2 channels, 2 videos, 37 words; talk 11 words/)
  assert.match(t, /kind of +54\.1 \| +90\.9/)
})

test('the lexicon of a saved style can stand in for the captions', () => {
  const saved = lexicon(captionFiles([caps({ 'A.aaaaaaaaaaa.en-orig.vtt': ROLLING })]), { minChannels: 1 })
  const r = lexicon([], { field: saved, talk: 'I made it.' })
  assert.deepEqual(r.field, saved.field)
  assert.equal(r.markers.person.i, saved.markers.person.i)
  assert.equal(r.talk.words, 3)
})

test('phrases: how many channels say each candidate, with where and a short quote, for the bank', async () => {
  const { phrases } = await import('../lib/measure.mjs')
  const dir = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': ROLLING, 'B.bbbbbbbbbbb.en.vtt': PLAIN })
  const r = phrases(captionFiles([dir]), ['kind of', 'I fixed it', 'never said'], { around: 3 })
  assert.deepEqual(r.map((p) => [p.phrase, p.channels, p.hits]), [['kind of', 2, 2], ['I fixed it', 1, 1], ['never said', 0, 0]])
  const fix = r[1].examples[0]
  assert.deepEqual([fix.channel, fix.id, fix.t], ['A', 'aaaaaaaaaaa', '0:04'])
  assert.equal(fix.quote, 'of bad. So I fixed it, and then it')
  assert.equal(fix.url, 'https://www.youtube.com/watch?v=aaaaaaaaaaa&t=4s')
})

test('the lexicon counts "i mean" and "you know" as the talk group', () => {
  const dir = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nI mean, it works, you know. It works.\n' })
  const r = lexicon(captionFiles([dir]), {})
  assert.equal(r.markers.talk['i mean'], 125)
  assert.equal(r.markers.talk['you know'], 125)
  assert.equal(r.markerChannels.talk['i mean'], 1)
})
