// yt audio: the config reaches ffmpeg and whisper, nothing is written into voice/, and a missing model
// says how to fix it. ffmpeg and whisper-cli are stubs here; one test runs the real ffmpeg on a spoken
// fixture from macOS say, and one optional test (YT_TEST_WHISPER=1) runs the real model.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { checkWhisperModel } from '../../doctor/lib/checks.mjs'
import { cleanupArgs, fixArgs, measureArgs, outputProblem, whisperArgs } from '../lib/args.mjs'
import { judge } from '../lib/loudness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'audio.mjs')
const { config: defaults } = loadConfig(null)
// say is only looked up: running it goes through the speech service, which can hang
const has = (bin) => (bin !== 'say' && spawnSync(bin, ['-version'], { timeout: 10000 }).status === 0) || spawnSync('/usr/bin/which', [bin], { timeout: 10000 }).status === 0

// macOS say goes through the system speech service, which can hang (16 minutes on 2026-11-13, blocking
// the whole suite). A say that runs past the timeout is killed and the test skips: the cause is the
// speech service, not our code. { ok: true } or { ok: false, skip: reason }; any other failure throws.
const SAY_TIMEOUT_MS = 30000
function speak(out, text, { timeoutMs = SAY_TIMEOUT_MS, env = process.env } = {}) {
  const r = spawnSync('say', ['-o', out, text], { timeout: timeoutMs, killSignal: 'SIGKILL', env })
  if (r.error?.code === 'ETIMEDOUT') return { ok: false, skip: `macOS say did not finish in ${timeoutMs / 1000} s; the system speech service is stuck, not our code` }
  assert.equal(r.status, 0, `say failed: ${r.error?.message ?? r.stderr}`)
  return { ok: true }
}

const AUDIO = { model: '/m/ggml-tiny.bin', language: 'de', cleanup: ['highpass=f=100', 'afftdn=nr=4'], deess: 'deesser=i=0.5', targetLufs: -16, peakDbtp: -2, lra: 9, toleranceLu: 0.5, rate: 44100 }

test('the defaults hold the voice chain the plan names', () => {
  const a = defaults.audio
  assert.equal(a.model, '~/Library/Caches/yt/whisper/ggml-large-v3-turbo.bin')
  assert.equal(a.language, 'en')
  assert.deepEqual([a.targetLufs, a.peakDbtp, a.lra, a.toleranceLu, a.rate], [-14, -1, 11, 1, 48000])
  assert.ok(a.cleanup.length && a.deess)
  assert.ok(defaults.paths.raw.includes('voice'))
})

test('config values reach the ffmpeg and whisper arguments', () => {
  const c = cleanupArgs('/in.wav', '/out.wav', AUDIO, { deess: true })
  assert.equal(c[c.indexOf('-af') + 1], 'highpass=f=100,afftdn=nr=4,deesser=i=0.5')
  assert.deepEqual(c.slice(-3), ['-c:a', 'pcm_s24le', '/out.wav'])
  assert.equal(cleanupArgs('/in.wav', '/out.wav', AUDIO)[c.indexOf('-af') + 1], 'highpass=f=100,afftdn=nr=4')

  const w = whisperArgs('/t/v.wav', '/t/w', AUDIO, { terms: ['Zellij', 'OBS'] })
  assert.deepEqual(w.slice(0, 6), ['-m', '/m/ggml-tiny.bin', '-f', '/t/v.wav', '-l', 'de'])
  assert.equal(w[w.indexOf('--prompt') + 1], 'Glossary: Zellij, OBS.')
  assert.ok(!w.includes('-dtw'), 'DTW flags come only from audio.wordTiming.dtw')
  const d = whisperArgs('/t/v.wav', '/t/w', { ...AUDIO, wordTiming: { dtw: true, preset: 'large.v3.turbo' } })
  assert.deepEqual(d.slice(d.indexOf('-dtw')), ['-dtw', 'large.v3.turbo', '-nfa', '-ml', '1', '-sow'])
  assert.deepEqual([defaults.audio.wordTiming.dtw, defaults.audio.wordTiming.calibrated], [true, true], 'DTW is on by default, calibrated on the real voice (2026-11-14)')

  const m = measureArgs('/in.wav', AUDIO)
  assert.equal(m[m.indexOf('-af') + 1], 'loudnorm=I=-16:TP=-2:LRA=9:print_format=json')
  const f = fixArgs('/in.wav', { i: -20, tp: -5, lra: 3, thresh: -30, offset: 0.1 }, '/out.wav', AUDIO)
  assert.match(f[f.indexOf('-af') + 1], /^(alimiter=[^,]+,)?loudnorm=I=-16:TP=-2.5:LRA=9:measured_I=-20:/, 'the fix aims audio.peakMargin under the ceiling')
  assert.equal(f[f.indexOf('-ar') + 1], '44100')
  // the tolerance comes from config too
  assert.equal(judge({ i: -16.7, tp: -3 }, AUDIO.targetLufs, AUDIO.peakDbtp, AUDIO.toleranceLu).pass, false)
  assert.equal(judge({ i: -16.4, tp: -3 }, AUDIO.targetLufs, AUDIO.peakDbtp, AUDIO.toleranceLu).pass, true)
})

