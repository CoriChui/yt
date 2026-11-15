// Marking the beats spoken in the owner's clone: which beats the sidecar of voice.file names, --write, and lint's two
// errors (a missing mark, a vendor word in the mark). Also: a clone reading is not a draft voice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { draftVoiceProblems } from '../../core/lib/draft-voice.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { lint } from '../../roughcut/lib/lint.mjs'
import { cloneMarkProblems, clonedLines, markCloned, SYNTHETIC_CLONE, unmarkedCloned } from '../lib/clone-mark.mjs'

const { config: defaults } = loadConfig(null)
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-mark-')))
const story = { artifact: 'a timer', use: 'it counts down', claim: 'it rings on time' }
const cut = () => ({
  name: 'Sample', media: { A: '/m/a.mp4' }, story,
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 6, shows: 'artifact', built: true, goal: true, peak: 'reveal', voice: 'It  rings.' },
    { label: 'Build', src: 'A', in: 10, dur: 6, shows: 'process', peak: 'fail', voice: 'Then it broke.', synthetic: SYNTHETIC_CLONE },
    { label: 'Ring', src: 'A', in: 20, dur: 6, shows: 'artifact', peak: 'reveal', voice: 'A line I read myself.' },
  ],
})

/** A video folder whose voice.file has a sidecar; clone: false writes the booth's kind (no clone marker). */
function folder({ clone = true, lines = ['It rings.', 'Then it broke.'] } = {}) {
  const dir = tmp()
  const root = path.join(dir, 'video')
  const audio = path.join(dir, 'out', 'audio')
  fs.mkdirSync(root)
  fs.mkdirSync(audio, { recursive: true })
  const name = clone ? 'voice-clone' : 'voice-assembled'
  fs.writeFileSync(path.join(audio, `${name}.json`), JSON.stringify(clone ? { clone: true, mode: 'read', lines: lines.map((line, i) => ({ n: i + 1, beat: i + 1, label: cut().beats[i].label, line })) } : { lines: [{ n: 1, slug: 'hook' }], pieces: [] }))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: path.join(dir, 'out') }, voice: { file: path.join(audio, `${name}.loud.wav`) } }))
  fs.writeFileSync(path.join(root, 'cut.json'), `${JSON.stringify(cut(), null, 2)}\n`)
  return { root, config: loadConfig(root).config }
}

test('clonedLines: the lines of the sidecar of voice.file when it is a clone; none for the booth reading or no voice.file', () => {
  const v = folder()
  assert.deepEqual(clonedLines({ config: v.config, root: v.root }), [{ beat: 1, label: 'Hook', line: 'It rings.' }, { beat: 2, label: 'Build', line: 'Then it broke.' }])
  const booth = folder({ clone: false })
  assert.deepEqual(clonedLines({ config: booth.config, root: booth.root }), [])
  assert.deepEqual(clonedLines({ config: defaults, root: v.root }), [])
})

test('unmarkedCloned lists only cloned beats with no synthetic; markCloned adds it to those only', () => {
  const raw = cut()
  const lines = ['It rings.', 'Then it broke.']
  assert.deepEqual(unmarkedCloned(raw, lines), [0])
  const marked = markCloned(raw, [0])
  assert.equal(marked.beats[0].synthetic, SYNTHETIC_CLONE)
  assert.equal(marked.beats[2].synthetic, undefined)
  assert.equal(raw.beats[0].synthetic, undefined, 'the input is not changed')
  assert.deepEqual(unmarkedCloned(marked, lines), [])
})

