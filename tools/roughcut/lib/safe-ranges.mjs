// Guard 8: which stretches of each recording are safe to cut from. `yt cut verify --sweep` reads
// a whole recording (OCR every few seconds, ffmpeg's freeze detector) and writes, per media key,
// the unsafe spans (a leak word on screen, a frozen picture) and the safe ones in between. Lint
// then names every beat that crosses an unsafe span. Each entry keeps the file's size and
// modification time, so a replaced recording is never judged by an old sweep.
import fs from 'node:fs'
import { beatWhere, fmtSource, timelineStarts } from './timeline.mjs'

const latin = w => /^[\p{Script=Latin}\p{N}\s'_-]+$/u.test(w)
const escape = w => w.replace(/[.*+?^${}()|[\]\\]/g, c => `\\${c}`)

/** Leak words seen in a frame's lines. Latin words match whole words, any case; other scripts match anywhere. */
export function leakHits(lines, words) {
  const text = lines.join(' ')
  return words.filter(w => w && (latin(w) ? new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, 'iu').test(text) : text.includes(w)))
}

/** The words of a leak-word file: one per line, # comments and blank lines skipped. */
export const parseLeakWords = text => String(text).split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean)

function merge(spans) {
  const out = []
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1)
    if (last && last.why === s.why && s.from <= last.to + 1e-9) last.to = Math.max(last.to, s.to)
    else out.push({ ...s })
  }
  return out
}

/** { safe: [[from, to]], unsafe: [{ from, to, why }] } for one recording, in source seconds. */
export function safeRanges({ duration, step, samples = [], leakWords = [], frozen = [], choppy = [] }) {
  const clip = (a, b) => [Math.max(0, a), Math.min(duration, b)]
  const leaks = samples.flatMap(s => leakHits(s.lines ?? [], leakWords).map(w => {
    const [from, to] = clip(s.t - step / 2, s.t + step / 2)
    return { from, to, why: `leak word "${w}"` }
  }))
  const unsafe = [...merge(leaks), ...merge(frozen.map(f => ({ ...f, why: 'frozen' }))), ...merge(choppy.map(c => ({ ...c, why: 'choppy' })))]
    .sort((a, b) => a.from - b.from || a.to - b.to)
  const safe = []
  let at = 0
  for (const u of [...unsafe].sort((a, b) => a.from - b.from)) {
    if (u.from > at + 1e-9) safe.push([at, u.from])
    at = Math.max(at, u.to)
  }
  if (at < duration - 1e-9) safe.push([at, duration])
  return { safe, unsafe }
}

/** Messages for beats whose source span crosses an unsafe span. ranges: { key: { file, size, mtimeMs, unsafe } }. */
export function unsafeOverlaps(cut, ranges, stat = f => fs.statSync(f)) {
  const starts = timelineStarts(cut)
  const out = []
  const stale = new Set()
  cut.beats.forEach((b, i) => {
    const r = ranges?.[b.src]
    if (b.kind !== 'clip' || !r) return
    let s
    try { s = stat(cut.media[b.src]) } catch { s = null }
    if (!s || r.file !== cut.media[b.src] || s.size !== r.size || Math.round(s.mtimeMs) !== Math.round(r.mtimeMs)) {
      if (!stale.has(b.src)) out.push(`safe ranges for ${b.src} are out of date (the file changed); run yt cut verify --sweep`)
      stale.add(b.src)
      return
    }
    const end = b.inSec + b.durSec
    for (const u of r.unsafe) {
      if (u.from < end && u.to > b.inSec) out.push(`${beatWhere(cut, i, starts)}: crosses ${fmtSource(u.from)} to ${fmtSource(u.to)} of ${b.src} (${u.why})`)
    }
  })
  return out
}
