// The eval history (<evalRoot>/history.jsonl, one JSON row per line) and the saved good run of a snapshot (baseline/result.json).
// The baseline changes only through acceptBaseline, which records why.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function appendHistory(file, row) {
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, `${JSON.stringify(row)}\n`)
}

/** Every row, oldest first. A blank or half-written line is skipped. */
export function readHistory(file) {
  if (!existsSync(file)) return []
  const rows = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try { rows.push(JSON.parse(line)) } catch { /* a half-written line */ }
  }
  return rows
}

export const baselineFile = (snapshotDir) => join(snapshotDir, 'baseline', 'result.json')

/** The saved good run of a snapshot, or null when there is none. */
export function readBaseline(snapshotDir) {
  const f = baselineFile(snapshotDir)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}

/** Makes this run's result.json the baseline and records why in the history. The why must say something. */
export function acceptBaseline({ snapshotDir, resultFile, why, historyFile, name, now = new Date() }) {
  if (typeof why !== 'string' || !why.trim()) throw new Error('--accept needs a reason in words: --accept "<why>"')
  mkdirSync(join(snapshotDir, 'baseline'), { recursive: true })
  copyFileSync(resultFile, baselineFile(snapshotDir))
  appendHistory(historyFile, { at: now.toISOString(), type: 'accept', name, why: why.trim() })
}
