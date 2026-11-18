// The bug queue: one JSON file per report, in a folder outside every git work tree.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const ID_RE = /^\d{8}-\d{6}-[0-9a-f]{4}$/

export function newId(now = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  const d = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}`
  const t = `${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`
  return `${d}-${t}-${randomBytes(2).toString('hex')}`
}

const insideGit = (dir) => {
  let d = path.resolve(dir)
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return true
    const up = path.dirname(d)
    if (up === d) return false
    d = up
  }
}

/** The queue folder: YT_BUG_QUEUE, else ~/.local/share/yt/bugs. Refused when it sits inside a git work tree. */
export function queueDir(env = process.env) {
  const dir = path.resolve(env.YT_BUG_QUEUE || path.join(os.homedir(), '.local', 'share', 'yt', 'bugs'))
  if (insideGit(dir)) throw new Error(`the bug queue ${dir} is inside a git work tree; keep it outside every repo`)
  return dir
}

const fileOf = (dir, id) => path.join(dir, `${id}.json`)

export function writeReport(dir, report) {
  if (!ID_RE.test(report.id)) throw new Error(`bad report id "${report.id}"`)
  fs.mkdirSync(dir, { recursive: true })
  const full = { status: 'open', history: [], ...report }
  fs.writeFileSync(fileOf(dir, full.id), `${JSON.stringify(full, null, 2)}\n`, { flag: 'wx' })
  return full
}

export function readReport(dir, id) {
  if (!ID_RE.test(id) || !fs.existsSync(fileOf(dir, id))) throw new Error(`no report "${id}"`)
  return JSON.parse(fs.readFileSync(fileOf(dir, id), 'utf8'))
}

const save = (dir, r) => { fs.writeFileSync(fileOf(dir, r.id), `${JSON.stringify(r, null, 2)}\n`); return r }

/** Every report, oldest first. A file that is not a report is skipped. */
export function listReports(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => ID_RE.test(f.replace(/\.json$/, '')) && f.endsWith('.json'))
    .sort()
    .flatMap(f => { try { return [JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))] } catch { return [] } })
}

/** The full sha of a commit in the foundation repo, or null. */
export function foundationCommit(sha, root = FOUNDATION_ROOT) {
  if (!/^[0-9a-f]{4,40}$/i.test(sha ?? '')) return null
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch { return null }
}

export function closeReport(dir, id, { commit, note, now = new Date(), root } = {}) {
  const r = readReport(dir, id)
  const full = foundationCommit(commit, root)
  if (!full) throw new Error(`${commit ?? '(none)'} is not a commit in the foundation repo`)
  return save(dir, { ...r, status: 'closed', fixedBy: full, ...(note ? { note } : {}), closedAt: now.toISOString() })
}

export function reopenReport(dir, id, { now = new Date() } = {}) {
  const r = readReport(dir, id)
  if (r.status === 'open') return r
  const { fixedBy, note, closedAt, ...rest } = r
  return save(dir, { ...rest, status: 'open', history: [...(r.history ?? []), { fixedBy, note, closedAt, reopenedAt: now.toISOString() }] })
}

/** { open, oldest } for the doctor line. */
export function openSummary(dir) {
  const open = listReports(dir).filter(r => r.status === 'open')
  return { open: open.length, oldest: open[0]?.id ?? null }
}
