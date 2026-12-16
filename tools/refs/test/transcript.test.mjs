import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseJson3, parseParakeet, parseSupadata, parseWhisper, transcribe } from '../lib/transcript.mjs'
import { RETRY_ARGS } from '../../outliers/lib/ytdlp.mjs'

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const fx = (n) => fs.readFileSync(path.join(FIX, n), 'utf8')
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tx-')))
const KEY = 'sk-secret-supadata-key-123'
const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' })
const fail = (stderr = 'boom') => ({ status: 1, stdout: '', stderr })

/**
 * A fake world. behave is {audio, ffmpeg, parakeet, subsWritten, subsAuto, whisper}: each a function (argv) -> result or
 * undefined for the default. Defaults: audio ok, ffmpeg ok, parakeet fails, no subtitles, whisper fails.
 */
function world(dir, over = {}) {
  const calls = []
  const logs = []
  const gets = []
  const run = async (argv) => {
    calls.push(argv)
    assert.deepEqual(argv.slice(0, 3), ['taskpolicy', '-c', 'utility'], 'every child runs under taskpolicy -c utility')
    const tool = argv[3]
    const arg = (flag) => argv[argv.indexOf(flag) + 1]
    if (tool === 'yt-dlp' && argv.includes('--skip-download')) {
      const auto = argv.includes('--write-auto-subs')
      const r = (auto ? over.subsAuto : over.subsWritten)?.(argv)
      if (r?.file) fs.writeFileSync(path.join(dir, r.file), r.body)
      return r?.result ?? ok()
    }
    if (tool === 'yt-dlp') {
      const r = over.audio?.(argv, calls.filter((c) => c[3] === 'yt-dlp' && !c.includes('--skip-download')).length)
      if (r) return r
      fs.writeFileSync(path.join(dir, 'audio.webm'), 'x')
      return ok()
    }
    if (tool === 'ffmpeg') {
      const r = over.ffmpeg?.(argv)
      if (r) return r
      fs.writeFileSync(argv[argv.length - 1], 'wav')
      return ok()
    }
    if (tool === 'parakeet-mlx') {
      const r = over.parakeet?.(argv)
      if (r) return r
      return fail('no model')
    }
    if (tool === 'whisper-cli') {
      const r = over.whisper?.(argv)
      if (r) return r
      return fail('whisper failed')
    }
    throw new Error(`unexpected ${argv.join(' ')}`)
  }
  const get = async (url, opts) => {
    gets.push({ url, opts })
    return over.get ? over.get(url, opts) : { status: 206, body: '{}' }
  }
  const deps = { run, get, key: () => KEY, log: (l) => logs.push(l), now: () => Date.parse('2026-12-17T10:00:00Z'), vadModel: over.vadModel ?? '/nope/vad.bin', ...over.deps }
  return { deps, calls, logs, gets }
}
const parakeetOk = (dir) => (argv) => {
  const out = argv[argv.indexOf('--output-dir') + 1]
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'audio.json'), fx('parakeet.json'))
  return ok()
}
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'transcript.json'), 'utf8'))
const leftovers = (dir) => fs.readdirSync(dir).filter((f) => f !== 'transcript.json')

// ---- parsers

test('parseParakeet: sentences to {start,end,text}, text trimmed', () => {
  const s = parseParakeet(JSON.parse(fx('parakeet.json')))
  assert.equal(s.length, 3)
  assert.deepEqual(s[0], { start: 0, end: 1.28, text: 'Hey guys.' })
  assert.equal(s[1].end, 4.88)
})

test('parseSupadata: offset and duration in ms become seconds; offset_ms keys work too', () => {
  const s = parseSupadata(JSON.parse(fx('supadata.json')))
  assert.deepEqual(s[1], { start: 3.92, end: 6.42, text: '>> Follow me.' })
  const alt = parseSupadata({ content: [{ text: 'a', offset_ms: 1000, duration_ms: 500 }] })
  assert.deepEqual(alt, [{ start: 1, end: 1.5, text: 'a' }])
})