test('an output path inside voice/ (or any raw folder) is refused', () => {
  const config = { ...defaults, paths: { ...defaults.paths, raw: ['raw', 'casts', 'voice'] } }
  assert.match(outputProblem('/v/voice/take1.clean.wav', { root: '/v', config }), /voice/)
  assert.match(outputProblem('/v/voice', { root: '/v', config }), /voice/)
  assert.equal(outputProblem('/v/voiceover.txt', { root: '/v', config }), null)
  assert.equal(outputProblem('/out/v/audio/take1.clean.wav', { root: '/v', config }), null)
})

// A video folder in a temp dir, with stub ffmpeg and whisper-cli first on PATH.
function videoFolder(over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-audio-'))
  const root = join(dir, 'video')
  mkdirSync(join(root, 'voice'), { recursive: true })
  writeFileSync(join(root, 'voice', 'take1.wav'), 'not really audio')
  writeFileSync(join(dir, 'model.bin'), 'model')
  const { env: _env, ...rest } = over
  const video = { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, audio: { model: join(dir, 'model.bin'), language: 'de' }, ...rest }
  writeFileSync(join(root, 'video.json'), JSON.stringify(video))
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  const log = join(dir, 'calls.log')
  // ffmpeg: logs its arguments, makes the output file
  writeFileSync(join(bin, 'ffmpeg'), `#!${process.execPath}\nconst fs = require('fs'); const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, 'ffmpeg ' + JSON.stringify(a) + '\\n'); fs.writeFileSync(a[a.length - 1], 'wav')\n`)
  // whisper-cli: logs its arguments, writes the full JSON a short phrase would give
  const json = { transcription: [{ tokens: [{ text: ' It', offsets: { from: 100, to: 300 } }, { text: ' counts', offsets: { from: 300, to: 700 } }, { text: ' down.', offsets: { from: 700, to: 1200 } }] }] }
  writeFileSync(join(bin, 'whisper-cli'), `#!${process.execPath}\nconst fs = require('fs'); const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, 'whisper ' + JSON.stringify(a) + '\\n'); fs.writeFileSync(a[a.indexOf('-of') + 1] + '.json', ${JSON.stringify(JSON.stringify(json))})\n`)
  // chflags: logs its arguments; exits 1 when the video says so (to test the warning)
  writeFileSync(join(bin, 'chflags'), `#!${process.execPath}\nconst fs = require('fs'); fs.appendFileSync(${JSON.stringify(log)}, 'chflags ' + JSON.stringify(process.argv.slice(2)) + '\\n'); if (process.env.FAKE_CHFLAGS_FAIL) { console.error('Operation not permitted'); process.exit(1) }\n`)
  // say: logs its arguments, makes the output file
  writeFileSync(join(bin, 'say'), `#!${process.execPath}\nconst fs = require('fs'); const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, 'say ' + JSON.stringify(a) + '\\n'); fs.writeFileSync(a[a.indexOf('-o') + 1], 'aiff')\n`)
  for (const b of ['ffmpeg', 'whisper-cli', 'chflags', 'say']) chmodSync(join(bin, b), 0o755)
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', PATH: `${bin}:${process.env.PATH}`, ...(over.env ?? {}) } })
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => { const i = l.indexOf(' '); return { bin: l.slice(0, i), args: JSON.parse(l.slice(i + 1)) } }) : [])
  return { dir, root, out: join(dir, 'out', 'audio'), run, calls }
}

