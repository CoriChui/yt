// The glitch log: <video folder>/glitches.jsonl, one row per glitch the owner found in a cut.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

// m:ss.s or h:mm:ss.s, one decimal; seconds and minutes under 60 when an hour is given
const M_SS = /^\d+:[0-5]\d\.\d$/
const H_MM_SS = /^\d+:[0-5]\d:[0-5]\d\.\d$/

export const validTime = (t) => typeof t === 'string' && (M_SS.test(t) || H_MM_SS.test(t))

/** One row. The owner's words are kept byte for byte. `now` is the write date. */
export function glitchRow({ time, what, owner, rule, now = new Date() }) {
  if (!validTime(time)) throw new Error(`the time must be a timeline time like 1:02.5 (m:ss.s), got "${time}"`)
  if (typeof what !== 'string' || !what.trim()) throw new Error('say what the glitch was')
  const row = { at: now.toISOString(), time, what }
  if (owner !== undefined) row.owner = owner
  if (rule !== undefined) row.rule = rule
  return row
}

/** Every row, oldest first. A missing file is []. A bad line (not JSON, not an object, or without a text time and what) is skipped with a warning on stderr. */
export function readGlitches(file) {
  if (!existsSync(file)) return []
  const rows = []
  readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\n').forEach((line, i) => {
    if (!line.trim()) return
    try {
      const r = JSON.parse(line)
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('not an object')
      if (typeof r.time !== 'string' || typeof r.what !== 'string') throw new Error('no time or what')
      rows.push(r)
    } catch {
      console.error(`yt eval: skipped line ${i + 1} of ${file}: not a glitch row`)
    }
  })
  return rows
}

/** Appends one row as its own line, even when the last line of the file has no newline. */
export function appendGlitch(file, row) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${JSON.stringify(row)}\n`)
}
