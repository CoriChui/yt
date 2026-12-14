import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { guideFile, guideTts } from '../../audio/lib/guide-tts.mjs'
import { guideMix } from '../guide.mjs'
import { startBooth } from '../booth.mjs'
import { guideSeconds } from '../pace.mjs'
import { cloneWordFiles, guideTiming, liamRate, matchGuide } from '../lib/guide-match.mjs'
import { writeWav } from '../lib/assemble.mjs'

const words = (wpm) => [{ word: 'One', start: 0, end: 60 / wpm }]
const put = (file, value) => fs.writeFileSync(file, JSON.stringify(value))
function fixture(t, voice = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-guide-match-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const output = path.join(root, 'out')
  const audio = path.join(output, 'audio')
  fs.mkdirSync(audio, { recursive: true })
  const local = { slug: 'test', title: 'Test', pitch: { id: 'p1' }, paths: { output }, voice: { booth: { guidePython: process.execPath }, ...voice } }
  put(path.join(root, 'video.json'), local)
  const config = loadConfig(root).config
  const calls = []
  let transcriptions = 0
  const run = async (spec) => {
    calls.push(spec)
    const list = spec.args.findIndex((a) => a.endsWith('lines.json'))
    const out = spec.args[list + 1]
    const index = {}
    for (const line of JSON.parse(fs.readFileSync(spec.args[list])).lines) {
      const file = `draft-guide-${line.slug}.wav`
      writeWav(path.join(out, file), new Float32Array(48000 * 3))
      index[line.slug] = { file, dur: 3 }
    }
    put(path.join(out, 'guides.json'), index)
    return []
  }
  const guide = { python: process.execPath, run, transcribe: async () => { transcriptions++; return words(200) } }
  return { root, config, output, audio, local, calls, guide, transcriptions: () => transcriptions }
}

test('matching measures the median, caches calibration and saves only local settings', async (t) => {
  const f = fixture(t)
  for (const [n, wpm] of [198, 173, 172, 172, 166].entries()) put(path.join(f.audio, `${n}-pvc.words.json`), words(wpm))
  const opts = { ...f.guide, force: true, write: false, now: () => new Date('2026-12-13T00:00:00Z') }
  const m = await matchGuide(f, opts)
  assert.equal(m.cloneWpm, 172)
  assert.equal(m.liamWpm, 200)
  assert.equal(m.speed, 0.86)
  assert.equal(m.at, '2026-12-13T00:00:00.000Z')
  assert.equal(m.takes.length, 5)
  assert.ok(m.takes.every((x) => /^[a-f0-9]{64}$/.test(x.hash)))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, 'video.json'))), f.local, 'dry measurement leaves video.json alone')
  const saved = await matchGuide(f, { ...opts, write: true })
  assert.equal(f.calls.length, 1)
  assert.equal(f.transcriptions(), 1)
  const local = JSON.parse(fs.readFileSync(path.join(f.root, 'video.json')))
  assert.deepEqual(local.voice.guide.matchClone, saved)
  assert.equal(local.audio, undefined, 'expanded defaults are never written')
  assert.deepEqual(validate('video', local), [])
  const command = f.calls[0]
  assert.equal(command.args[command.args.indexOf('--voice') + 1], 'am_liam')
  assert.ok(command.args.includes('--no-fit'))
})

test('automatic matching detects changed bytes, additions and removals in the same session', async (t) => {
  const f = fixture(t)
  const file = path.join(f.audio, 'one-pvc.words.json')
  put(file, words(160))
  const first = await matchGuide(f, f.guide)
  assert.equal(first.speed, 0.8)
  assert.equal(await matchGuide(f, { run: () => { throw new Error('must be cached') } }), first)
  put(file, words(180))
  const changed = await matchGuide(f, f.guide)
  assert.notEqual(first.takes[0].hash, changed.takes[0].hash)
  assert.equal(changed.speed, 0.9)
  const added = path.join(f.audio, 'two-pvc.words.json')
  put(added, words(200))
  assert.equal((await matchGuide(f, f.guide)).cloneWpm, 190)
  fs.unlinkSync(added)
  assert.equal((await matchGuide(f, f.guide)).cloneWpm, 180)
  assert.equal(f.calls.length, 1, 'clone changes reuse the fixed Liam calibration')
  fs.unlinkSync(file)
  assert.equal((await matchGuide(f, f.guide)).speed, 0.9, 'retain the last speed if all timings disappear')
})

