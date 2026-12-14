// yt voice clone tagtest: the same lines said with different delivery tags, joined into one listening wav to pick a tag by
// ear. Per beat, each tag in order, with a gap between takes. Nothing goes into the reading or the cut list; the lines are
// cached like any read, so a repeat costs nothing.
import fs from 'node:fs'
import path from 'node:path'

import { writeWav } from './assemble.mjs'
import { cleanReadLine, decodeFile, putCache, readItems } from './clone.mjs'
import { checkOwnVoice } from './clone-vendor.mjs'
import { locatorsFor, syncDictionary } from './clone-pronunciation.mjs'

const RATE = 48000
/** A tag as the service gets it: in square brackets. */
export const bracket = (t) => (/^\[.*\]$/.test(t.trim()) ? t.trim() : `[${t.trim()}]`)

/** The listening file's name for a set of beats and tags. */
export const tagtestName = (beats, tags) => `tagtest-b${beats.join('-')}-${tags.map((t) => t.replace(/[^A-Za-z0-9]+/g, '')).join('-')}.wav`

/**
 * Makes (or reads from the cache) every beat x tag line and joins them. Returns
 * { order: [{ beat, tag, chars, cached }], toMake, chars, file } (on a dry run no file, nothing sent).
 */
export async function tagTest({ lines, beats, tags, cfg, voiceId, pron = {}, outDir, dryRun = false, client, decode = decodeFile, gapSec = 0.8, log = () => {} }) {
  if (!beats.length) throw new Error('tagtest needs --beats')
  if (!tags.length) throw new Error('tagtest needs --tags')
  const order = []
  const todo = []
  for (const beat of beats) {
    if (!lines.some((l) => l.beat === beat)) throw new Error(`beat ${beat} has no voice line`)
    for (const tag of tags) {
      const as = lines.map((l) => (l.beat === beat ? { ...l, voiceTag: bracket(tag) } : l))
      const it = readItems({ lines: as, cfg, voiceId, pron }).find((x) => x.line.beat === beat)
      const cached = fs.existsSync(it.file)
      order.push({ beat, tag, chars: it.body.text.length, cached })
      todo.push({ it, beat, tag })
    }
  }
  const need = order.filter((o) => !o.cached)
  const out = { order, toMake: need.length, chars: need.reduce((n, o) => n + o.chars, 0) }
  if (dryRun) return out
  if (need.length) {
    await checkOwnVoice(client, voiceId, cfg.read.model)
    const dict = await syncDictionary({ client, cfg, log })
    for (const { it, beat, tag } of todo) {
      if (fs.existsSync(it.file)) continue
      const body = { ...it.body, ...(dict ? { pronunciation_dictionary_locators: locatorsFor(dict) } : {}) }
      let bytes
      try {
        bytes = await client.speak(voiceId, body, cfg.format)
      } catch (e) {
        throw new Error(`beat ${beat}, ${tag}: ${e.message}`)
      }
      putCache(it.file, bytes)
      log(`beat ${beat} ${bracket(tag)}: made`)
    }
  }
  const gap = new Float32Array(Math.round(gapSec * RATE))
  const parts = []
  todo.forEach(({ it }, k) => {
    if (k) parts.push(gap)
    parts.push(cleanReadLine(decode(it.file)))
  })
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  fs.mkdirSync(outDir, { recursive: true })
  const file = path.join(outDir, tagtestName(beats, tags))
  writeWav(file, all)
  return { ...out, file }
}
