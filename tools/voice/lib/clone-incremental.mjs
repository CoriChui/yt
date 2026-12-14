// yt voice clone apply, the short way (owner, 2026-12-14: "why can't rebuild just cut the first part and replace it with
// new"). When the last apply left a chained and levelled reading, only the lines that changed are chained, levelled and
// heard again; every other line is moved over from the old file as it is, at the gain the last apply put on it.
// Pure steps here; applyAfterRead (clone-apply.mjs) runs them. The decoder, the writer and the loudness meter are injected.
import fs from 'node:fs'
import path from 'node:path'

const RATE = 48000
const PAD_SEC = 0.3
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
export const LOUDNESS_NOTE_LU = 0.5

const span = (l) => (Array.isArray(l.samples) ? l.samples : [Math.round(l.start * RATE), Math.round(l.end * RATE)])

/**
 * Which lines of the new reading are the old file's: the same text, the same take file and bytes, the same length.
 * Returns { kept: [{ i (new index), j (old index) }], changed: [new indexes], removed: [old indexes] }.
 */
export function diffLines(oldLines, newLines, tolSec = 0.002) {
  const taken = new Set()
  const kept = []
  const changed = []
  newLines.forEach((l, i) => {
    const j = oldLines.findIndex((o, k) => !taken.has(k) && o.file === l.file && (!o.take || !l.take || o.take === l.take) && oneLine(o.line) === oneLine(l.line) && Math.abs((o.end - o.start) - (l.end - l.start)) <= tolSec)
    if (j < 0) changed.push(i)
    else { taken.add(j); kept.push({ i, j }) }
  })
  return { kept, changed, removed: oldLines.map((_, j) => j).filter((j) => !taken.has(j)) }
}

/**
 * The gain, in dB, a levelled file has over the chained one it was made from. One linear gain (as loudness --fix puts)
 * when the two follow each other; when they don't (loudnorm falls back to a moving gain on a wide-range reading, as in
 * the night folder's 10 minute reading, where the files correlate at -0.2), the energy ratio: the level the whole file sits at.
 */
export function gainBetween(chained, loud) {
  const n = Math.min(chained.length, loud.length)
  let num = 0
  let den = 0
  let dl = 0
  for (let i = 0; i < n; i++) { num += chained[i] * loud[i]; den += chained[i] * chained[i]; dl += loud[i] * loud[i] }
  if (!(den > 0) || !(dl > 0)) return null
  if (num > 0 && num / Math.sqrt(den * dl) > 0.9) return 20 * Math.log10(num / den)
  return 10 * Math.log10(dl / den)
}

/** Why the short way can't be used, in one line, or null. */
export function whyFull({ full, before, settingsKey, files, deps, seconds }) {
  if (full) return '--full asked for it'
  if (!deps?.decode || !deps.writeWav || !deps.settingsKey) return 'this run has no incremental tools'
  if (!before) return 'no earlier apply is on record (no words and line notes)'
  if (!before.meta?.settingsKey) return 'the earlier apply left no notes for this'
  if (before.meta.settingsKey !== settingsKey) return 'the settings changed (voice, model, chain, delivery or loudness target)'
  if (!fs.existsSync(files.loud)) return 'there is no levelled file from before'
  if (!(before.sec > 0) || Math.abs(seconds(files.loud) - before.sec) > 0.05) return 'the levelled file is not the length the earlier apply noted'
  return null
}

/**
 * Splices the reading. now: the new sidecar's lines (with their takes), before: { lines, words, sec, meta }, chain: the
 * filter or null. Writes the new chained file (with a chain) and the levelled file, and the stretches that are heard again
 * as small wavs in stretchDir. Returns { changed, kept, gainDb, stretches: [{ i, file, from, a, b }] } (seconds, new timeline).
 */
export function splice({ files, now, before, chain, gainDb, deps, chainRun, stretchDir, sec }) {
  const { decode, writeWav } = deps
  const { kept, changed } = diffLines(before.lines, now)
  const n = Math.round(sec * RATE)
  const raw = decode(files.raw)
  const oldLoud = decode(files.loud)
  const oldChained = chain ? decode(files.chained) : null
  let gain = gainDb
  if (!Number.isFinite(gain) && oldChained) gain = gainBetween(oldChained, oldLoud)
  // no chain: the old raw reading is gone, but a kept line is the same take in the new raw as in the old levelled file
  if (!Number.isFinite(gain) && !chain && kept.length) {
    const pick = (read, spanOf) => { const out = []; for (const { i, j } of kept) out.push(...read.subarray(...spanOf({ i, j }))); return Float32Array.from(out) }
    gain = gainBetween(pick(raw, ({ i }) => span(now[i])), pick(oldLoud, ({ j }) => span(before.lines[j])))
  }
  if (!Number.isFinite(gain)) throw new Error('no gain on record for the levelled file')
  const lin = 10 ** (gain / 20)
  const loud = new Float32Array(n)
  const chained = chain ? new Float32Array(n) : null
  for (const { i, j } of kept) {
    const [a] = span(now[i])
    const [oa, ob] = span(before.lines[j])
    loud.set(oldLoud.subarray(oa, ob), a)
    chained?.set(oldChained.subarray(oa, ob), a)
  }
  fs.mkdirSync(stretchDir, { recursive: true })
  const pad = Math.round(PAD_SEC * RATE)
  const stretches = []
  for (const i of changed) {
    const [a, b] = span(now[i])
    const from = Math.max(0, a - pad)
    const to = Math.min(n, b + pad)
    let mid
    if (chain) {
      const src = path.join(stretchDir, `raw-${now[i].beat}.wav`)
      const out = path.join(stretchDir, `chained-${now[i].beat}.wav`)
      writeWav(src, raw.subarray(from, to))
      chainRun(src, out, chain)
      mid = decode(out)
      chained.set(mid.subarray(a - from, b - from), a)
    } else mid = raw.subarray(from, to)
    for (let k = a; k < b; k++) loud[k] = mid[k - from] * lin
    const file = path.join(stretchDir, `stretch-${now[i].beat}.wav`)
    writeWav(file, loud.subarray(from, to))
    stretches.push({ i, file, from: from / RATE, a: a / RATE, b: b / RATE })
  }
  if (chain) writeWav(files.chained, chained)
  writeWav(files.loud, loud)
  return { changed, kept: kept.length, gainDb: gain, stretches }
}

/** The words the new transcripts of the stretches have inside their own line, on the new reading's timeline. */
export function stretchWords(stretches, readWords) {
  return stretches.flatMap((s) => (readWords(s) ?? [])
    .map((w) => ({ ...w, start: +(w.start + s.from).toFixed(3), end: +(w.end + s.from).toFixed(3) }))
    .filter((w) => (w.start + w.end) / 2 >= s.a - 0.05 && (w.start + w.end) / 2 <= s.b + 0.05))
}