test('transcribe writes words, captions and text to <out>/audio and passes the video config to whisper', () => {
  const v = videoFolder()
  const r = v.run('transcribe', 'voice/take1.wav')
  assert.equal(r.status, 0, r.stderr)
  const words = JSON.parse(readFileSync(join(v.out, 'take1.words.json'), 'utf8'))
  assert.deepEqual(words, [{ word: 'It', start: 0.1, end: 0.3 }, { word: 'counts', start: 0.3, end: 0.7 }, { word: 'down.', start: 0.7, end: 1.2 }])
  assert.ok(existsSync(join(v.out, 'take1.srt')) && existsSync(join(v.out, 'take1.txt')))
  const w = v.calls().find((c) => c.bin === 'whisper').args
  assert.equal(w[w.indexOf('-m') + 1], join(v.dir, 'model.bin'))
  assert.equal(w[w.indexOf('-l') + 1], 'de')
  const f = v.calls().find((c) => c.bin === 'ffmpeg').args
  assert.deepEqual(f.slice(f.indexOf('-ar'), f.indexOf('-ar') + 4), ['-ar', '16000', '-ac', '1'])
  assert.match(r.stdout, /3 words/)
})

// A Short's reading lives in its own folder (shorts/<name>/voice.wav) and its clone read in its own output folder: what
// yt audio makes from either goes into <out>/shorts/<name>/audio, so the long video's voice-clone.loud.wav or words
// file is never written over.
test('transcribe on a Short\'s voice.wav writes into the Short\'s own audio folder', () => {
  const v = videoFolder()
  const short = join(v.root, 'shorts', 'demo')
  mkdirSync(short, { recursive: true })
  writeFileSync(join(short, 'cut.json'), '{}')
  writeFileSync(join(short, 'voice.wav'), 'not really audio')
  const made = join(v.dir, 'out', 'shorts', 'demo', 'audio')
  const tr = v.run('transcribe', 'shorts/demo/voice.wav')
  assert.equal(tr.status, 0, tr.stderr)
  assert.ok(existsSync(join(made, 'voice.words.json')) && existsSync(join(made, 'voice.srt')))
  assert.ok(!existsSync(join(v.out, 'voice.words.json')))
  // a folder under shorts/ that is not a Short (no cut.json) writes where the long video's files go
  mkdirSync(join(v.root, 'shorts', 'loose'), { recursive: true })
  writeFileSync(join(v.root, 'shorts', 'loose', 'take.wav'), 'not really audio')
  assert.equal(v.run('transcribe', 'shorts/loose/take.wav').status, 0)
  assert.ok(existsSync(join(v.out, 'take.words.json')))
})