test('clone apply and renamed clone timings are found, unrelated words are ignored', (t) => {
  const f = fixture(t)
  for (const name of ['voice-clone.words.json', 'voice-clone.chain.loud.words.json', 'voice.words.json', 'draft-guide-a.words.json', 'human.words.json']) put(path.join(f.audio, name), words(172))
  put(path.join(f.audio, 'voice.json'), { clone: true })
  assert.deepEqual(cloneWordFiles(f.config).map((x) => x.file), ['voice-clone.chain.loud.words.json', 'voice-clone.words.json', 'voice.words.json'])
})

test('missing or broken clone timings never create a false match', async (t) => {
  const f = fixture(t)
  assert.equal(await matchGuide(f, f.guide), null)
  assert.deepEqual(guideTiming(null), { speed: 1, fit: true })
  await assert.rejects(matchGuide(f, { ...f.guide, force: true }), /no clone word timings/)
  fs.writeFileSync(path.join(f.audio, 'bad-pvc.words.json'), '{}')
  await assert.rejects(matchGuide(f, f.guide), /bad-pvc.words.json: no word timings/)
  assert.equal(f.calls.length, 0)
})

test('guide cache changes with speed and fitting mode, and the runner receives both', async (t) => {
  const f = fixture(t)
  const line = { n: 1, line: 'A long line.', slot: 1 }
  const cache = path.join(f.root, 'cache')
  fs.mkdirSync(cache)
  assert.notEqual(guideFile(cache, { ...line, speed: 0.8 }), guideFile(cache, { ...line, speed: 0.9 }))
  assert.notEqual(guideFile(cache, { ...line, fit: true }), guideFile(cache, { ...line, fit: false }))
  const ff = async (args) => fs.copyFileSync(args[1], args.at(-1))
  const options = { cache, python: process.execPath, run: f.guide.run, ff, speed: 0.8, fit: false }
  await guideTts([line], options)
  await guideTts([line], options)
  assert.equal(f.calls.length, 1)
  await guideTts([line], { ...options, speed: 0.9 })
  assert.equal(f.calls.length, 2)
  assert.equal(f.calls[1].args[f.calls[1].args.indexOf('--speed') + 1], '0.9')
  assert.ok(f.calls[1].args.includes('--no-fit'))
})

test('guide mix automatically matches before reading and reports a fixed-speed overrun', async (t) => {
  const f = fixture(t)
  put(path.join(f.audio, 'take-pvc.words.json'), words(160))
  const raw = { name: 'test', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 1, voice: 'A long line.' }] }
  const ff = async (args) => {
    if (args.includes('-filter_complex')) fs.writeFileSync(args.at(-1), 'mixed')
    else fs.writeFileSync(args.at(-1), Buffer.alloc(78 + 192000 * 3))
  }
  const result = await guideMix({ ...f, raw }, { guide: f.guide, ff })
  assert.ok(result.placed[0].over > 1.9)
  assert.match(result.problems[0], /runs .* past its slot/)
  assert.equal(f.calls.length, 2, 'calibration then line reading')
  assert.ok(f.calls[1].args.includes('--no-fit'))
  const report = JSON.parse(fs.readFileSync(result.report))
  assert.equal(report.speed, 0.8)
  assert.equal(report.fit, false)
})

