// The passage bank: stretches of real talk cut from caption files, tagged by situation, with a held-out set for the judge.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { captionFiles } from '../lib/captions.mjs'
import { buildPassages, cutPassages, loadPassages, normalizeTalk, passagesText, situationOf } from '../lib/passages.mjs'

const ts = (s) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}.000`
/** A caption of cues five seconds long, one after the other; gaps: [cue index, seconds of silence before it]. */
const vtt = (texts, gaps = {}) => {
  let t = 0
  const cues = texts.map((x, i) => {
    t += gaps[i] ?? 0
    const c = `${ts(t)} --> ${ts(t + 5)}\n${x}\n`
    t += 5
    return c
  })
  return `WEBVTT\n\n${cues.join('\n')}`
}
const cue = (i) => `so i was looking at the thing number ${i} and i thought it was kind of fine you know and i said look at that`
function caps(videos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-passages-'))
  for (const [name, text] of Object.entries(videos)) fs.writeFileSync(path.join(dir, name), text)
  return captionFiles([dir])
}

test('situations: where it sits in the video and what it says', () => {
  const at = (text, startSec, totalSec = 600) => situationOf(text, { startSec, totalSec })
  assert.equal(at('hello this is the game', 10), 'setup')
  assert.equal(at('thanks for watching and see you next time', 560), 'ending')
  assert.equal(at('it broke and the bug was wrong and nothing worked, it crashed', 200), 'failure')
  assert.equal(at('and finally it works, i fixed it, there we go', 300), 'comeback')
  assert.equal(at('but then it turns out the dog was dead, wait', 300), 'turn')
  assert.equal(at('overall honestly it looks good, not bad', 300), 'verdict')
  assert.equal(at('i put the tower on the left side', 300), 'build')
})

test('cut passages are runs of cues that follow each other, 20 to 60 seconds', () => {
  const files = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': vtt(Array.from({ length: 30 }, (_, i) => cue(i)), { 15: 30 }) })
  const out = cutPassages(files, {})
  assert.ok(out.length >= 3)
  for (const p of out) {
    assert.ok(p.sec >= 20 && p.sec <= 60, `${p.sec} s`)
    assert.equal(p.channel, 'A')
    assert.equal(p.video, 'aaaaaaaaaaa')
    assert.match(p.t, /^\d+:\d{2}$/)
  }
  // no passage runs across the 30 s of silence before cue 15 (at 75 s + 30)
  assert.ok(out.every((p) => !(p.startSec < 100 && p.startSec + p.sec > 105)))
})

test('the bank spreads over channels and situations, marks a held-out set, and is the same twice', () => {
  const files = caps({
    'A.aaaaaaaaaaa.en-orig.vtt': vtt(Array.from({ length: 80 }, (_, i) => cue(i))),
    'B.bbbbbbbbbbb.en-orig.vtt': vtt(Array.from({ length: 80 }, (_, i) => cue(i + 100))),
    'C.ccccccccccc.en-orig.vtt': vtt(Array.from({ length: 80 }, (_, i) => cue(i + 200))),
  })
  const a = buildPassages(files, { n: 12 })
  assert.deepEqual(validate('voice-passages', a), [])
  assert.equal(a.passages.length, 12)
  assert.deepEqual(a, buildPassages(files, { n: 12 }))
  assert.equal(new Set(a.passages.map((p) => p.channel)).size, 3)
  const hold = a.passages.filter((p) => p.holdout)
  assert.ok(hold.length >= 3 && hold.length <= 6, `${hold.length} held out`)
  assert.deepEqual(a.passages.map((p) => p.id), a.passages.map((_, i) => `p${String(i + 1).padStart(3, '0')}`))
})

test('the owner sample is a passage of its own, never held out', () => {
  const files = caps({ 'A.aaaaaaaaaaa.en-orig.vtt': vtt(Array.from({ length: 40 }, (_, i) => cue(i))) })
  const b = buildPassages(files, { n: 4, owner: 'Honestly, I never built a city so I tried it.' })
  const o = b.passages.filter((p) => p.owner)
  assert.equal(o.length, 1)
  assert.equal(o[0].holdout, undefined)
  assert.equal(o[0].channel, 'owner')
})

test('the writer sees the passages that are not held out, by situation', () => {
  const list = [
    { id: 'p001', situation: 'failure', channel: 'A', t: '1:00', sec: 30, words: 4, text: 'it broke again' },
    { id: 'p002', situation: 'failure', channel: 'B', t: '2:00', sec: 30, words: 3, text: 'held out one', holdout: true },
    { id: 'p003', situation: 'setup', channel: 'C', t: '0:10', sec: 30, words: 3, text: 'so this game', owner: true },
  ]
  const all = passagesText(list)
  assert.match(all, /p001 \[failure\] A 1:00/)
  assert.match(all, /it broke again/)
  assert.doesNotMatch(all, /held out one/)
  assert.match(all, /the owner's own take/)
  assert.doesNotMatch(passagesText(list, { situation: 'failure' }), /so this game/)
  assert.throws(() => passagesText(list, { situation: 'nope' }), /no situation "nope"/)
})

test('loading a passage file refuses a broken one in one line', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-passages-')), 'passages.json')
  assert.throws(() => loadPassages(f), /no passage bank at/)
  fs.writeFileSync(f, '{"version":1,"passages":[{"id":"x"}]}')
  assert.throws(() => loadPassages(f), /passages\.json/)
})

test('the one normalizer: digits, dollar amounts and clock times as words, chat gpt joined, um and uh gone, brackets dropped', () => {
  assert.equal(normalizeTalk('It took 3:05 and $1,112, um, Chat GPT said [music] uh 7 things'), 'it took three five and one thousand one hundred twelve dollars chatgpt said seven things')
  assert.equal(normalizeTalk('chat-gpt and gpt-5'), 'chatgpt and gpt five')
  assert.equal(normalizeTalk('a 20 b 105 c 2500'), 'a twenty b one hundred five c two thousand five hundred')
})

test('normalizing makes our lines and real captions look alike: lower case, no punctuation, one space', () => {
  assert.equal(normalizeTalk('So, I   built it. It’s "fine"!\n\nReally?'), "so i built it it's fine really")
})