test('loudness --fix on a Short\'s clone read writes next to it, not into the long video\'s audio folder', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-audio-short-loud-'))
  const root = join(dir, 'video')
  mkdirSync(join(root, 'shorts', 'demo'), { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(root, 'shorts', 'demo', 'cut.json'), '{}')
  const made = join(dir, 'out', 'shorts', 'demo', 'audio')
  mkdirSync(made, { recursive: true })
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:d=4', '-ar', '48000', join(made, 'voice-clone.wav')]).status, 0)
  const r = spawnSync(process.execPath, [cli, 'loudness', join(made, 'voice-clone.wav'), '--fix'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(existsSync(join(made, 'voice-clone.loud.wav')))
  assert.ok(!existsSync(join(dir, 'out', 'audio')))
})

test('cleanup writes next to the other outputs, never into voice/', () => {
  const v = videoFolder()
  const r = v.run('cleanup', 'voice/take1.wav', '--deess')
  assert.equal(r.status, 0, r.stderr)
  const f = v.calls().find((c) => c.bin === 'ffmpeg').args
  assert.equal(f[f.length - 1], join(v.out, 'take1.clean.part.wav'))
  assert.ok(existsSync(join(v.out, 'take1.clean.wav')) && !existsSync(join(v.out, 'take1.clean.part.wav')))
  assert.match(f[f.indexOf('-af') + 1], /deesser/)
  // an output folder inside voice/ is refused before ffmpeg runs
  const bad = videoFolder({ paths: { output: 'voice/out' } })
  const r2 = bad.run('cleanup', 'voice/take1.wav')
  assert.equal(r2.status, 1)
  assert.match(r2.stderr, /voice/)
  assert.deepEqual(bad.calls().filter((c) => c.bin === 'ffmpeg'), [])
})

test('transcribe keeps the words of another recording with the same name; --out writes them somewhere else', () => {
  const v = videoFolder()
  const scratch = join(v.root, 'scratch')
  mkdirSync(scratch)
  writeFileSync(join(scratch, 'take1.wav'), 'another recording')
  assert.equal(v.run('transcribe', 'voice/take1.wav').status, 0)
  const note = readFileSync(join(v.out, 'take1.words.source.json'), 'utf8')
  const no = v.run('transcribe', 'scratch/take1.wav')
  assert.equal(no.status, 1)
  assert.match(no.stderr, /holds the words of .*voice\/take1\.wav, another recording with the same name; pass --out <folder>/)
  assert.equal(readFileSync(join(v.out, 'take1.words.source.json'), 'utf8'), note)
  const yes = v.run('transcribe', 'scratch/take1.wav', '--out', 'scratch')
  assert.equal(yes.status, 0, yes.stderr)
  assert.ok(existsSync(join(scratch, 'take1.words.json')) && existsSync(join(scratch, 'take1.srt')))
  assert.equal(readFileSync(join(v.out, 'take1.words.source.json'), 'utf8'), note)
  // the same take again, and the same sound under another folder, both write as before
  assert.equal(v.run('transcribe', 'voice/take1.wav').status, 0)
  writeFileSync(join(scratch, 'take1.wav'), readFileSync(join(v.dir, 'video', 'voice', 'take1.wav')))
  assert.equal(v.run('transcribe', 'scratch/take1.wav').status, 0)
})

test('a missing whisper model stops transcribe with the same fix line as yt doctor', () => {
  const v = videoFolder({ audio: { model: '/nowhere/ggml-large-v3-turbo.bin' } })
  const r = v.run('transcribe', 'voice/take1.wav')
  assert.equal(r.status, 1)
  const c = checkWhisperModel('/nowhere/ggml-large-v3-turbo.bin', () => false)
  assert.equal(c.level, 'fail')
  assert.ok(r.stderr.includes(c.fix), r.stderr)
  assert.deepEqual(v.calls(), [])
})

test('script-check reads voiceover.txt by default and exits 1 on a difference', () => {
  const v = videoFolder()
  writeFileSync(join(v.root, 'words.json'), JSON.stringify([{ word: 'It', start: 0.1, end: 0.3 }, { word: 'counts', start: 0.3, end: 0.7 }, { word: 'up.', start: 0.7, end: 1.2 }]))
  writeFileSync(join(v.root, 'voiceover.txt'), 'It counts down.\n')
  const r = v.run('script-check', 'words.json')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /recording 0:00\.7 {2}script "down\." {2}said "up\."/)
  writeFileSync(join(v.root, 'voiceover.txt'), 'It counts up.\n')
  assert.equal(v.run('script-check', 'words.json').status, 0)
})

const canSpeak = process.platform === 'darwin' && has('say') && has('ffmpeg')

test('a say that hangs is stopped after the timeout and gives a skip reason, not a failure', () => {
  const bin = mkdtempSync(join(tmpdir(), 'yt-say-hang-'))
  writeFileSync(join(bin, 'say'), `#!${process.execPath}\nsetInterval(() => {}, 1000)\n`)
  chmodSync(join(bin, 'say'), 0o755)
  const started = Date.now()
  const r = speak(join(bin, 'out.aiff'), 'hello', { timeoutMs: 500, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
  assert.ok(Date.now() - started < 10000, 'the hung say was stopped')
  assert.equal(r.ok, false)
  assert.match(r.skip, /say did not finish in 0\.5 s.*speech service/)
})

test('cleanup and loudness --fix on a spoken fixture land on the target', { skip: !canSpeak && 'needs macOS say and ffmpeg' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-audio-real-'))
  const root = join(dir, 'video')
  mkdirSync(join(root, 'voice'), { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  // loudnorm needs more than 3 s to measure, so the fixture is about 11 s of speech
  const text = 'It counts down, one second at a time. When it reaches zero, it rings. The agent built it from a one page spec, and the tests passed on the first full run. Then it added a pause key and a help text.'
  const said = speak(join(dir, 'say.aiff'), text)
  if (!said.ok) return t.skip(said.skip)
  // the take sits outside voice/: a take read from a raw folder is locked for real, and a test leaves none behind
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, 'say.aiff'), '-ar', '48000', join(root, 'take1.wav')]).status, 0)
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const c = run('cleanup', 'take1.wav')
  assert.equal(c.status, 0, c.stderr)
  const clean = join(dir, 'out', 'audio', 'take1.clean.wav')
  const l = run('loudness', clean, '--fix')
  assert.equal(l.status, 0, l.stdout + l.stderr)
  assert.match(l.stdout, /after the fix[\s\S]*PASS/)
  assert.ok(existsSync(join(dir, 'out', 'audio', 'take1.clean.loud.wav')))
})

// YT_TEST_WHISPER_MODEL points at another model file (the default is config audio.model)
test('the real whisper model hears a spoken fixture', { skip: process.env.YT_TEST_WHISPER !== '1' && 'set YT_TEST_WHISPER=1 to run the real model' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-audio-whisper-'))
  const root = join(dir, 'video')
  mkdirSync(join(root, 'voice'), { recursive: true })
  const audio = process.env.YT_TEST_WHISPER_MODEL ? { model: process.env.YT_TEST_WHISPER_MODEL } : {}
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, audio }))
  const said = speak(join(root, 'take1.aiff'), 'In 1986, about 40% of the tools were well-known.')
  if (!said.ok) return t.skip(said.skip)
  writeFileSync(join(root, 'voiceover.txt'), 'In 1986, about 40% of the tools were well-known.\n')
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const tr = run('transcribe', 'take1.aiff')
  assert.equal(tr.status, 0, tr.stderr)
  const s = run('script-check', join(dir, 'out', 'audio', 'take1.words.json'))
  assert.equal(s.status, 0, s.stdout)
})