test('command exposes match without requiring a cut and rejects unsupported flags', (t) => {
  const f = fixture(t)
  const entry = new URL('../voice.mjs', import.meta.url).pathname
  const env = { ...process.env, YT_PROJECT: f.root }
  const missing = spawnSync(process.execPath, [entry, 'guide', 'match'], { env, encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /no clone word timings/)
  const bad = spawnSync(process.execPath, [entry, 'guide', 'match', '--unknown'], { env, encoding: 'utf8' })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /guide match \[--write\]/)
})

test('match command previews and writes a measured match using the cached calibration', async (t) => {
  const f = fixture(t)
  put(path.join(f.audio, 'take-pvc.words.json'), words(160))
  await matchGuide(f, { ...f.guide, write: false })
  const entry = new URL('../voice.mjs', import.meta.url).pathname
  const env = { ...process.env, YT_PROJECT: f.root }
  const run = (...args) => spawnSync(process.execPath, [entry, 'guide', 'match', ...args], { env, encoding: 'utf8' })
  const preview = run()
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /160.0 clone wpm \/ 200.0 Liam wpm = speed 0.8000/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, 'video.json'))), f.local)
  const saved = run('--write')
  assert.equal(saved.status, 0, saved.stderr)
  const local = JSON.parse(fs.readFileSync(path.join(f.root, 'video.json')))
  assert.equal(local.voice.guide.matchClone.speed, 0.8)
  assert.deepEqual(validate('video', local), [])
})

test('booth guide refreshes its match on each request before launching the guide', async (t) => {
  const f = fixture(t)
  const file = path.join(f.audio, 'take-pvc.words.json')
  put(file, words(160))
  const preview = path.join(f.root, 'preview.mp4')
  fs.writeFileSync(preview, 'preview')
  const raw = { name: 'test', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 1, voice: 'A long line.' }] }
  let handle
  const jobs = []
  let recording = false
  const booth = await startBooth({ ...f, raw, cutFile: path.join(f.root, 'cut.json') }, {
    previewFile: preview, guidePython: process.execPath, guide: f.guide, listenBin: null, autoGuides: false,
    log: () => {}, recording: () => recording,
    startServer: async (opts) => { handle = opts.handle; return { url: 'stub', closed: new Promise(() => {}), close: async () => {} } },
    startGuide: (spec) => {
      const job = new EventEmitter()
      job.stdout = new PassThrough()
      job.stderr = new PassThrough()
      job.kill = () => job.emit('exit', 0)
      jobs.push({ spec, job })
      return job
    },
  })
  t.after(() => booth.close())
  const make = async () => {
    let body
    await handle({ method: 'POST' }, { writeHead() {}, end: (value) => { body = JSON.parse(value) } }, ['guide', 'make'], new URLSearchParams())
    return body
  }
  const first = make()
  assert.equal((await make()).started, false, 'another request cannot launch during calibration')
  assert.equal((await first).started, true)
  assert.ok(jobs[0].spec.args.includes('--no-fit'))
  assert.equal(jobs[0].spec.args[jobs[0].spec.args.indexOf('--speed') + 1], '0.8')
  jobs[0].job.emit('exit', 0)
  put(file, words(180))
  assert.equal((await make()).started, true)
  assert.equal(jobs[1].spec.args[jobs[1].spec.args.indexOf('--speed') + 1], '0.9')
  assert.equal(f.transcriptions(), 1)
  jobs[1].job.emit('exit', 0)
  recording = true
  assert.equal((await make()).started, false)
  assert.equal(jobs.length, 2)
})

test('pace guide also refreshes when clone timings change', async (t) => {
  const f = fixture(t)
  const file = path.join(f.audio, 'take-pvc.words.json')
  put(file, words(160))
  const options = { ...f, raw: { beats: [{ voice: 'One line.' }] }, log: () => {}, run: f.guide.run, guide: f.guide }
  assert.equal((await guideSeconds(options)).get('One line.'), 3)
  assert.equal(f.calls[1].args[f.calls[1].args.indexOf('--speed') + 1], '0.8')
  put(file, words(180))
  await guideSeconds(options)
  assert.equal(f.calls[2].args[f.calls[2].args.indexOf('--speed') + 1], '0.9')
  assert.ok(f.calls[2].args.includes('--no-fit'))
  assert.equal(f.transcriptions(), 1)
})