test('parseJson3: drops events with no segs, empty and newline-only; joins segs; folds newlines', () => {
  const s = parseJson3(JSON.parse(fx('en-orig.json3')))
  assert.deepEqual(s, [
    { start: 0, end: 2, text: 'first line here' },
    { start: 2.5, end: 5, text: 'second line wraps' },
  ])
})

test('parseWhisper: transcription offsets in ms', () => {
  const s = parseWhisper(JSON.parse(fx('whisper.json')))
  assert.deepEqual(s[1], { start: 3.94, end: 5.58, text: 'Jumping past the kill button.' })
})

// ---- the ladder

test('parakeet success: source parakeet, 3 segments, language, audio files and pk/ gone', async () => {
  const dir = tmp()
  const w = world(dir, { parakeet: parakeetOk(dir) })
  const t = await transcribe('abc', dir, { duration: 60, language: 'en', deps: w.deps })
  assert.equal(t.source, 'parakeet')
  assert.equal(t.segments.length, 3)
  assert.equal(t.words, 9)
  assert.equal(t.language, 'en')
  assert.equal(t.reason, null)
  assert.equal(t.schema_version, 1)
  assert.equal(t.fetched_at, '2026-12-17T10:00:00Z')
  assert.deepEqual(read(dir), t)
  assert.deepEqual(leftovers(dir), [], 'audio, wav and pk/ are deleted')
  const ff = w.calls.find((c) => c[3] === 'ffmpeg')
  assert.ok(ff.join(' ').includes('-threads 8'))
  assert.ok(ff.join(' ').includes('-ar 16000 -ac 1'))
  assert.equal(w.gets.length, 0, 'no Supadata call after a parakeet success')
})

test('parakeet that returns few words is a success, not a failure', async () => {
  const dir = tmp()
  const w = world(dir, {
    parakeet: (argv) => {
      const out = argv[argv.indexOf('--output-dir') + 1]
      fs.mkdirSync(out, { recursive: true })
      fs.writeFileSync(path.join(out, 'audio.json'), JSON.stringify({ text: ' Wow.', sentences: [{ text: ' Wow.', start: 1, end: 2, duration: 1, tokens: [] }] }))
      return ok()
    },
  })
  const t = await transcribe('abc', dir, { deps: w.deps })
  assert.equal(t.source, 'parakeet')
  assert.equal(t.words, 1)
  assert.equal(w.gets.length, 0)
})

test('cleanup also on a throw (ffmpeg crashes with an exception)', async () => {
  const dir = tmp()
  const w = world(dir)
  w.deps.run = async (argv) => {
    if (argv[3] === 'yt-dlp') fs.writeFileSync(path.join(dir, 'audio.webm'), 'x')
    if (argv[3] === 'ffmpeg') {
      fs.writeFileSync(path.join(dir, 'audio.wav'), 'x')
      throw new Error('spawn exploded')
    }
    return ok()
  }
  await assert.rejects(transcribe('abc', dir, { deps: w.deps }), /spawn exploded/)
  assert.deepEqual(leftovers(dir), [])
})

test('parakeet exit 1, Supadata 206, written subs missing, en-orig present: captions-en-orig', async () => {
  const dir = tmp()
  const w = world(dir, { subsAuto: () => ({ file: 'subs.en-orig.json3', body: fx('en-orig.json3') }) })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'captions-en-orig')
  assert.equal(t.segments.length, 2)
  const subs = w.calls.filter((c) => c.includes('--skip-download'))
  assert.equal(subs.length, 2)
  const langs = subs.map((c) => c[c.indexOf('--sub-langs') + 1])
  assert.equal(langs[0], 'en,en-US,en-GB')
  assert.equal(langs[1], 'en-orig', 'the auto attempt never asks for plain en')
  assert.ok(!subs[0].includes('--write-auto-subs'))
  assert.ok(subs.every((c) => c.includes('--sleep-subtitles') && c[c.indexOf('--sleep-subtitles') + 1] === '3'))
  assert.ok(subs.every((c) => c[c.indexOf('--sub-format') + 1] === 'json3'))
  assert.deepEqual(leftovers(dir), [])
})

