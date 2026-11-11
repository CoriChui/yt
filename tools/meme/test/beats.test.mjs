import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { memeBeats } from '../lib/beats.mjs'

const raw = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)
const noVoice = { ...config, voice: { ...config.voice, file: null } }
const read = readCut(raw, { config })

test('memeBeats gives timeline starts and voice ends', () => {
  const beats = memeBeats(raw, read, { config: noVoice })
  assert.equal(beats.length, raw.beats.length)
  assert.equal(beats[0].n, 1)
  assert.equal(beats[0].start, 0)
  beats.slice(0, -1).forEach((b, i) => assert.equal(b.end, beats[i + 1].start))
  assert.equal(beats[1].label, 'The timer counts down')
  assert.equal(beats[1].peak, 'reveal')
  assert.equal(beats[1].evidence, 'footage')
  assert.equal(beats[1].meme, null)
})

test('voiceEnd is start + voiceAt + words at the preview wpm, null when unvoiced', () => {
  const beats = memeBeats(raw, read, { config: noVoice })
  assert.equal(beats[0].voice, null)
  assert.equal(beats[0].voiceEnd, null)
  const words = 'It counts down, one second at a time.'.split(' ').length
  const want = beats[1].start + 0.25 + (words * 60) / config.preview.voice.wpm
  assert.ok(Math.abs(beats[1].voiceEnd - want) < 1e-9)
})

test('a timed voice uses the voice plan pieces', () => {
  const plan = () => ({ pieces: [{ beat: 2, from: 10, to: 12.5, toTimeline: (s) => s - 10 + 7 }] })
  const beats = memeBeats(raw, read, { config, plan })
  assert.ok(Math.abs(beats[1].voiceEnd - 9.5) < 1e-9)
})

test('a beat with no voiceAt starts its line at the lead', () => {
  const bare = { ...raw, beats: raw.beats.map((b) => { const { voiceAt, ...rest } = b; return rest }) }
  const beats = memeBeats(bare, readCut(bare, { config }), { config: noVoice })
  const words = 'It counts down, one second at a time.'.split(' ').length
  assert.ok(Math.abs(beats[1].voiceEnd - (beats[1].start + config.audio.lead + (words * 60) / config.preview.voice.wpm)) < 1e-9)
})
