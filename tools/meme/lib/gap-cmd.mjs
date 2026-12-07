// yt meme gap and yt meme overlap: the command line side of gap.mjs. How-to: docs/how-to/add-memes.md.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { decodeMono, RATE } from '../../audio/lib/pcm.mjs'
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs'
import { memeDir } from './vault.mjs'
import { memeSettings } from './py.mjs'
import { OVERLAP_DB, insertGaps, overlapFindings, peakOf, planGap, soundGain } from './gap.mjs'

const round3 = (x) => Math.round(x * 1000) / 1000
const dbOf = (x) => Math.round(20 * Math.log10(x) * 10) / 10

function flags(args, known) {
  const out = { rest: [] }
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2)
      if (!known.includes(k)) throw new Error(`unknown option --${k}`)
      out[k] = args[++i]
      if (out[k] === undefined) throw new Error(`--${k} needs a value`)
    } else out.rest.push(args[i])
  }
  return out
}

/** Writes mono float samples as a wav file at RATE. */
export function writeWav(file, samples) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-gap-'))
  try {
    const raw = join(dir, 'x.f32')
    writeFileSync(raw, new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength))
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', raw, file], { encoding: 'utf8' })
    if (r.error || r.status !== 0) throw new Error(`ffmpeg could not write ${file}: ${r.error?.message ?? r.stderr}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The time a word ends in the voice's clock, from the heard words [{ word, start, end }]. nth counts from 1.
function wordEnd(words, word, nth = 1) {
  const clean = (w) => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  const hits = words.filter((w) => clean(w.word) === clean(word))
  if (hits.length < nth) throw new Error(`the word "${word}" (number ${nth}) is not in the words file`)
  return hits[nth - 1].end
}

/**
 * yt meme gap --voice voice.wav --plan plan.json [--words words.json] [--out gapped.wav]
 * plan.json: [{ name, sound, word?, nth?, wordEnd?, gapSec? }]: sound is a sound file; word (with the words file) or wordEnd
 * (seconds in the voice) says where the meme belongs. Prints { gaps, sounds }; times in sounds are in the gapped voice's
 * clock, and gainDb puts each sound 6 dB (memes.maxBelowVoiceDb) under the voice peak.
 */
export function gapCmd(args, { config }) {
  const f = flags(args, ['voice', 'plan', 'words', 'out'])
  if (!f.voice || !f.plan) throw new Error('usage: yt meme gap --voice voice.wav --plan plan.json [--words words.json] [--out gapped.wav]')
  const plan = JSON.parse(readFileSync(resolve(f.plan), 'utf8'))
  const words = f.words ? JSON.parse(readFileSync(resolve(f.words), 'utf8')) : null
  const voice = decodeMono(resolve(f.voice))
  const peak = peakOf(voice)
  const below = memeSettings(config).maxBelowVoiceDb
  const planDir = dirname(resolve(f.plan))
  const items = plan.map((p) => {
    const sound = decodeMono(resolve(planDir, p.sound))
    const end = p.wordEnd ?? (words && p.word ? wordEnd(words, p.word, p.nth ?? 1) : null)
    if (end == null) throw new Error(`"${p.name ?? p.sound}" needs wordEnd, or word and --words`)
    const g = planGap(voice, RATE, { wordEnd: end, soundSec: sound.length / RATE, gapSec: p.gapSec ?? null })
    return { name: p.name ?? p.sound, sound: p.sound, soundSec: round3(sound.length / RATE), gainDb: dbOf(soundGain(peak, peakOf(sound), below)), ...g }
  })
  const { samples, shift } = insertGaps(voice, RATE, items.map((i) => ({ at: i.gapAt, sec: i.gapSec })))
  const sounds = items.map((i) => ({ name: i.name, sound: i.sound, at: round3(shift(i.gapAt) + (i.soundAt - i.gapAt)), durSec: i.soundSec, gainDb: i.gainDb }))
  const gaps = items.map((i) => ({ name: i.name, at: i.gapAt, sec: i.gapSec, newAt: shift(i.gapAt) }))
  if (f.out) writeWav(resolve(f.out), samples)
  console.log(JSON.stringify({ gaps, sounds, voiceSec: round3(samples.length / RATE) }, null, 2))
  return 0
}

/**
 * yt meme overlap --voice voice.wav [cut.json] [--sound file@seconds ...] [--threshold dB]
 * The voice is the voice track on the timeline's clock. Cues are the cut's sfx cues with a meme id (files in <output>/memes),
 * or sounds given as file@seconds. Exit 1 and one line per stretch of speech under a sound.
 */
export function overlapCmd(args, { config, root }) {
  const sounds = []
  const rest = []
  let voiceFile = null
  let threshold = OVERLAP_DB
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--voice') voiceFile = args[++i]
    else if (args[i] === '--threshold') threshold = Number(args[++i])
    else if (args[i] === '--sound') sounds.push(args[++i])
    else rest.push(args[i])
  }
  if (!voiceFile) throw new Error('usage: yt meme overlap --voice voice.wav [cut.json] [--sound file@seconds] [--threshold dB]')
  if (!Number.isFinite(threshold)) throw new Error('--threshold needs a number in dB')
  const cues = []
  for (const s of sounds) {
    const at = s.lastIndexOf('@')
    if (at < 0 || !Number.isFinite(Number(s.slice(at + 1)))) throw new Error(`--sound ${s}: use file@seconds`)
    cues.push({ name: s.slice(0, at), file: resolve(s.slice(0, at)), at: Number(s.slice(at + 1)) })
  }
  if (!sounds.length) {
    const cutFile = rest[0] ? resolve(rest[0]) : root && join(root, 'cut.json')
    if (!cutFile || !existsSync(cutFile)) throw new Error('name a cut list, run in a video folder, or pass --sound file@seconds')
    const raw = JSON.parse(readFileSync(cutFile, 'utf8'))
    const dir = memeDir(config)
    for (const c of raw.sfx ?? []) if (c.meme) cues.push({ name: c.meme, file: join(dir, c.file), at: Number(c.at) })
  }
  const voice = decodeMono(resolve(voiceFile))
  const found = overlapFindings(voice, RATE, cues.map((c) => ({ name: c.name, at: c.at, durSec: decodeMono(c.file).length / RATE })), { thresholdDb: threshold })
  for (const x of found) console.error(`meme sound "${x.name}" at ${fmtTimeline(x.at)} plays over speech from ${fmtTimeline(x.from)} to ${fmtTimeline(x.to)} (voice ${x.rmsDb} dBFS)`)
  console.log(`${cues.length} meme sounds checked, ${found.length} over speech`)
  return found.length ? 1 : 0
}