test('written subs win over auto subs', async () => {
  const dir = tmp()
  const w = world(dir, { subsWritten: () => ({ file: 'subs.en.json3', body: fx('en-orig.json3') }) })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'captions-written')
  assert.equal(w.calls.filter((c) => c.includes('--write-auto-subs')).length, 0)
})

test('Supadata: 200 gives source supadata; the key goes in x-api-key only', async () => {
  const dir = tmp()
  const w = world(dir, { get: () => ({ status: 200, body: fx('supadata.json') }) })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'supadata')
  assert.equal(t.segments.length, 3)
  assert.equal(w.gets[0].opts.headers['x-api-key'], KEY)
  assert.ok(w.gets[0].url.startsWith('https://api.supadata.ai/v1/transcript?'))
  assert.ok(w.gets[0].url.includes('url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc') || w.gets[0].url.includes('url=https://www.youtube.com/watch?v=abc'))
  assert.ok(w.gets[0].url.includes('mode=native'))
  assert.ok(!w.gets[0].url.includes(KEY))
})

test('Supadata transcript-unavailable (any status) moves on', async () => {
  const dir = tmp()
  const w = world(dir, { get: () => ({ status: 404, body: JSON.stringify({ error: 'transcript-unavailable' }) }), subsWritten: () => ({ file: 'subs.en.json3', body: fx('en-orig.json3') }) })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'captions-written')
})

test('no Supadata key in the Keychain: that step is skipped, the ladder goes on', async () => {
  const dir = tmp()
  const w = world(dir, { subsWritten: () => ({ file: 'subs.en.json3', body: fx('en-orig.json3') }) })
  w.deps.key = () => null
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'captions-written')
  assert.equal(w.gets.length, 0)
})

test('everything fails and no VAD model: source none, reason says so, words 0', async () => {
  const dir = tmp()
  const w = world(dir)
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'none')
  assert.equal(t.reason, 'no VAD model for whisper')
  assert.equal(t.words, 0)
  assert.deepEqual(t.segments, [])
  assert.equal(read(dir).source, 'none')
  assert.ok(!w.calls.some((c) => c[3] === 'whisper-cli'))
  assert.deepEqual(leftovers(dir), [])
})

test('whisper-vad runs only when the VAD model file exists', async () => {
  const dir = tmp()
  const vad = path.join(dir, 'vad.bin')
  fs.writeFileSync(vad, 'v')
  const w = world(dir, {
    vadModel: vad,
    whisper: (argv) => {
      const of = argv[argv.indexOf('-of') + 1]
      fs.writeFileSync(`${of}.json`, fx('whisper.json'))
      return ok()
    },
  })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'whisper-vad')
  const c = w.calls.find((x) => x[3] === 'whisper-cli')
  assert.ok(c.includes('--vad'))
  assert.equal(c[c.indexOf('--vad-model') + 1], vad)
  assert.ok(fs.readdirSync(dir).filter((f) => f !== 'transcript.json' && f !== 'vad.bin').length === 0)
})

test('the Supadata key is never in a log line, an error, the file or an argv', async () => {
  const dir = tmp()
  const w = world(dir, { get: () => { throw new Error(`network down for ${KEY}`) } })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'none')
  const everything = JSON.stringify([w.logs, w.calls, fs.readFileSync(path.join(dir, 'transcript.json'), 'utf8'), t])
  assert.ok(!everything.includes(KEY))
  const dir2 = tmp()
  const w2 = world(dir2, { get: () => ({ status: 500, body: `bad key ${KEY}` }) })
  const t2 = await transcribe('abc', dir2, { language: 'en', deps: w2.deps })
  assert.ok(!JSON.stringify([w2.logs, t2]).includes(KEY))
})

