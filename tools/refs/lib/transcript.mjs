// The transcript ladder of yt refs: writes <dir>/transcript.json for one video, trying the cheapest honest source first.
//   1. parakeet-mlx on the audio (English only)
//   2. Supadata native captions (a 206 or transcript-unavailable means none, no charge)
//   3. YouTube's own captions, written subs first, then the auto-subs' original track (<lang>-orig)
//   4. whisper-cli with a VAD model, only when that model file exists
// Every child runs as `taskpolicy -c utility`. The Supadata key is read from the Keychain behind a seam and goes only in the
// x-api-key header: never in a log line, an error or a file. A video with a real transcript.json is left alone.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { RETRY_ARGS, isBlock } from '../../outliers/lib/ytdlp.mjs'
import { refsConfig } from './paths.mjs'
import { readRecord, writeRecord } from './records.mjs'

const UTILITY = ['taskpolicy', '-c', 'utility']
const NOT_ENGLISH = 'not English: parakeet is English only'
const round = (n) => Math.round(n * 100) / 100
const isEnglish = (lang) => !lang || /^en(-|_|$)/i.test(lang)
const wordCount = (segs) => segs.reduce((n, s) => n + (s.text.match(/\S+/g)?.length ?? 0), 0)
const expand = (p) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p)
const firstLine = (s) => String(s ?? '').trim().split('\n').pop().slice(0, 200)

// ---- parsers (pure)

const seg = (start, end, text) => ({ start: round(start), end: round(end), text: text.replace(/\s+/g, ' ').trim() })

/** parakeet-mlx JSON: {text, sentences: [{text, start, end, ...}]}. */
export function parseParakeet(json) {
  return (json.sentences ?? []).map((s) => seg(s.start, s.end, s.text ?? '')).filter((s) => s.text)
}

/** Supadata: {content: [{text, offset, duration}]} in ms (offset_ms and duration_ms are read too). */
export function parseSupadata(json) {
  return (json.content ?? [])
    .map((c) => {
      const from = c.offset ?? c.offset_ms ?? 0
      return seg(from / 1000, (from + (c.duration ?? c.duration_ms ?? 0)) / 1000, c.text ?? '')
    })
    .filter((s) => s.text)
}

/** YouTube json3: events with segs; events without segs and empty or newline-only text are dropped. */
export function parseJson3(json) {
  return (json.events ?? [])
    .filter((e) => Array.isArray(e.segs))
    .map((e) => seg((e.tStartMs ?? 0) / 1000, ((e.tStartMs ?? 0) + (e.dDurationMs ?? 0)) / 1000, e.segs.map((x) => x.utf8 ?? '').join('')))
    .filter((s) => s.text)
}

/** whisper-cli -oj JSON: {transcription: [{offsets: {from, to}, text}]} in ms. */
export function parseWhisper(json) {
  return (json.transcription ?? []).map((t) => seg(t.offsets.from / 1000, t.offsets.to / 1000, t.text ?? '')).filter((s) => s.text)
}

// ---- seams, real versions

/** Runs argv (already prefixed with taskpolicy), resolves { status, stdout, stderr } like spawnSync. */
function realRun(argv, { timeoutMs = 600000 } = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let child
    try {
      child = spawn(argv[0], argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs })
    } catch (error) {
      resolve({ status: null, stdout, stderr: String(error.message) })
      return
    }
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => resolve({ status: null, stdout, stderr: stderr + String(e.message) }))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

async function realGet(url, { headers } = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60000) })
  return { status: res.status, body: await res.text() }
}

/** The Supadata key from the Keychain, or null. Never logged. */
function realKey() {
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'supadata-api-key', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch {
    return null
  }
}

// ---- the ladder

/** A copy of text with every occurrence of secret removed. */
const scrub = (text, secret) => (secret ? String(text).split(secret).join('[key]') : String(text))

/**
 * Writes <dir>/transcript.json and returns it. Already there with a source other than 'none': returned as is, no calls.
 * opts: duration (seconds, sizes the timeouts), language (the snapshot's, or null), config, deps (run, get, key, log, now, vadModel, whisperModel).
 */
