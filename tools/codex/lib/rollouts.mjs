// Reads Codex's own session files (CODEX_HOME/sessions/**/rollout-*.jsonl). A leaf module: it imports nothing from yt,
// so route.mjs, usage.mjs and codex.mjs can all use it.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const codexHome = (env = process.env) => env.CODEX_HOME || join(homedir(), '.codex')

/** Every rollout file under CODEX_HOME/sessions, newest first (by the date folders, then the name). */
export function rollouts(home = codexHome()) {
  const root = join(home, 'sessions')
  const out = []
  const walk = (d, depth) => {
    let names
    try {
      names = readdirSync(d).sort().reverse()
    } catch {
      return
    }
    for (const n of names) {
      const f = join(d, n)
      if (depth < 3) walk(f, depth + 1)
      else if (n.startsWith('rollout-') && n.endsWith('.jsonl')) out.push(f)
    }
  }
  walk(root, 0)
  return out
}

/** The model and the last rate limits in one rollout file. */
export function readRollout(file) {
  let model = null
  let rateLimits = null
  let at = null
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l.trim()) continue
    let d
    try {
      d = JSON.parse(l)
    } catch {
      continue
    }
    if (d.type === 'turn_context' && d.payload?.model) model = d.payload.model
    const rl = d.payload?.rate_limits
    if (rl && (rl.primary || rl.secondary)) {
      rateLimits = rl
      at = d.timestamp ?? null
    }
  }
  return { model, rateLimits, at }
}

/** The newest rate limits on disk: { rateLimits, at, file } or null. Looks at the 50 newest sessions at most. */
export function newestLimits(home = codexHome()) {
  for (const f of rollouts(home).slice(0, 50)) {
    const r = readRollout(f)
    if (r.rateLimits) return { rateLimits: r.rateLimits, at: r.at ?? new Date(statSync(f).mtimeMs).toISOString(), file: f }
  }
  return null
}

