// yt voice clone: the owner's cloned voice reads the script (read) or re-voices the owner's booth reading (revoice).
// Ported from episode 1's tts.py and sts.py. Every reply is cached by what was sent, the voice, the model and the
// settings, so a second run sends nothing. The service client (lib/clone-vendor.mjs) and the decoder are injected.
//
// Both write a reading and a sidecar next to it in <output>/audio: { clone: true, mode, voiceId, lines: [{ n, beat, label,
// line, file, start, end }] }. `clone: true` is what yt voice clone mark and lint read to know a line is in the clone.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { writeWav } from './assemble.mjs'
import { checkOwnVoice } from './clone-vendor.mjs'
import { buildJobs, importInbox } from './clone-mcp.mjs'
import { lineRulesHash, locatorsFor, syncDictionary } from './clone-pronunciation.mjs'
import { soundRuns } from '../../audio/lib/clicks.mjs'

const RATE = 48000
const r3 = (x) => +x.toFixed(3)
const sha16 = (...parts) => {
  const h = createHash('sha1')
  for (const p of parts) h.update(p)
  return h.digest('hex').slice(0, 16)
}

/** "3,7-9" -> Set {3, 7, 8, 9}. Throws naming the spec when it is not beat numbers. */
export function parseBeats(spec) {
  const out = new Set()
  for (const part of String(spec).split(',').map((s) => s.trim())) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part)
    const a = m && Number(m[1])
    const b = m && Number(m[2] ?? m[1])
    if (!m || a < 1 || b < a) throw new Error(`--beats "${spec}": use beat numbers like 3,7-9`)
    for (let i = a; i <= b; i++) out.add(i)
  }
  return out
}

