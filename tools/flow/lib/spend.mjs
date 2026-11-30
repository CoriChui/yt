// What the flow's own steps cost, in the weighted units of yt tokens: the messages of the video's sessions (main and helpers)
// inside the runs' windows, each message once. A video's sessions are the ones started in its folder and the ones tied to it
// (hooks/lib/session-video.mjs), so work in a foundation worktree and in a parent folder counts.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { sessionsDir } from '../../../hooks/lib/session-video.mjs'
import { collectFiles, cost, lines, projectSlug, userFolder } from '../../tokens/tokens.mjs'

export const OPEN_MAX_MS = 12 * 3600e3 // a run open for longer was forgotten: nothing after this counts
const TS = /"timestamp":"([^"]+)"/

const list = (dir) => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** The transcripts of a video folder's sessions. */
export function transcriptsOf(root, { home = homedir(), env = process.env, session = null } = {}) {
  const projects = join(userFolder(home), 'projects')
  const own = join(projects, projectSlug(resolve(root)))
  const files = new Set(existsSync(own) ? collectFiles(own) : [])
  const ids = new Set(session ? [session] : [])
  const ties = sessionsDir(env)
  for (const n of list(ties)) {
    try {
      if (n.endsWith('.json') && JSON.parse(readFileSync(join(ties, n), 'utf8')).root === root) ids.add(n.slice(0, -5))
    } catch { /* a half-written tie */ }
  }
  for (const p of ids.size ? list(projects) : []) {
    const dir = join(projects, p)
    const here = [...ids].filter((id) => existsSync(join(dir, `${id}.jsonl`)) || existsSync(join(dir, id)))
    if (!here.length || dir === own) continue
    for (const f of collectFiles(dir)) if (here.some((id) => f === join(dir, `${id}.jsonl`) || f.startsWith(join(dir, id) + '/'))) files.add(f)
  }
  return [...files]
}

/** Weighted units of the messages inside the windows ([from, to] in ms), each message id once over all the files. */
export function windowUsage(files, windows) {
  const live = windows.filter(([a, b]) => b > a)
  if (!live.length) return 0
  const first = Math.min(...live.map(([a]) => a))
  const seen = new Map()
  for (const f of files) {
    if ((statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0) < first) continue
    for (const raw of lines(f)) {
      if (!raw.includes('"usage"')) continue
      const t = Date.parse(TS.exec(raw)?.[1] ?? '')
      if (!live.some(([a, b]) => t >= a && t < b)) continue
      let o
      try { o = JSON.parse(raw) } catch { continue }
      if (o?.type === 'assistant' && o.message?.usage) seen.set(o.message.id ?? o.uuid, o.message.usage)
    }
  }
  return Math.round([...seen.values()].reduce((s, u) => s + cost(u), 0))
}

const at = (iso) => Date.parse(iso ?? '')
const spanOf = (r, now) => [at(r.start), r.end ? at(r.end) : Math.min(now, at(r.start) + OPEN_MAX_MS)]

/** The parts of a window that no other window covers. */
export function minus([from, to], others) {
  let parts = [[from, to]]
  for (const [a, b] of others) parts = parts.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]].filter(([p, q]) => q > p)))
  return parts
}

/** What one run cost: its window without the windows of runs that ended before it, so parallel runs count once. */
export function runSpent({ run, state, files, now = Date.now() }) {
  const ended = state.runs.filter((r) => r !== run && r.end).map((r) => spanOf(r, now))
  return windowUsage(files, minus(spanOf(run, now), ended))
}

/** The flow's spend on this video since a time (0 for all of it): stored for ended runs, read live for open ones. */
export function spent({ root, state, since = 0, now = Date.now(), files = null }) {
  const runs = state.runs.filter((r) => Number.isFinite(at(r.start)))
  const ended = runs.filter((r) => r.end)
  const stored = ended.filter((r) => at(r.end) > since).reduce((s, r) => s + (r.spent ?? 0), 0)
  const open = runs.filter((r) => !r.end).map((r) => spanOf(r, now)).map(([a, b]) => [Math.max(a, since), b])
  if (!open.length) return stored
  const union = open.flatMap((w, i) => minus(w, [...ended.map((r) => spanOf(r, now)), ...open.slice(0, i)]))
  return stored + windowUsage(files ?? transcriptsOf(root), union)
}

const m = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : `${Math.round(n / 1e3) || n}${n >= 1e3 ? 'k' : ''}`)
export const units = m

/** The sentence when the flow is over a cap, or null. totals: { between, video }. */
export function overCap(flow, totals) {
  if (totals.video >= flow.cap.video) return `The flow has spent ${m(totals.video)} token units on this video, over its cap of ${m(flow.cap.video)}. It stops here and waits for the owner (flow.cap.video in video.json raises it).`
  if (totals.between >= flow.cap.between) return `The flow has spent ${m(totals.between)} token units since the owner's last message, over its cap of ${m(flow.cap.between)} (${m(totals.video)} of ${m(flow.cap.video)} on the whole video). It stops here and asks.`
  return null
}

/** Both totals of a folder. */
export function totalsOf({ root, state, now = Date.now(), files = null }) {
  const opts = { root, state, now, files }
  return { between: spent({ ...opts, since: state.ownerAt ?? 0 }), video: spent(opts) }
}
