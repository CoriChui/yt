// The guide voice for the storyboard draft: each line read by Kokoro (am_liam by default) through the same guide
// script the voice booth uses, then made a 48 kHz stereo wav in the shared cache. Like the say lines, a reading is
// cached by what it depends on: engine, voice, text, slot, speed, fitting mode and pronunciations. Matched readings stay at clone speed.
// A stand-in for hearing the pace; it never reaches a final cut.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { DEFAULT_GUIDE_VOICE, guideCommand, guideInstalled, runGuide } from '../../voice/lib/guide-run.mjs'
import { defaultFfmpeg } from './tts.mjs'

const hash = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12)
const slotKey = (slot) => Math.round(slot * 100) / 100

/** The cached file of one guide reading: tts-<12 hex>.wav in `cache`. */
export const guideFile = (cache, { line, slot, voice = DEFAULT_GUIDE_VOICE, speed = 1, fit = true, pron = null }) => path.join(cache, `tts-${hash(['guide', voice, line, slotKey(slot), speed, fit, pron])}.wav`)

/**
 * Reads these lines with the guide voice. lines: [{ n, line, slot }] (slot: seconds the line has before its beat
 * ends). Returns a Map n -> wav path. Only lines with no cached file are read, in one guide run. run, ff are
 * injectable: run(spec) resolves the guide's printed lines (see guide-run.mjs), ff takes an ffmpeg argument list.
 * Throws a plain sentence when the guide fails or leaves a line unread.
 */
export async function guideTts(lines, { cache, python, voice = DEFAULT_GUIDE_VOICE, speed = 1, fit = true, pronFile = null, run = runGuide, ff = defaultFfmpeg }) {
  const files = new Map()
  const todo = []
  const pron = pronFile && fs.existsSync(pronFile) ? fs.readFileSync(pronFile, 'utf8') : null
  for (const l of lines) {
    const out = guideFile(cache, { ...l, voice, speed, fit, pron })
    files.set(l.n, out)
    if (!fs.existsSync(out)) todo.push({ ...l, out })
  }
  if (!todo.length) return files
  const work = path.join(cache, `guide-${process.pid}`)
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  try {
    const list = path.join(work, 'lines.json')
    fs.writeFileSync(list, JSON.stringify({ lines: todo.map((l) => ({ n: l.n, slug: `sb-${l.n}`, text: l.line, slotStart: 0, slotEnd: Math.max(0.5, l.slot) })) }))
    await run(guideCommand({ guidePython: python, list, outDir: work, pronFile: pronFile && fs.existsSync(pronFile) ? pronFile : null, voice, speed, fit }))
    const indexFile = path.join(work, 'guides.json')
    const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {}
    for (const l of todo) {
      const got = index[`sb-${l.n}`]
      const src = got && path.join(work, got.file)
      if (!src || !fs.existsSync(src)) throw new Error(`the guide voice made no reading for line ${l.n}`)
      await ff(['-i', src, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-ac', '2', '-c:a', 'pcm_s16le', `${l.out}.part.wav`])
      fs.renameSync(`${l.out}.part.wav`, l.out)
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  return files
}

export { guideInstalled }