test('transcribe writes a note of the recording next to the words file: path, size, mtime and hash', () => {
  const v = videoFolder()
  assert.equal(v.run('transcribe', 'voice/take1.wav').status, 0)
  const src = JSON.parse(readFileSync(join(v.out, 'take1.words.source.json'), 'utf8'))
  const take = join(realpathSync(v.root), 'voice', 'take1.wav')
  assert.equal(src.recording.path, take)
  assert.equal(src.recording.size, statSync(take).size)
  assert.equal(src.recording.mtimeMs, statSync(take).mtimeMs)
  assert.equal(src.recording.sha256, createHash('sha256').update(readFileSync(take)).digest('hex'))
})

test('a recording read from a raw folder is locked; a lock that fails is a warning', () => {
  const v = videoFolder()
  assert.equal(v.run('transcribe', 'voice/take1.wav').status, 0)
  assert.deepEqual(v.calls().filter((c) => c.bin === 'chflags').map((c) => c.args), [['uchg', join(realpathSync(v.root), 'voice', 'take1.wav')]])
  // outside a raw folder: no lock
  writeFileSync(join(v.root, 'loose.wav'), 'x')
  const before = v.calls().length
  assert.equal(v.run('cleanup', 'loose.wav').status, 0)
  assert.deepEqual(v.calls().slice(before).filter((c) => c.bin === 'chflags'), [])
  const w = videoFolder({ env: { FAKE_CHFLAGS_FAIL: '1' } })
  const r = w.run('cleanup', 'voice/take1.wav')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr + r.stdout, /warning: could not lock .*take1\.wav/)
})

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')