export async function transcribe(id, dir, { duration = null, language = null, config = null, deps = {} } = {}) {
  const file = path.join(dir, 'transcript.json')
  const old = readRecord(file, { kind: 'transcript' })
  if (old && old.source && old.source !== 'none') return old

  const cfg = refsConfig(config).transcript
  const run = deps.run ?? realRun
  const get = deps.get ?? realGet
  const getKey = deps.key ?? realKey
  const log = deps.log ?? ((l) => console.log(l))
  const now = deps.now ?? Date.now
  const vadModel = expand(deps.vadModel ?? cfg.vadModel)
  const whisperModel = expand(deps.whisperModel ?? cfg.whisperModel)
  const lang = language ?? null
  const english = isEnglish(lang)
  const slow = Math.max(600000, (duration ?? 0) * 1000)
  const child = (argv, ms) => (deps.run ? run([...UTILITY, ...argv]) : realRun([...UTILITY, ...argv], { timeoutMs: ms }))
  const url = `https://www.youtube.com/watch?v=${id}`
  const reasons = []

  const pk = path.join(dir, 'pk')
  const wav = path.join(dir, 'audio.wav')
  const mine = () => fs.readdirSync(dir).filter((f) => /^(audio\.|subs\.|whisper\.)/.test(f))
  const cleanup = () => {
    fs.rmSync(pk, { recursive: true, force: true })
    for (const f of mine()) fs.rmSync(path.join(dir, f), { force: true })
  }

  /** Audio download then 16 kHz mono wav. Returns the failure text, or null when audio.wav is ready. */
  let audioState
  const audio = async () => {
    if (audioState !== undefined) return audioState
    const attempts = [['bestaudio', []], ['ba/b', []], ['ba/b', RETRY_ARGS]]
    let i = 0
    let r
    for (;;) {
      const [format, extra] = attempts[i]
      r = await child(['yt-dlp', '--no-warnings', ...extra, '-f', format, '-o', path.join(dir, 'audio.%(ext)s'), '--', url], slow)
      if (r.status === 0) break
      const stderr = String(r.stderr)
      const forbidden = /HTTP Error 403/i.test(stderr)
      // 403: next format, then the android_vr client. Bot check or 429: straight to the android_vr client, once.
      const next = forbidden ? i + 1 : isBlock(stderr) && i < 2 ? 2 : attempts.length
      if (next >= attempts.length || next === i) return (audioState = `audio download failed: ${firstLine(stderr)}`)
      log(`yt-dlp refused the audio of ${id}; retrying (${attempts[next][0]}${attempts[next][1].length ? ', android_vr' : ''})`)
      i = next
    }
    const src = fs.readdirSync(dir).find((f) => /^audio\.(?!wav$)/.test(f))
    if (!src) return (audioState = 'audio download left no file')
    const f = await child(['ffmpeg', '-threads', '8', '-y', '-i', path.join(dir, src), '-ar', '16000', '-ac', '1', wav], slow)
    return (audioState = f.status === 0 ? null : `ffmpeg failed: ${firstLine(f.stderr)}`)
  }

  const done = (source, segments, reason = null) => {
    const t = { schema_version: 1, fetched_at: new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z'), source, language: lang, words: wordCount(segments), reason, segments }
    writeRecord(file, t)
    return t
  }

  fs.mkdirSync(dir, { recursive: true })
  try {
    // 1. parakeet (English only)
    if (english) {
      const bad = await audio()
      if (bad) reasons.push(bad)
      else {
        const r = await child(['parakeet-mlx', wav, '--output-format', 'json', '--output-dir', pk], slow)
        const out = r.status === 0 && fs.existsSync(pk) ? fs.readdirSync(pk).find((f) => f.endsWith('.json')) : null
        if (out) return done('parakeet', parseParakeet(JSON.parse(fs.readFileSync(path.join(pk, out), 'utf8'))))
        reasons.push(`parakeet failed: ${firstLine(r.stderr)}`)
      }
    }

    // 2. Supadata
    const key = getKey()
    if (!key) reasons.push('no Supadata key')
    else {
      try {
        const q = `url=${encodeURIComponent(url)}&mode=native${english ? '' : `&lang=${encodeURIComponent(lang)}`}`
        const res = await get(`https://api.supadata.ai/v1/transcript?${q}`, { headers: { 'x-api-key': key } })
        const body = scrub(typeof res.body === 'string' ? res.body : Buffer.from(res.body).toString('utf8'), key)
        const json = res.status === 200 ? JSON.parse(body) : null
        const segs = json ? parseSupadata(json) : []
        if (segs.length) return done('supadata', segs)
        reasons.push(`supadata gave nothing (${res.status})`)
      } catch (e) {
        const why = scrub(e.message, key)
        log(`supadata failed for ${id}: ${why}`)
        reasons.push(`supadata failed: ${why}`)
      }
    }

    // 3. YouTube captions: written subs, then the auto-subs' original track
    const code = english ? 'en' : lang.split(/[-_]/)[0]
    const tries = [
      ['captions-written', english ? ['--write-subs', '--sub-langs', 'en,en-US,en-GB'] : ['--write-subs', '--sub-langs', lang]],
      ['captions-en-orig', ['--write-auto-subs', '--sub-langs', `${code}-orig`]],
    ]
    for (const [source, flags] of tries) {
      for (const f of mine().filter((x) => x.startsWith('subs.'))) fs.rmSync(path.join(dir, f), { force: true })
      let r = await child(['yt-dlp', '--no-warnings', '--skip-download', ...flags, '--sub-format', 'json3', '--sleep-subtitles', '3', '-o', path.join(dir, 'subs.%(ext)s'), '--', url], slow)
      if (r.status !== 0 && isBlock(r.stderr)) r = await child(['yt-dlp', '--no-warnings', ...RETRY_ARGS, '--skip-download', ...flags, '--sub-format', 'json3', '--sleep-subtitles', '3', '-o', path.join(dir, 'subs.%(ext)s'), '--', url], slow)
      const sub = fs.readdirSync(dir).find((f) => /^subs\..*\.json3$/.test(f))
      if (sub) {
        const segs = parseJson3(JSON.parse(fs.readFileSync(path.join(dir, sub), 'utf8')))
        if (segs.length) return done(source, segs)
      }
      reasons.push(`${source}: none${r.status === 0 ? '' : ` (${firstLine(r.stderr)})`}`)
    }

    // 4. whisper with VAD, only when its model exists
    if (!fs.existsSync(vadModel)) return done('none', [], english ? 'no VAD model for whisper' : NOT_ENGLISH)
    const bad = await audio()
    if (bad) return done('none', [], english ? bad : NOT_ENGLISH)
    const of = path.join(dir, 'whisper')
    const r = await child(['whisper-cli', '-m', whisperModel, '-f', wav, '-l', english ? 'en' : code, '-t', '8', '-oj', '-of', of, '--vad', '--vad-model', vadModel], slow)
    if (r.status === 0 && fs.existsSync(`${of}.json`)) {
      const segs = parseWhisper(JSON.parse(fs.readFileSync(`${of}.json`, 'utf8')))
      if (segs.length) return done('whisper-vad', segs)
    }
    return done('none', [], english ? `whisper failed: ${firstLine(r.stderr)}` : NOT_ENGLISH)
  } finally {
    cleanup()
  }
}