test('a beat edited after the clone is still cloned: matched on the sidecar beat, never silently clean', () => {
  const v = folder()
  const raw = JSON.parse(fs.readFileSync(path.join(v.root, 'cut.json'), 'utf8'))
  raw.beats[0].voice = 'It rings twice.'
  const lines = clonedLines({ config: v.config, root: v.root })
  assert.deepEqual(unmarkedCloned(raw, lines), [0])
  const where = (i) => `beat ${i + 1}`
  const p = cloneMarkProblems(raw, { lines, where })
  assert.equal(p.length, 1)
  assert.match(p[0], /^beat 1: the line is in the owner's cloned voice and has no synthetic mark; its text changed since the clone \(the clone says "It rings\."\): re-run yt voice clone, or run yt voice clone mark --write to confirm/)
  // a beat inserted before it: the label still finds it
  raw.beats.unshift({ label: 'Cold open', src: 'A', in: 30, dur: 2, shows: 'process', voice: 'Wait.' })
  assert.deepEqual(unmarkedCloned(raw, lines), [1])
  // marked: no longer a problem
  assert.deepEqual(cloneMarkProblems(markCloned(raw, [1]), { lines, where }), [])
})

test('cloneMarkProblems: a missing mark and a vendor word in a mark are errors naming the beat', () => {
  const raw = cut()
  raw.beats[2].synthetic = 'an elevenlabs voice'
  const where = (i) => `beat ${i + 1}`
  const p = cloneMarkProblems(raw, { lines: ['It rings.'], vendorNames: defaults.packaging.vendorNames, where })
  assert.equal(p.length, 2)
  assert.match(p[0], /^beat 1: the line is in the owner's cloned voice and has no synthetic mark; run yt voice clone mark --write/)
  assert.match(p[1], /^beat 3: synthetic names "ElevenLabs"/)
  assert.deepEqual(cloneMarkProblems(cut(), { lines: [], vendorNames: ['Opus'], where }), [])
  // whole words only: "opuses" is not the word
  const ok = cut()
  ok.beats[1].synthetic = 'magnum opuses'
  assert.deepEqual(cloneMarkProblems(ok, { lines: [], vendorNames: ['Opus'], where }), [])
})

test('lint: a cloned beat with no mark is a problem; the booth reading adds none', () => {
  const v = folder()
  const raw = JSON.parse(fs.readFileSync(path.join(v.root, 'cut.json'), 'utf8'))
  const p = lint(raw, { config: v.config, root: v.root }).problems.filter((x) => /cloned voice|synthetic names/.test(x))
  assert.equal(p.length, 1)
  assert.match(p[0], /beat 1 "Hook" at 0:00\.0 \(source A 0:00\): the line is in the owner's cloned voice/)
  const b = folder({ clone: false })
  assert.deepEqual(lint(raw, { config: b.config, root: b.root }).problems.filter((x) => /cloned voice/.test(x)), [])
  assert.deepEqual(lint(raw, { config: v.config, cloned: [] }).problems.filter((x) => /cloned voice/.test(x)), [])
})

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')

test('yt voice clone mark lists, --write adds only the unmarked cloned beats, and yt cut lint then passes that rule', () => {
  const v = folder()
  const run = (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: v.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const list = run('voice', 'clone', 'mark')
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /1 beat in the cloned voice has no synthetic mark:\n {2}beat 1 "Hook" at 0:00\.0 \(source A 0:00\)\n.*--write/)
  assert.equal(JSON.parse(fs.readFileSync(path.join(v.root, 'cut.json'), 'utf8')).beats[0].synthetic, undefined)
  assert.match(run('cut', 'lint').stdout + run('cut', 'lint').stderr, /cloned voice/)
  const w = run('voice', 'clone', 'mark', '--write')
  assert.equal(w.status, 0, w.stderr)
  assert.match(w.stdout, /marked 1 beat/)
  const after = JSON.parse(fs.readFileSync(path.join(v.root, 'cut.json'), 'utf8'))
  assert.deepEqual(after.beats.map((b) => b.synthetic), [SYNTHETIC_CLONE, SYNTHETIC_CLONE, undefined])
  assert.doesNotMatch(run('cut', 'lint').stdout + run('cut', 'lint').stderr, /cloned voice/)
  assert.match(run('voice', 'clone', 'mark').stdout, /every beat in the cloned voice is marked/)
})

test('a clone reading is not a draft voice', () => {
  const config = { voice: { file: '/o/audio/voice-clone.wav' }, paths: { output: '/o' } }
  assert.deepEqual(draftVoiceProblems({ config, root: '/v' }), [])
  assert.deepEqual(draftVoiceProblems({ config: { ...config, voice: { file: '/o/audio/voice-revoiced.loud.wav' } }, root: '/v' }), [])
})
