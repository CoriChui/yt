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
    const body = { text: spokenText(line.text, pron), model_id: cfg.read.model, voice_settings: cfg.read.settings }
    if (i > 0) body.previous_text = spokenText(lines[i - 1].text, pron)
    if (i + 1 < lines.length) body.next_text = spokenText(lines[i + 1].text, pron)
    const key = sha16(JSON.stringify([voiceId, body]))
    return { line, body, key, file: path.join(cfg.cache, `${key}.wav`) }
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

/** Writes bytes to a cache file through a .part file, so a failed call never leaves half a result. */
function putCache(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, bytes)
  fs.renameSync(`${file}.part`, file)
}

const lineName = (l) => `line ${l.n} (beat ${l.beat}${l.label ? ` "${l.label}"` : ''})`

/**
 * yt voice clone read. only: a Set of beat numbers to make (others are only read from the cache). dryRun: counts only.
 * Returns { toMake, cached, chars } on a dry run, else { made, cached, wrote (the reading, or null), missing (line ns) }.
 */
export async function runRead({ lines, cfg, voiceId, pron = {}, only = null, outDir, dryRun = false, client, decode = decodeFile, gapSec = 0.6, log = () => {} }) {
  if (only) {
    const voiced = new Set(lines.map((l) => l.beat))
    const bad = [...only].filter((b) => !voiced.has(b))
    if (bad.length) throw new Error(`beat ${bad.join(', ')} has no voice line`)
  }
  const items = readItems({ lines, cfg, voiceId, pron })
  const isCached = (it) => fs.existsSync(it.file)
  const wanted = items.filter((it) => !only || only.has(it.line.beat))
  const toMake = wanted.filter((it) => !isCached(it))
  const cached = wanted.length - toMake.length
  if (dryRun) return { toMake: toMake.length, cached, chars: toMake.reduce((n, it) => n + it.body.text.length, 0) }
  if (toMake.length) await checkOwnVoice(client, voiceId)
  for (const it of toMake) {
    let bytes
    try {
      bytes = await client.speak(voiceId, it.body, cfg.format)
    } catch (e) {
      const bare = Object.fromEntries(Object.entries(it.body).filter(([k]) => k !== 'previous_text' && k !== 'next_text'))
      if (Object.keys(bare).length === Object.keys(it.body).length) throw new Error(`${lineName(it.line)}: ${e.message}`)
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
    const x = trimSilence(decode(it.file))
    if (k) { parts.push(gap); t += gap.length }
    side.push({ n: it.line.n, beat: it.line.beat, label: it.line.label, line: it.line.text, file: it.file, start: r3(t / RATE), end: r3((t + x.length) / RATE) })
    parts.push(x)
    t += x.length
  })
  const samples = new Float32Array(t)
  let o = 0
  for (const x of parts) { samples.set(x, o); o += x.length }
  fs.mkdirSync(outDir, { recursive: true })
  const wav = path.join(outDir, 'voice-clone.wav')
  writeWav(wav, samples)
  fs.writeFileSync(path.join(outDir, 'voice-clone.json'), `${JSON.stringify({ clone: true, mode: 'read', voiceId, model: cfg.read.model, sec: r3(t / RATE), lines: side }, null, 1)}\n`)
  return { made: toMake.length, cached, wrote: wav, missing: [] }
}
