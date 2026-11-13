// yt cut timeline on its own: it refuses while OBS records, and the voice loudness it needs for the music notes is measured
// once per voice file, then read from a cache under the video's output folder. Fixture files only, never the real OBS.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { runTimeline, voiceLufs } from '../build-timeline.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tl-guard-')))

test('runTimeline refuses while OBS records, with the sentence the other commands use, and writes nothing', () => {
  const dir = tmp()
  const out = path.join(dir, 'out')
  fs.mkdirSync(path.join(out, 'state'), { recursive: true })
  fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}')
  const raw = { name: 'G', fps: 30, width: 320, height: 180, media: {}, beats: [{ scene: 'S01', label: 'One', placeholder: 2 }] }
  const ctx = { root: dir, file: path.join(dir, 'cut.json'), raw, config: { paths: { output: out, outputBase: dir }, look: {} } }
  assert.throws(() => runTimeline(ctx), /^Error: OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter\. Run it after yt rec stop\.$/)
  assert.deepEqual(fs.readdirSync(out), ['state'])
  assert.ok(!fs.existsSync(path.join(dir, 'next-import.lua')))
})

test('voiceLufs measures a voice file once, then reads the cache under the output folder until the file changes', () => {
  const dir = tmp()
  const out = path.join(dir, 'out')
  const voice = path.join(dir, 'voice.wav')
  fs.writeFileSync(voice, 'one')
  let calls = 0
  const measure = () => { calls++; return -18.5 }
  assert.equal(voiceLufs({ file: voice, out, measure }), -18.5)
  assert.equal(voiceLufs({ file: voice, out, measure }), -18.5)
  assert.equal(calls, 1, 'the second build reads the cache')
  const cacheFiles = fs.readdirSync(path.join(out, 'build'))
  assert.equal(cacheFiles.length, 1)
  // a new take of the voice (other size and time) is measured again
  fs.writeFileSync(voice, 'a longer take')
  fs.utimesSync(voice, new Date(), new Date(Date.now() + 5000))
  assert.equal(voiceLufs({ file: voice, out, measure: () => { calls++; return -16 } }), -16)
  assert.equal(calls, 2)
  // a file that could not be measured is not cached, so the next build tries again
  const quiet = path.join(dir, 'quiet.wav')
  fs.writeFileSync(quiet, 'x')
  assert.equal(voiceLufs({ file: quiet, out, measure: () => { calls++; return null } }), null)
  assert.equal(voiceLufs({ file: quiet, out, measure: () => { calls++; return null } }), null)
  assert.equal(calls, 4)
  // a broken cache file is measured past, never a crash
  fs.writeFileSync(path.join(out, 'build', cacheFiles[0]), '{not json')
  assert.equal(voiceLufs({ file: voice, out, measure: () => { calls++; return -16 } }), -16)
  assert.equal(calls, 5)
})