test('the real Python guide preserves matched speed, reports overruns and invalidates its own cache', (t) => {
  const f = fixture(t)
  const list = path.join(f.root, 'lines.json')
  const log = path.join(f.root, 'calls.jsonl')
  put(list, { lines: [{ n: 1, slug: 'test', text: 'A long line.', slotStart: 0, slotEnd: 1 }] })
  const script = new URL('../py/guide.py', import.meta.url).pathname
  const stub = new URL('./fixtures/guide-stub.py', import.meta.url).pathname
  const run = (...flags) => {
    const result = spawnSync('python3', [stub, script, log, list, f.root, ...flags], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim().split('\n').map((l) => JSON.parse(l))
  }
  assert.equal(run('--speed', '0.8', '--no-fit')[0].over, 2.75)
  assert.equal(run('--speed', '0.8', '--no-fit')[0].made, 0, 'unchanged speed reuses the Python cache')
  assert.equal(run('--speed', '0.9', '--no-fit')[0].speed, 0.9)
  const legacy = run()
  assert.equal(legacy[0].speed, 1.3, 'legacy fitting remains capped at 1.3')
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(calls.map((x) => x.speed), [0.8, 0.9, 1, 1.3])
  const bad = spawnSync('python3', [stub, script, log, list, f.root, '--speed', '0'], { encoding: 'utf8' })
  assert.notEqual(bad.status, 0)
  assert.match(bad.stderr, /between 0.5 and 2/)
})

test('a fixed pace sets the guide speed from the Liam rate with fitting off and no clone timings', async (t) => {
  const f = fixture(t, { pace: { wpm: 140 } })
  const logs = []
  const m = await matchGuide(f, { ...f.guide, log: (l) => logs.push(l) })
  assert.equal(m.speed, 0.7)
  assert.equal(m.wpm, 140)
  assert.equal(m.liamWpm, 200)
  assert.deepEqual(guideTiming(m), { speed: 0.7, fit: false })
  assert.equal(f.calls.length, 1, 'only the Liam calibration ran')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, 'video.json'))), f.local, 'nothing to write without clone takes')
  assert.deepEqual(logs, [])
  const forced = await matchGuide(f, { ...f.guide, force: true, log: () => {} })
  assert.equal(forced.speed, 0.7, 'a forced match without takes still gives the fixed speed')
})

test('a fixed pace keeps the guide still and brings the clone to it with the shape tempo', async (t) => {
  const f = fixture(t, { pace: { wpm: 140 } })
  put(path.join(f.audio, 'take-pvc.words.json'), words(160))
  const logs = []
  const m = await matchGuide(f, { ...f.guide, log: (l) => logs.push(l) })
  assert.equal(m.speed, 0.7, 'the guide does not follow the clone')
  assert.equal(m.cloneWpm, 160)
  assert.equal(m.tempo, 0.875)
  assert.equal(m.clamped, false)
  const local = JSON.parse(fs.readFileSync(path.join(f.root, 'video.json')))
  assert.equal(local.audio.shape.tempo, 0.875)
  assert.deepEqual(Object.keys(local.audio), ['shape'], 'only the tempo is written')
  assert.deepEqual(Object.keys(local.audio.shape), ['tempo'])
  assert.equal(local.voice.guide, undefined, 'matchClone is not written in pace mode')
  assert.deepEqual(validate('video', local), [])
  assert.equal(f.config.audio.shape.tempo, 0.875)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /160.0 clone wpm.*140 wpm.*tempo 0.875/)
  await matchGuide(f, { ...f.guide, log: (l) => logs.push(l) })
  assert.equal(logs.length, 1, 'an unchanged tempo is not written or printed again')
  const dry = fixture(t, { pace: { wpm: 140 } })
  put(path.join(dry.audio, 'take-pvc.words.json'), words(160))
  await matchGuide(dry, { ...dry.guide, write: false, log: () => {} })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dry.root, 'video.json'))), dry.local, 'a dry match leaves video.json alone')
})