// ---- skip when done

test('transcript.json already there with a real source: returned with no calls', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'transcript.json'), JSON.stringify({ source: 'parakeet', segments: [{ start: 0, end: 1, text: 'hi' }], words: 1 }))
  const w = world(dir)
  const t = await transcribe('abc', dir, { deps: w.deps })
  assert.equal(t.source, 'parakeet')
  assert.equal(t.segments.length, 1)
  assert.equal(w.calls.length, 0)
  assert.equal(w.gets.length, 0)
})

test('an existing source none is tried again', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'transcript.json'), JSON.stringify({ schema_version: 1, source: 'none', segments: [], words: 0, reason: 'x' }))
  const w = world(dir, { parakeet: parakeetOk(dir) })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'parakeet')
})

// ---- language

test('language not English: no audio, no parakeet; Supadata, then captions in that language', async () => {
  const dir = tmp()
  const w = world(dir, { subsAuto: () => ({ file: 'subs.es-orig.json3', body: fx('en-orig.json3') }) })
  const t = await transcribe('abc', dir, { language: 'es', deps: w.deps })
  assert.equal(t.source, 'captions-en-orig')
  assert.equal(t.language, 'es')
  assert.ok(!w.calls.some((c) => c[3] === 'parakeet-mlx'))
  assert.ok(!w.calls.some((c) => c[3] === 'yt-dlp' && c.includes('-f')))
  assert.ok(w.gets[0].url.includes('lang=es'))
  const subs = w.calls.filter((c) => c.includes('--skip-download'))
  assert.equal(subs[0][subs[0].indexOf('--sub-langs') + 1], 'es')
  assert.equal(subs[1][subs[1].indexOf('--sub-langs') + 1], 'es-orig')
})

test('language not English and everything fails: the not-English reason', async () => {
  const dir = tmp()
  const w = world(dir)
  const t = await transcribe('abc', dir, { language: 'de', deps: w.deps })
  assert.equal(t.source, 'none')
  assert.equal(t.reason, 'not English: parakeet is English only')
  assert.equal(t.language, 'de')
})

test('en-US counts as English; no language (null) runs parakeet and stores language null', async () => {
  for (const language of ['en-US', null, undefined]) {
    const dir = tmp()
    const w = world(dir, { parakeet: parakeetOk(dir) })
    const t = await transcribe('abc', dir, { language, deps: w.deps })
    assert.equal(t.source, 'parakeet')
    assert.equal(t.language, language ?? null)
  }
})

// ---- 403

test('audio download: 403 retries with ba/b, then the android_vr client', async () => {
  const dir = tmp()
  const seen = []
  const w = world(dir, {
    parakeet: parakeetOk(dir),
    audio: (argv, n) => {
      seen.push(argv)
      if (n < 3) return fail('ERROR: unable to download video data: HTTP Error 403: Forbidden')
      fs.writeFileSync(path.join(dir, 'audio.webm'), 'x')
      return ok()
    },
  })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(t.source, 'parakeet')
  assert.equal(seen.length, 3)
  assert.equal(seen[0][seen[0].indexOf('-f') + 1], 'bestaudio')
  assert.equal(seen[1][seen[1].indexOf('-f') + 1], 'ba/b')
  assert.ok(!seen[1].includes(RETRY_ARGS[1]))
  assert.equal(seen[2][seen[2].indexOf('-f') + 1], 'ba/b')
  assert.ok(seen[2].includes(RETRY_ARGS[1]))
})

test('audio download: a non-403 failure is not retried and the ladder goes on', async () => {
  const dir = tmp()
  const seen = []
  const w = world(dir, { audio: (argv) => { seen.push(argv); return fail('ERROR: Video unavailable') } })
  const t = await transcribe('abc', dir, { language: 'en', deps: w.deps })
  assert.equal(seen.length, 1)
  assert.equal(t.source, 'none')
})