test('a second cleanup or loudness --fix never changes a file an earlier timeline linked', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-audio-link-'))
  const root = join(dir, 'video')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  const tone = (f) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${f}:d=5`, '-ar', '48000', join(root, 'take.wav')]).status, 0)
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  for (const [cmd, args, name] of [['cleanup', [], 'take.clean.wav'], ['loudness', ['--fix'], 'take.loud.wav']]) {
    tone(220)
    run(cmd, 'take.wav', ...args)
    const out = join(dir, 'out', 'audio', name)
    const linked = join(dir, 'out', 'audio', `linked-${name}`)
    linkSync(out, linked)
    const was = sha(linked)
    tone(660)
    run(cmd, 'take.wav', ...args)
    assert.equal(sha(linked), was, `${cmd}: the linked file changed`)
    assert.notEqual(sha(out), was, `${cmd}: the output was not rewritten`)
  }
})

test('picture says so in one line and passes while there is no real voice, and while it is not timed', () => {
  const none = videoFolder()
  writeFileSync(join(none.root, 'cut.json'), JSON.stringify({ name: 'C', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 2, voice: 'It ran forty two checks.' }] }))
  const r = none.run('picture')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no real voice yet/)
  assert.equal(r.stdout.trim().split('\n').length, 1)
  const set = videoFolder({ voice: { file: '/nowhere/voice.wav' } })
  writeFileSync(join(set.root, 'cut.json'), JSON.stringify({ name: 'C', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 2, voice: 'It ran forty two checks.' }] }))
  const s = set.run('picture')
  assert.equal(s.status, 0, s.stderr)
  assert.match(s.stdout, /not timed yet/)
})

const ONE_LINE_CUT = JSON.stringify({ name: 'C', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 3, voice: 'It counts down.' }] })

test('picture --draft makes a draft voice with say in <out>/audio, times it, and only warns; it never touches voice.file or retime.json', () => {
  const v = videoFolder()
  writeFileSync(join(v.root, 'cut.json'), ONE_LINE_CUT)
  const r = v.run('picture', '--draft')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /draft voice/)
  const say = v.calls().find((c) => c.bin === 'say').args
  assert.equal(say[say.indexOf('-v') + 1], 'Samantha')
  assert.equal(say.at(-1), 'It counts down.')
  assert.ok(existsSync(join(v.out, 'draft-voice.wav')) && existsSync(join(v.out, 'draft-voice.words.json')))
  assert.ok(!existsSync(join(v.out, 'retime.json')), 'the draft is never the voice timing')
  assert.ok(!readFileSync(join(v.root, 'video.json'), 'utf8').includes('draft-voice'))
  // the next run, with no flag, reuses it; a changed line asks for --draft again
  const again = v.run('picture')
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /draft voice/)
  assert.equal(v.calls().filter((c) => c.bin === 'say').length, 1)
  writeFileSync(join(v.root, 'cut.json'), ONE_LINE_CUT.replace('It counts down.', 'It stops.'))
  assert.match(v.run('picture').stdout, /draft voice is out of date/)
})

test('picture with no real voice and no draft says how to make one', () => {
  const v = videoFolder()
  writeFileSync(join(v.root, 'cut.json'), ONE_LINE_CUT)
  assert.match(v.run('picture').stdout, /picture --draft/)
})

test('times --draft writes the start of each script word per shot, from the shot start, labelled a draft', () => {
  const v = videoFolder()
  writeFileSync(join(v.root, 'cut.json'), ONE_LINE_CUT)
  writeFileSync(join(v.root, 'motion.json'), JSON.stringify({ shots: [{ name: 'counts', composition: 'Card', beat: 1, props: {} }, { name: 'own', composition: 'Card', beat: 1, props: { times: [{ word: 'x', at: 1 }] } }] }))
  const r = v.run('times', '--draft')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /3 word time\(s\) for 1 shot\(s\) \(draft voice, not a recording\)/)
  const doc = JSON.parse(readFileSync(join(v.out, 'word-times.json'), 'utf8'))
  assert.equal(doc.voice, 'draft')
  assert.deepEqual(Object.keys(doc.shots), ['counts'])
  // the draft words start at 0.1, 0.3 and 0.7 s in the recording; the line lands at voiceAt (the lead, 0.25 s) after the beat start
  assert.deepEqual(doc.shots.counts.times.map((t) => t.word), ['It', 'counts', 'down'])
  const [a, b] = doc.shots.counts.times
  assert.ok(Math.abs(a.at - 0.25) < 0.04, `first word at ${a.at}`)
  assert.ok(Math.abs(b.at - a.at - 0.2) < 0.02)
  assert.ok(!existsSync(join(v.out, 'retime.json')))
})

test('times with no voice says so in one line and writes nothing', () => {
  const v = videoFolder()
  writeFileSync(join(v.root, 'cut.json'), ONE_LINE_CUT)
  const r = v.run('times')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no real voice yet.*no word times written/)
  assert.equal(r.stdout.trim().split('\n').length, 1)
  assert.ok(!existsSync(join(v.out, 'word-times.json')))
})

test('sfx list is fine with a file with no SOURCES line, check names a cue file the library lacks', () => {
  const v = videoFolder()
  const lib = join(v.dir, 'sfx')
  mkdirSync(lib)
  writeFileSync(join(lib, 'tick.wav'), 'x')
  writeFileSync(join(lib, 'SOURCES.md'), '## In the library\n\n## To fetch\n')
  writeFileSync(join(v.root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(v.dir, 'out') }, audio: { model: join(v.dir, 'model.bin'), sfx: { dir: lib, sources: join(lib, 'SOURCES.md') } } }))
  const l = v.run('sfx', 'list')
  assert.equal(l.status, 0)
  assert.ok(!/NO SOURCES LINE/.test(l.stdout))
  writeFileSync(join(v.root, 'cut.json'), JSON.stringify({ name: 'C', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 3 }], sfx: [{ at: 1, file: 'gone.wav' }] }))
  const c = v.run('sfx', 'check')
  assert.equal(c.status, 1)
  assert.match(c.stderr, /sfx cue 1: file "gone.wav" is not in the sound library/)
})
