// A Short read by the owner's clone (owner, 2026-11-25: "Yes, everywhere"). yt voice clone read and mark take a Short's
// list: its own lines, its own output folder, its own voice.file. No network: the read test fills the line cache first,
// so nothing is made and the voice service is never called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { readItems } from '../lib/clone.mjs'
import { cloneConfig } from '../lib/clone-vendor.mjs'
import { SYNTHETIC_CLONE } from '../lib/clone-mark.mjs'

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const RATE = 48000

/** A 16-bit mono WAV of `sec` of a quiet tone. */
function toneWav(sec) {
  const n = Math.round(sec * RATE)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(0.3 * Math.sin(2 * Math.PI * 220 * (i / RATE)) * 32767), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

/** A video folder with a long cut (one line) and a Short (two lines), the clone set up with its cache in the folder. */
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-short-')))
  const root = path.join(dir, 'video')
  const out = path.join(dir, 'out')
  fs.mkdirSync(path.join(root, 'shorts', 'demo'), { recursive: true })
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: out }, voice: { clone: { voiceId: 'owner-clone', cache: path.join(dir, 'cache') } } }))
  const long = { name: 'Tiny', fps: 30, width: 320, height: 180, media: { A: path.join(root, 'clip.mp4') }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It worked.' }] }
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify(long))
  const short = { name: 'Demo', fps: 30, width: 1080, height: 1920, media: long.media, beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2, hookEnd: true, voice: 'It failed in nine seconds.' },
    { label: 'Quiet', src: 'A', in: 2, dur: 2 },
    { label: 'Win', src: 'A', in: 4, dur: 2, voice: 'Then it worked.' },
  ] }
  const shortFile = path.join(root, 'shorts', 'demo', 'cut.json')
  fs.writeFileSync(shortFile, `${JSON.stringify(short, null, 2)}\n`)
  const run = (args, cwd = root) => spawnSync(process.execPath, [yt, 'voice', 'clone', ...args], { cwd, encoding: 'utf8', timeout: 30000, env: { ...process.env, YT_PROJECT: '' } })
  return { dir, root, out, short, shortFile, run, longText: fs.readFileSync(path.join(root, 'cut.json'), 'utf8') }
}

test('yt voice clone read --dry-run on a Short counts the Short\'s lines and writes nothing', () => {
  const v = folder()
  const r = v.run(['read', 'shorts/demo/cut.json', '--dry-run'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^dry run: 2 lines to make \(41 characters\), 0 cached; nothing was sent$/m)
  // from the Short's folder with no list, the Short is the list
  const here = v.run(['read', '--dry-run'], path.join(v.root, 'shorts', 'demo'))
  assert.equal(here.status, 0, here.stderr)
  assert.match(here.stdout, /dry run: 2 lines to make/)
  // the long cut is still the default at the video root
  assert.match(v.run(['read', '--dry-run']).stdout, /dry run: 1 line to make/)
  assert.ok(!fs.existsSync(v.out))
})

test('yt voice clone read on a Short writes into the Short\'s output audio folder, never the long video\'s, and says the Short\'s next steps', () => {
  const v = folder()
  const { config } = loadConfig(v.root)
  const lc = listConfig(config, { root: v.root, file: v.shortFile })
  const cfg = cloneConfig(lc)
  fs.mkdirSync(cfg.cache, { recursive: true })
  for (const it of readItems({ lines: boothLines(v.short, { config: lc }), cfg, voiceId: cfg.voiceId })) fs.writeFileSync(it.file, toneWav(1))
  const r = v.run(['read', 'shorts/demo/cut.json'])
  assert.equal(r.status, 0, r.stderr)
  const audio = path.join(v.out, 'shorts', 'demo', 'audio')
  assert.ok(fs.existsSync(path.join(audio, 'voice-clone.wav')))
  const side = JSON.parse(fs.readFileSync(path.join(audio, 'voice-clone.json'), 'utf8'))
  assert.equal(side.clone, true)
  assert.deepEqual(side.lines.map((l) => [l.beat, l.label, l.line]), [[1, 'Hook', 'It failed in nine seconds.'], [3, 'Win', 'Then it worked.']])
  assert.ok(!fs.existsSync(path.join(v.out, 'audio')))
  assert.match(r.stdout, /made 0 lines, 2 cached/)
  assert.ok(r.stdout.includes(`next: yt audio loudness ${path.join(audio, 'voice-clone.wav')} --fix, then copy voice-clone.loud.wav to shorts/demo/voice.wav and voice-clone.json to shorts/demo/voice.json (the Short's voice.file and its clone note)`), r.stdout)
  assert.match(r.stdout, /yt voice clone mark shorts\/demo\/cut\.json --write/)
})

test('yt voice clone mark on a Short reads the Short\'s voice.wav sidecar and marks only the Short\'s cut list', () => {
  const v = folder()
  const dir = path.join(v.root, 'shorts', 'demo')
  fs.writeFileSync(path.join(dir, 'voice.wav'), toneWav(0.5))
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify({ clone: true, mode: 'read', lines: [{ n: 1, beat: 1, label: 'Hook', line: 'It failed in nine seconds.' }, { n: 2, beat: 3, label: 'Win', line: 'Then it worked.' }] }))
  const list = v.run(['mark', 'shorts/demo/cut.json'])
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /2 beats in the cloned voice have no synthetic mark:\n {2}beat 1 "Hook".*\n {2}beat 3 "Win"/)
  const w = v.run(['mark', '--write'], dir)
  assert.equal(w.status, 0, w.stderr)
  assert.match(w.stdout, /marked 2 beats synthetic/)
  assert.deepEqual(JSON.parse(fs.readFileSync(v.shortFile, 'utf8')).beats.map((b) => b.synthetic), [SYNTHETIC_CLONE, undefined, SYNTHETIC_CLONE])
  assert.equal(fs.readFileSync(path.join(v.root, 'cut.json'), 'utf8'), v.longText)
  // the long cut's mark reads the long voice.file, not the Short's
  assert.match(v.run(['mark']).stdout, /voice\.file is not a cloned reading/)
})

test('yt voice clone mark on a Short with no voice.wav yet says there is nothing to mark', () => {
  const v = folder()
  const r = v.run(['mark', 'shorts/demo/cut.json'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /shorts\/demo\/voice\.wav/)
})

test('a badly named Short folder is a plain refusal', () => {
  const v = folder()
  fs.mkdirSync(path.join(v.root, 'shorts', 'Bad_Name'))
  fs.writeFileSync(path.join(v.root, 'shorts', 'Bad_Name', 'cut.json'), JSON.stringify(v.short))
  const r = v.run(['read', 'shorts/Bad_Name/cut.json', '--dry-run'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /a Short's folder name must be lowercase letters, digits and dashes/)
})