test('a fixed pace clamps the clone tempo and says the takes need re-reading', async (t) => {
  const slow = fixture(t, { pace: { wpm: 140 } })
  put(path.join(slow.audio, 'take-pvc.words.json'), words(200))
  const logs = []
  const m = await matchGuide(slow, { ...slow.guide, log: (l) => logs.push(l) })
  assert.equal(m.tempo, 0.85)
  assert.equal(m.clamped, true)
  assert.equal(JSON.parse(fs.readFileSync(path.join(slow.root, 'video.json'))).audio.shape.tempo, 0.85)
  assert.ok(logs.some((l) => /re-read .*slower/.test(l)), logs.join('\n'))
  const fast = fixture(t, { pace: { wpm: 140 } })
  put(path.join(fast.audio, 'take-pvc.words.json'), words(100))
  const fastLogs = []
  const n = await matchGuide(fast, { ...fast.guide, log: (l) => fastLogs.push(l) })
  assert.equal(n.tempo, 1.15)
  assert.ok(fastLogs.some((l) => /re-read .*faster/.test(l)), fastLogs.join('\n'))
})

test('guide mix at a fixed pace reads at that speed without fitting and reports overruns', async (t) => {
  const f = fixture(t, { pace: { wpm: 140 } })
  const raw = { name: 'test', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 1, voice: 'A long line.' }] }
  const ff = async (args) => {
    if (args.includes('-filter_complex')) fs.writeFileSync(args.at(-1), 'mixed')
    else fs.writeFileSync(args.at(-1), Buffer.alloc(78 + 192000 * 3))
  }
  const result = await guideMix({ ...f, raw }, { guide: f.guide, ff })
  assert.match(result.problems[0], /runs .* past its slot/)
  assert.equal(f.calls[1].args[f.calls[1].args.indexOf('--speed') + 1], '0.7')
  assert.ok(f.calls[1].args.includes('--no-fit'))
  const report = JSON.parse(fs.readFileSync(result.report))
  assert.equal(report.speed, 0.7)
  assert.equal(report.fit, false)
})

test('match command at a fixed pace prints the guide speed and the clone tempo', async (t) => {
  const f = fixture(t, { pace: { wpm: 140 } })
  put(path.join(f.audio, 'take-pvc.words.json'), words(160))
  await liamRate(f, f.guide)
  const entry = new URL('../voice.mjs', import.meta.url).pathname
  const env = { ...process.env, YT_PROJECT: f.root }
  const preview = spawnSync(process.execPath, [entry, 'guide', 'match'], { env, encoding: 'utf8' })
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /140 wpm \/ 200.0 Liam wpm = guide speed 0.7000/)
  assert.match(preview.stdout, /tempo 0.875/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, 'video.json'))), f.local)
  const saved = spawnSync(process.execPath, [entry, 'guide', 'match', '--write'], { env, encoding: 'utf8' })
  assert.equal(saved.status, 0, saved.stderr)
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'video.json'))).audio.shape.tempo, 0.875)
})

test('the pace setting validates and has a why', () => {
  const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url)))
  assert.equal(defaults.voice.pace.wpm, null)
  assert.ok(defaults.voice.pace.why.wpm)
  const base = { slug: 'test', title: 'Test', pitch: { id: 'p1' } }
  assert.deepEqual(validate('video', { ...base, voice: { pace: { wpm: 140 } } }), [])
  assert.notDeepEqual(validate('video', { ...base, voice: { pace: { wpm: 10 } } }), [])
})
