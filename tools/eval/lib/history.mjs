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

/** The last scored agents run before `at` (or the last one when `at` is not given), or null. */
export function lastAgentsRun(rows, before = null) {
  const list = rows.filter((r) => r?.type === 'agents' && Array.isArray(r.cases) && (before === null || r.at < before))
  return list.length ? list[list.length - 1] : null
}

/** Compare two agents rows by case id: cases that went pass to fail first, then fail to pass, then new cases. No previous run: []. */
export function compareAgentRuns(prev, cur) {
  if (!prev) return []
  const was = new Map(prev.cases.map((c) => [c.id, c.pass]))
  const rank = { 'pass to fail': 0, 'fail to pass': 1, new: 2 }
  const changes = []
  for (const c of cur.cases) {
    if (!was.has(c.id)) changes.push({ id: c.id, how: 'new' })
    else if (was.get(c.id) !== c.pass) changes.push({ id: c.id, how: c.pass ? 'fail to pass' : 'pass to fail' })
  }
  changes.sort((a, b) => rank[a.how] - rank[b.how] || a.id.localeCompare(b.id))
  return changes.map((c) => `${c.id}: ${c.how}`)
}
