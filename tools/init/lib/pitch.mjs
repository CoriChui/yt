// Reads one pitch from the scout database, without writing to it. A fixture file
// (an array of rows in the scout's column names) can stand in for the database.
// The database is in WAL mode, and its side files are gone after the scout closes
// cleanly; a -readonly open then fails, so it opens normally with query_only on.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const MIN_PREFIX = 6
const JSON_COLUMNS = ['axes', 'evidence', 'scores', 'packaging', 'promote']

function parseJson(v) {
  if (typeof v !== 'string') return v
  try { return JSON.parse(v) } catch { return v }
}

function toPitch(row) {
  const j = Object.fromEntries(JSON_COLUMNS.map(c => [c, parseJson(row[c])]))
  return {
    id: row.id,
    title: row.title,
    build: row.build,
    whyNow: row.why_now,
    axes: j.axes,
    evidence: j.evidence,
    packaging: j.packaging,
    promote: j.promote,
    short: row.short,
    risk: row.risk,
    effortDays: row.effort_days,
    scores: j.scores,
  }
}

function rowsFromDb(prefix, dbPath, exec, exists) {
  if (!exists(dbPath)) throw new Error(`no scout database at ${dbPath}. Run /yt:scout first to make pitches, or pass --fixture <file>.`)
  const quoted = `'${prefix.replaceAll("'", "''")}'`
  const sql = `select * from pitches where substr(id, 1, ${prefix.length}) = ${quoted}`
  const out = exec('sqlite3', ['-cmd', 'PRAGMA query_only=ON', '-json', dbPath, sql], { encoding: 'utf8' })
  return out.trim() ? JSON.parse(out) : []
}

export function findPitch(idOrPrefix, { dbPath, fixturePath = null, exec = execFileSync, exists = existsSync }) {
  const prefix = String(idOrPrefix).trim()
  if (prefix.length < MIN_PREFIX) throw new Error(`a pitch id or prefix needs at least ${MIN_PREFIX} characters, got "${prefix}": use more of the id`)
  const rows = fixturePath
    ? JSON.parse(readFileSync(fixturePath, 'utf8')).filter(r => r.id.startsWith(prefix))
    : rowsFromDb(prefix, dbPath, exec, exists)
  if (rows.length === 0) {
    throw new Error(fixturePath
      ? `no pitch with id ${prefix} in ${fixturePath} (a fixture file, not the scout database): check the id`
      : `no pitch with id ${prefix} in ${dbPath}: check the id against the scout's pitches (/yt:scout)`)
  }
  if (rows.length > 1) throw new Error(`prefix ${prefix} matches ${rows.length} pitches: ${rows.map(r => r.id).join(', ')}. Use more of the id.`)
  return toPitch(rows[0])
}