/** The text as the voice should say it: each pronounce.json word (whole words only) replaced by how it is said. */
export function spokenText(text, pron = {}) {
  let t = String(text)
  for (const [word, say] of Object.entries(pron)) {
    if (word.startsWith('_')) continue
    t = t.replace(new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'), say)
  }
  return t
}

/** Where a voice file's clone sidecar is: the file's stem before the first dot, plus .json (voice-clone.loud.wav -> voice-clone.json). */
export const sidecarFor = (voiceFile) => path.join(path.dirname(voiceFile), `${path.basename(voiceFile).split('.')[0]}.json`)

/**
 * One item per line: { line, body, key, file }. The body is what the service gets: the spoken text, the model, the
 * settings and the neighbouring lines as context (so the reading flows). The key hashes the voice and the body.
 */
export function readItems({ lines, cfg, voiceId, pron = {} }) {
  return lines.map((line, i) => {
    const spoken = spokenText(line.text, pron)
    const tag = (line.voiceTag ?? cfg.read.deliveryTag ?? '').trim()
    const flatEnds = cfg.read.flatEnds ?? false
    const text = flatEnds ? spoken.replace(/[?!]+(\s*)$/, '.$1') : spoken
    const body = { text: tag ? `${tag} ${text}` : text, model_id: cfg.read.model, voice_settings: cfg.read.settings }
    if (i > 0) body.previous_text = spokenText(lines[i - 1].text, pron)
    if (i + 1 < lines.length) body.next_text = spokenText(lines[i + 1].text, pron)
    // a line that uses a listed word also hashes the rules it uses; every other line keeps the key it always had
    const rules = lineRulesHash(spoken, cfg.pronunciation ?? [])
    const key = sha16(JSON.stringify(rules ? [voiceId, body, rules] : [voiceId, body]))
    // Keep only a delivery hash beside the original words, so partial reads can detect a changed delivery.
    // No hash for the defaults lets readings saved before delivery settings keep their takes.
    const delivery = tag || flatEnds ? sha16(JSON.stringify([tag, flatEnds])) : null
    return { line, body, key, rules, delivery, file: path.join(cfg.cache, `${key}.wav`) }
  })
}

/** Any audio file to 48 kHz mono float samples, with ffmpeg. */
export function decodeFile(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim()}`)
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + Math.floor(r.stdout.length / 4) * 4))
}

/** The model's own silence cut off both ends (-50 dB), keeping 30 ms before the voice and 80 ms after it. */
export function trimSilence(x) {
  const floor = 10 ** (-50 / 20)
  let a = 0
  while (a < x.length && Math.abs(x[a]) <= floor) a++
  if (a === x.length) return x
  let b = x.length - 1
  while (b > a && Math.abs(x[b]) <= floor) b--
  return x.subarray(Math.max(0, a - Math.round(0.03 * RATE)), Math.min(x.length, b + Math.round(0.08 * RATE)))
}

// The service sometimes ends a line with a pop: its last 10 to 30 ms, after a lull of about 0.4 s past the last word
// (gta6, 2026-11-23: 15 of 58 lines), and it could start one the same way. A burst that short, that far from the speech,
// is not a word, so it is zeroed. A t or a k released right after the word sits much closer and stays. Sound here is
// what trimSilence keeps (a peak over -50 dB): a raw pop can peak near -41 dB, under the check's floor for a loud file.
const FRAME = Math.round(0.01 * RATE)
function dropEdgeClicks(x, { maxClickSec = 0.12, minLullSec = 0.25 } = {}) {
  const runs = soundRuns(x, RATE, { peakDb: -50 }).runs.map((r) => [r.a, r.b])
  const isClick = (r, gap) => (r[1] - r[0]) / 100 <= maxClickSec && gap / 100 >= minLullSec
  const pad = Math.round(0.03 * RATE)
  let y = x
  while (runs.length > 1 && isClick(runs[runs.length - 1], runs[runs.length - 1][0] - runs[runs.length - 2][1])) {
    const [a] = runs.pop()
    if (y === x) y = Float32Array.from(x)
    y.fill(0, Math.max(runs[runs.length - 1][1] * FRAME, a * FRAME - pad))
  }
  while (runs.length > 1 && isClick(runs[0], runs[1][0] - runs[0][1])) {
    const [, b] = runs.shift()
    if (y === x) y = Float32Array.from(x)
    y.fill(0, 0, Math.min(runs[0][0] * FRAME, b * FRAME + pad))
  }
  return y
}

/** One read line ready to join: edge clicks dropped, silence trimmed, 10 ms fades in and out so no seam clicks. */
export function cleanReadLine(x) {
  const y = Float32Array.from(trimSilence(dropEdgeClicks(x)))
  const f = Math.min(Math.round(0.01 * RATE), Math.floor(y.length / 2))
  for (let i = 0; i < f; i++) { const g = i / f; y[i] *= g; y[y.length - 1 - i] *= g }
  return y
}

/** Writes bytes to a cache file through a .part file, so a failed call never leaves half a result. */
export function putCache(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, bytes)
  fs.renameSync(`${file}.part`, file)
}

/** A 48 kHz mono 16-bit WAV in memory: what one piece is sent as. */
export function wav16(samples) {
  const data = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

/** RMS in frames of `sec` seconds. */
function envelope(x, rate, sec) {
  const w = Math.max(1, Math.round(sec * rate))
  const n = Math.floor(x.length / w)
  const out = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    let s = 0
    for (let i = k * w; i < (k + 1) * w; i++) s += x[i] * x[i]
    out[k] = Math.sqrt(s / w)
  }
  return out
}

/** The level a piece is matched on: the 90th percentile of its 50 ms RMS (as sts.py). */
function level(x, rate) {
  const e = [...envelope(x, rate, 0.05)].sort((a, b) => a - b)
  if (!e.length) return 1e-9
  return e[Math.min(e.length - 1, Math.floor(0.9 * (e.length - 1) + 0.5))] + 1e-9
}

/**
 * One piece back from the service, fitted to the original (as sts.py): lined up by the 10 ms loudness curve (lags of
 * -100 to 100 ms; the service pads a little), cut or padded to the original's length, brought to its level, 10 ms fades.
 * The level match never lifts by more than maxGainDb (voice.clone.revoice.maxGainDb): a reply that needs more is near
 * silence, and lifting it would bring its noise up to speech level, so it throws instead.
 */
export function fitPiece(orig, got, rate = RATE, { maxGainDb = 12 } = {}) {
  const a = envelope(orig, rate, 0.01)
  const b = envelope(got, rate, 0.01)
  const score = (L) => {
    let s = 0
    for (let i = 0; ; i++) {
      const ia = L >= 0 ? i + L : i
      const ib = L >= 0 ? i : i - L
      if (ia >= a.length || ib >= b.length) break
      s += a[ia] * b[ib]
    }
    return s
  }
  let lag = 0
  let best = -Infinity
  for (let L = -10; L <= 10; L++) {
    const s = score(L)
    if (s > best + 1e-12) { best = s; lag = L }
  }
  // lag > 0: the result starts early, so it moves later; lag < 0: it starts late, so its head is cut
  const shift = Math.round(lag * 0.01 * rate)
  const v = new Float32Array(orig.length)
  for (let i = 0; i < v.length; i++) {
    const j = i - shift
    if (j >= 0 && j < got.length) v[i] = got[j]
  }
  const gain = level(orig, rate) / level(v, rate)
  const gainDb = 20 * Math.log10(gain)
  if (gainDb > maxGainDb) {
    throw new Error(`the clone sent back near silence: matching the booth level needs +${gainDb.toFixed(1)} dB, over the ${maxGainDb} dB cap (voice.clone.revoice.maxGainDb); listen to the piece, re-record it or raise the cap`)
  }
  for (let i = 0; i < v.length; i++) v[i] *= gain
  const f = Math.min(Math.floor(v.length / 2), Math.round(0.01 * rate))
  for (let i = 0; i < f; i++) { v[i] *= i / f; v[v.length - 1 - i] *= i / f }
  return v
}

/**
 * yt voice clone revoice. samples: the booth reading (48 kHz mono); pieces: voice-assembled.json's pieces ({ lines, at,
 * sec }); booth: the booth state (its lines give beat, label and text). A piece under 0.3 s or silent is skipped.
 * Returns { toMake, cached, seconds } on a dry run, else { made, cached, skipped, wrote }.
 */
export async function runRevoice({ samples, pieces, booth, cfg, voiceId, outDir, dryRun = false, client, decode = decodeFile, log = () => {} }) {
  const sorted = [...pieces].sort((p, q) => p.at - q.at)
  const items = []
  let skipped = 0
  sorted.forEach((p, k) => {
    const i0 = Math.round(p.at * RATE)
    const next = k + 1 < sorted.length ? Math.round(sorted[k + 1].at * RATE) : samples.length
    const i1 = Math.min(Math.round((p.at + p.sec) * RATE), next, samples.length)
    const piece = samples.subarray(i0, Math.max(i0, i1))
    if (piece.length < 0.3 * RATE || !piece.some((v) => v !== 0)) { skipped++; return }
    const send = wav16(piece)
    // voice.clone.revoice.seeds: line number -> seed, for another take of the piece that holds the line. No seed keeps the
    // key it always had, so the pieces made before seeds existed stay cached.
    const seed = p.lines.map((n) => cfg.revoice.seeds?.[n]).find((s) => Number.isInteger(s))
    const key = sha16(send, JSON.stringify(seed === undefined ? [voiceId, cfg.revoice.model, cfg.revoice.settings] : [voiceId, cfg.revoice.model, cfg.revoice.settings, seed]))
    items.push({ p, i0, piece, send, seed, file: path.join(cfg.cache, `rv-${key}.wav`) })
  })
  const toMake = items.filter((it) => !fs.existsSync(it.file))
  const cached = items.length - toMake.length
  if (dryRun) return { toMake: toMake.length, cached, seconds: r3(toMake.reduce((s, it) => s + it.piece.length / RATE, 0)) }
  if (toMake.length) await checkOwnVoice(client, voiceId, cfg.revoice.model)
  for (const it of toMake) {
    let bytes
    try {
      bytes = await client.revoice(voiceId, it.send, it.seed === undefined ? cfg.revoice : { ...cfg.revoice, seed: it.seed }, cfg.format)
    } catch (e) {
      throw new Error(`the piece at ${it.p.at.toFixed(2)} s (lines ${it.p.lines.join(', ')}): ${e.message}`)
    }
    putCache(it.file, bytes)
    log(`made the piece at ${it.p.at.toFixed(2)} s (lines ${it.p.lines.join(', ')})`)
  }
  const y = new Float32Array(samples.length)
  const byN = new Map((booth?.lines ?? []).map((l) => [l.n, l]))
  const side = []
  for (const it of items) {
    try {
      y.set(fitPiece(it.piece, decode(it.file), RATE, { maxGainDb: cfg.revoice.maxGainDb ?? 12 }), it.i0)
    } catch (e) {
      throw new Error(`the piece at ${it.p.at.toFixed(2)} s (lines ${it.p.lines.join(', ')}): ${e.message}`)
    }
    for (const n of it.p.lines) {
      const l = byN.get(n) ?? {}
      side.push({ n, beat: l.beat ?? null, label: l.label ?? '', line: String(l.text ?? '').replace(/\s+/g, ' ').trim(), file: it.file, start: r3(it.i0 / RATE), end: r3((it.i0 + it.piece.length) / RATE) })
    }
  }
  fs.mkdirSync(outDir, { recursive: true })
  const wav = path.join(outDir, 'voice-revoiced.wav')
  writeWav(wav, y)
  fs.writeFileSync(path.join(outDir, 'voice-revoiced.json'), `${JSON.stringify({ clone: true, mode: 'revoice', voiceId, model: cfg.revoice.model, sec: r3(y.length / RATE), lines: side }, null, 1)}\n`)
  return { made: toMake.length, cached, skipped, wrote: wav }
}

const lineName = (l) => `line ${l.n} (beat ${l.beat}${l.label ? ` "${l.label}"` : ''})`

/** A stable id for a line: its label and its own words, never its number or its neighbours. */
export const lineId = (line) => sha16(JSON.stringify([String(line.label ?? '').trim(), String(line.text ?? line.line ?? '').replace(/\s+/g, ' ').trim()]))

/**
 * The saved reading's lines matched to the current ones by what the line is, not by its number (beats can be removed or
 * renumbered since the save): the same label and words first, then the same words, then the same label (a line whose words
 * were edited). Old sidecars carry no id, so the match is by text and label. Returns Map(line.n -> sidecar line).
 */
export function matchSaved(lines, saved) {
  const left = saved.map((e) => ({ e, id: e.id ?? lineId(e), text: String(e.line ?? '').replace(/\s+/g, ' ').trim(), label: String(e.label ?? '').trim(), used: false }))
  const out = new Map()
  const pass = (ok) => {
    for (const l of lines) {
      if (out.has(l.n)) continue
      const t = String(l.text).replace(/\s+/g, ' ').trim()
      const hit = left.find((x) => !x.used && ok(x, l, t))
      if (hit) { hit.used = true; out.set(l.n, hit.e) }
    }
  }
  pass((x, l) => x.id === lineId(l))
  pass((x, l, t) => x.text === t)
  pass((x, l) => x.label && x.label === String(l.label ?? '').trim())
  return out
}

/**
 * The saved reading to splice into, or null (none saved, or another voice). Every line keeps the take the saved reading has
 * unless it was asked for and changed, or has no saved take. Matched by line id, so removed or renumbered beats cost nothing.
 * Returns { byN: Map(line.n -> sidecar line), old: samples of the saved file or null }.
 */
function spliceBase({ lines, voiceId, outDir, decode }) {
  let side
  try {
    side = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  } catch {
    return null
  }
  if (!side || side.mode !== 'read' || side.voiceId !== voiceId || !Array.isArray(side.lines)) return null
  const byN = matchSaved(lines, side.lines)
  // the saved reading's own samples, so a kept line stays exactly as it is in the file (never re-cut from its take)
  let old = null
  try {
    old = decode(path.join(outDir, 'voice-clone.wav'))
  } catch { /* no reading file to cut from: kept lines are cut from their takes */ }
  return { byN, old, saved: side.lines }
}

/**
 * yt voice clone read. only: a Set of beat numbers to make (others are only read from the cache). dryRun: counts only.
 * recut: a Set of beats (inside only) whose line is cut from its cache file again although its text is the same (another
 * take was put there). Returns { toMake, cached, chars } on a dry run, else { made, cached, wrote (the reading, or null), missing (line ns) }.
 */
export async function runRead({ lines, cfg, voiceId, pron = {}, only = null, recut = null, neighbours = false, outDir, dryRun = false, client, decode = decodeFile, gapSec = 0.6, mcp = null, log = () => {} }) {
  let items = readItems({ lines, cfg, voiceId, pron });
  // a one-line edit costs one line: every other line keeps the take the saved reading has, whatever its neighbours now say.
  // neighbours: true makes a line again when a neighbour's words changed (its key hashes them), the old behaviour.
  const splice = neighbours ? null : spliceBase({ lines, voiceId, outDir, decode })
  if (only) {
    const voiced = new Set(lines.map((l) => l.beat))
    // a beat whose line was deleted: named in --beats, it is dropped from the saved reading (nothing else is touched)
    const matched = new Set(splice ? [...splice.byN.values()] : [])
    const dropped = (b) => splice && (splice.saved ?? []).some((e) => e.beat === b && !matched.has(e))
    const bad = [...only].filter((b) => !voiced.has(b) && !dropped(b))
    if (bad.length) throw new Error(`beat ${bad.join(', ')} has no voice line`)
  }
  if (splice) {
    items = items.map((it) => {
      const e = splice.byN.get(it.line.n)
      if (!e || typeof e.file !== 'string' || !fs.existsSync(e.file)) return it
      const same = spokenText(e.line, pron) === spokenText(it.line.text, pron) && (e.rules ?? null) === it.rules && (e.delivery ?? null) === it.delivery
      // asked for and changed (or another take put there): made again; a line not asked for keeps what it has
      if (only?.has(it.line.beat) && (!same || recut?.has(it.line.beat))) return it
      if (!only && !same) return it
      return { ...it, file: e.file, kept: true, savedText: e.line }
    })
  }
  const isCached = (it) => fs.existsSync(it.file)
  const wanted = items.filter((it) => !only || only.has(it.line.beat))
  const toMake = wanted.filter((it) => !isCached(it))
  const cached = wanted.length - toMake.length
  if (dryRun) return { toMake: toMake.length, cached, chars: toMake.reduce((n, it) => n + it.body.text.length, 0) }
  // the MCP path: 'jobs' only lists what to make; 'import' takes the files the lead saved, and the API makes the rest only if allowed
  if (mcp?.mode === 'jobs') return { jobs: buildJobs({ toMake, voiceId, cfg, outDir }), cached }
  let apiList = toMake
  if (mcp?.mode === 'import') {
    const r = importInbox({ toMake, outDir, convert: mcp.convert, log })
    apiList = r.left
    if (apiList.length && !mcp.allowApi) throw new Error(`${apiList.length} line(s) not in the MCP inbox (${apiList.map((it) => it.line.n).join(', ')}); save them there or add --allow-api to make them with the API at full price`)
  }
  if (apiList.length) await checkOwnVoice(client, voiceId, cfg.read.model)
  // the dictionary for these rules (made once), named on every line sent
  const dict = apiList.length ? await syncDictionary({ client, cfg, log }) : null
  for (const it of apiList) {
    const sendBody = dict ? { ...it.body, pronunciation_dictionary_locators: locatorsFor(dict) } : it.body
    let bytes
    try {
      bytes = await client.speak(voiceId, sendBody, cfg.format)
    } catch (e) {
      // only a refused request (400, 422: often the context) is tried again without it; a 401, 429 or 5xx is not, since
      // a 5xx may already have been billed and a second call would pay twice
      const bare = Object.fromEntries(Object.entries(sendBody).filter(([k]) => k !== 'previous_text' && k !== 'next_text'))
      const refused = e?.status === 400 || e?.status === 422
      if (!refused || Object.keys(bare).length === Object.keys(sendBody).length) throw new Error(`${lineName(it.line)}: ${e.message}`)
      try {
        bytes = await client.speak(voiceId, bare, cfg.format)
      } catch (e2) {
        throw new Error(`${lineName(it.line)}: ${e2.message}`)
      }
    }
    putCache(it.file, bytes)
    log(`made ${lineName(it.line)}`)
  }
  const missing = items.filter((it) => !isCached(it)).map((it) => it.line.n)
  if (missing.length) return { made: toMake.length, cached, wrote: null, missing }
  const parts = []
  const side = []
  let t = 0
  const gap = new Float32Array(Math.round(gapSec * RATE))
  items.forEach((it, k) => {
    const e = it.kept ? splice?.byN.get(it.line.n) : null
    const [a, b] = Array.isArray(e?.samples) ? e.samples : [Math.round((e?.start ?? 0) * RATE), Math.round((e?.end ?? 0) * RATE)]
    const seg = e && splice.old && b > a ? splice.old.subarray(a, b) : null
    const x = seg ?? cleanReadLine(decode(it.file))
    const rules = it.kept ? e?.rules : it.rules
    const delivery = it.kept ? e?.delivery : it.delivery
    if (k) { parts.push(gap); t += gap.length }
    side.push({ id: lineId(it.line), n: it.line.n, beat: it.line.beat, label: it.line.label, line: it.kept ? it.savedText : it.line.text, ...(rules ? { rules } : {}), ...(delivery ? { delivery } : {}), file: it.file, start: r3(t / RATE), end: r3((t + x.length) / RATE), samples: [t, t + x.length] })
    parts.push(x)
    t += x.length
  })
  const samples = new Float32Array(t)
  let o = 0
  for (const x of parts) { samples.set(x, o); o += x.length }
  fs.mkdirSync(outDir, { recursive: true })
  const wav = path.join(outDir, 'voice-clone.wav')
  writeWav(wav, samples)
  fs.writeFileSync(path.join(outDir, 'voice-clone.json'), `${JSON.stringify({ clone: true, mode: 'read', voiceId, model: cfg.read.model, sec: r3(t / RATE), lines: side, ...(splice ? { splice: { beats: items.filter((it) => !it.kept).map((it) => it.line.beat) } } : {}) }, null, 1)}\n`)
  return { made: toMake.length, cached, wrote: wav, missing: [] }
}
