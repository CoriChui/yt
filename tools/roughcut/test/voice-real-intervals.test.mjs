import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sha256File } from '../../audio/lib/source.mjs'
import { realVoiceIntervals } from '../lib/voice-real.mjs'

function setup(spanVoices) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-real-'))
  const rec = path.join(dir, 'voice.wav')
  fs.writeFileSync(rec, 'x')
  const words = path.join(dir, 'words.json')
  fs.writeFileSync(words, '[]')
  const st = fs.statSync(rec)
  fs.mkdirSync(path.join(dir, 'out', 'audio'), { recursive: true })
  const spans = spanVoices.map((voice, k) => ({ beat: k + 1, voice, from: 1 + k * 4, to: 3 + k * 4 }))
  fs.writeFileSync(path.join(dir, 'out', 'audio', 'retime.json'), JSON.stringify({ spans, words, wordsHash: sha256File(words), recording: { path: rec, size: st.size, mtimeMs: st.mtimeMs, sha256: sha256File(rec) }, lead: 0.25, tail: 0.3 }))
  const config = { voice: { file: rec }, paths: { output: path.join(dir, 'out') }, audio: { lead: 0.25, tail: 0.3, joinGapSec: 0.1, snapToPauses: false }, timeline: { fps: 30, width: 1920, height: 1080 } }
  return { dir, config }
}
const cut = (voices) => ({ fps: 30, beats: voices.map((voice, i) => ({ type: 'footage', src: 'A', in: 0, dur: 4, label: `b${i + 1}`, ...(voice ? { voice } : {}) })), media: { A: '/x/run.mp4' } })

test('real intervals place each heard line on the timeline', () => {
  const { dir, config } = setup(['one two', 'three four'])
  const r = realVoiceIntervals(cut(['one two', 'three four']), { config, root: dir })
  assert.ok(r)
  assert.ok(r[1][1] - r[1][0] > 1.9 && r[1][1] - r[1][0] < 2.1)
  assert.ok(r[2][0] > r[1][1])
})

test('a changed line is left out, the others stay real', () => {
  const { dir, config } = setup(['one two', 'three four'])
  const r = realVoiceIntervals(cut(['one two', 'five six']), { config, root: dir })
  assert.ok(r?.[1])
  assert.equal(r[2], undefined)
})

test('no voice file or no timing gives null', () => {
  const { dir, config } = setup(['a'])
  assert.equal(realVoiceIntervals(cut(['a']), { config: { ...config, voice: {} }, root: dir }), null)
  fs.rmSync(path.join(dir, 'out', 'audio', 'retime.json'))
  assert.equal(realVoiceIntervals(cut(['a']), { config, root: dir }), null)
})
