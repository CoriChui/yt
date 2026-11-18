// A video in free-take mode (voice.mode "free"): script-check does not fail on words that are not in cut.json, retime and
// assemble stop with a sentence that points at yt voice free, and a video in the default mode still fails as before.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const audioCli = join(here, '..', 'audio.mjs')
const voiceCli = join(here, '..', '..', 'voice', 'voice.mjs')

function folder(voice) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-freemode-'))
  const root = join(dir, 'video')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: join(dir, 'Movies') }, ...(voice ? { voice } : {}) }))
  writeFileSync(join(root, 'words.json'), JSON.stringify([{ word: 'Honestly', start: 0.1, end: 0.5 }, { word: 'it', start: 0.5, end: 0.7 }, { word: 'works.', start: 0.7, end: 1.2 }]))
  writeFileSync(join(root, 'voiceover.txt'), 'Something else entirely.\n')
  writeFileSync(join(root, 'cut.json'), JSON.stringify({ name: 't', fps: 30, width: 320, height: 180, beats: [{ label: 'A', placeholder: 4, voice: 'Something else entirely.' }] }))
  const run = (cli, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { root, run }
}

test('lines mode still fails script-check on different words', () => {
  const v = folder(null)
  assert.equal(v.run(audioCli, 'script-check', 'words.json').status, 1)
})

test('free mode: script-check says the transcript is the voice and passes', () => {
  const v = folder({ mode: 'free' })
  const r = v.run(audioCli, 'script-check', 'words.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /free take.*3 words.*not compared with cut\.json/)
})

test('free mode: retime and assemble point at yt voice free', () => {
  const v = folder({ mode: 'free' })
  const a = v.run(audioCli, 'retime', 'words.json')
  assert.equal(a.status, 1)
  assert.match(a.stderr, /free-take mode.*voice-free\.map\.json/)
  const b = v.run(voiceCli, 'assemble')
  assert.equal(b.status, 1)
  assert.match(b.stderr, /free-take mode.*yt voice free record/)
})

test('an unknown voice mode is refused by the schema', () => {
  const v = folder({ mode: 'sometimes' })
  const r = v.run(audioCli, 'script-check', 'words.json')
  assert.notEqual(r.status, 0)
})
