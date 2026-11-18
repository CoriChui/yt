// yt tokens [--project <video folder>] [--since YYYY-MM-DD] [--top N]
// Who used the tokens in this project's agent sessions, and why. It reads the session transcripts in the agent runtime's user folder,
// counts each assistant message once (streamed copies share a message id) and prints totals, a price-weighted split,
// main sessions against agents, and the top consumers with the context each one re-reads per message.
// A long session or agent with a big context per message is the one to hand over and restart.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { pathToFileURL } from 'node:url'

import { runtimeName } from '../core/lib/foundation.mjs'

export const WEIGHTS = { input_tokens: 1, cache_creation_input_tokens: 1.25, cache_read_input_tokens: 0.1, output_tokens: 5 }
const KEYS = Object.keys(WEIGHTS)

export const cost = (t) => KEYS.reduce((s, k) => s + (t[k] ?? 0) * WEIGHTS[k], 0)

/** The runtime names a project's transcript folder after its absolute path, every character that is not a letter or digit turned into a dash. */
export const projectSlug = (abs) => abs.replace(/[^A-Za-z0-9]/g, '-')

const userFolder = (home) => path.join(home, `.${runtimeName()}`)

export function scanFile(file, since = '') {
  const seen = new Map()
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!raw) continue
    let o
    try { o = JSON.parse(raw) } catch { continue }
    const u = o?.message?.usage
    if (o?.type !== 'assistant' || !u) continue
    const ts = o.timestamp ?? ''
    if (since && ts && ts.slice(0, 10) < since) continue
    seen.set(o.message.id ?? o.uuid, { u, ts })
  }
  const tot = Object.fromEntries(KEYS.map((k) => [k, 0]))
  let first = ''
  let last = ''
  const times = []
  for (const { u, ts } of seen.values()) {
    for (const k of KEYS) tot[k] += u[k] ?? 0
    if (ts) { times.push(ts); if (!first || ts < first) first = ts; if (!last || ts > last) last = ts }
  }
  return { tot, n: seen.size, first, last, times }
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith('.jsonl')) out.push(p)
  }
  return out
}

// Main transcripts, and every agent transcript in a session's subagents and workflows folders.
export function collectFiles(root) {
  const files = []
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, e.name)
    if (e.isFile() && e.name.endsWith('.jsonl')) files.push(p)
    else if (e.isDirectory()) for (const sub of ['subagents', 'workflows']) walk(path.join(p, sub), files)
  }
  return files
}

export function labelOf(file) {
  if (!/[\\/](subagents|workflows)[\\/]/.test(file)) return `main session ${path.basename(file).slice(0, 8)}`
  try {
    const j = JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'))
    return `agent: ${j.description || j.agentType || path.basename(file)}`
  } catch {
    return `agent: ${path.basename(file).replace(/^agent-/, '').replace(/\.jsonl$/, '')}`
  }
}

/** One project's totals for a reader that is not the printer (yt eval card): weighted cost, message count and every message time. null when the project has no transcripts. */
export function usageOf(project, { home = os.homedir(), since = '' } = {}) {
  const root = path.join(userFolder(home), 'projects', projectSlug(path.resolve(project)))
  if (!fs.existsSync(root)) return null
  let weighted = 0
  let messages = 0
  const times = []
  for (const f of collectFiles(root)) {
    const r = scanFile(f, since)
    weighted += cost(r.tot)
    messages += r.n
    times.push(...r.times)
  }
  return messages ? { weighted: Math.round(weighted), messages, times } : null
}

export function main(args, { cwd = process.cwd(), home = os.homedir(), log = console.log } = {}) {
  const val = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null }
  const project = path.resolve(cwd, val('--project') ?? '.')
  const since = val('--since') ?? ''
  const top = Number(val('--top') ?? 12)
  const user = userFolder(home)
  const root = path.join(user, 'projects', projectSlug(project))
  if (!fs.existsSync(root)) throw new Error(`no transcripts at ${root}`)

  const rows = []
  for (const f of collectFiles(root)) {
    const r = scanFile(f, since)
    if (r.n) rows.push({ name: labelOf(f), ...r })
  }
  const tot = Object.fromEntries(KEYS.map((k) => [k, rows.reduce((s, r) => s + r.tot[k], 0)]))
  const total = cost(tot) || 1
  const msgs = rows.reduce((s, r) => s + r.n, 0)
  const short = (k) => k.replace('_input_tokens', '').replace('_tokens', '').replace(/_/g, ' ')
  log(root)
  log(`${rows.length} transcripts, ${msgs} messages${since ? ` since ${since}` : ''}`)
  log(`cache read ${(tot.cache_read_input_tokens / 1e6).toFixed(0)}M . cache write ${(tot.cache_creation_input_tokens / 1e6).toFixed(1)}M . input ${(tot.input_tokens / 1e6).toFixed(2)}M . output ${(tot.output_tokens / 1e6).toFixed(2)}M`)
  log(`price-weighted: ${KEYS.map((k) => `${short(k)} ${Math.round((100 * tot[k] * WEIGHTS[k]) / total)}%`).join(' . ')}`)
  const mainShare = rows.filter((r) => r.name.startsWith('main')).reduce((s, r) => s + cost(r.tot), 0) / total
  log(`main sessions ${Math.round(100 * mainShare)}% . agents ${Math.round(100 * (1 - mainShare))}%`)
  log('')
  log(`top ${top} by weighted cost:`)
  for (const r of [...rows].sort((a, b) => cost(b.tot) - cost(a.tot)).slice(0, top)) {
    const ctx = r.tot.cache_read_input_tokens / Math.max(r.n, 1) / 1e3
    log(`  ${((100 * cost(r.tot)) / total).toFixed(1).padStart(5)}%  ${r.name.slice(0, 52).padEnd(52)} ${r.first.slice(0, 10)}  msgs ${String(r.n).padStart(5)}  ~${ctx.toFixed(0).padStart(4)}k context/msg  out ${(r.tot.output_tokens / 1e6).toFixed(2)}M`)
  }
  log('')
  log('rule of thumb: above about 150k to 200k context per message, with a few hundred messages, hand over to a fresh agent.')
  log(`handoffs for this project: ${path.join(user, 'handoffs', path.basename(project))}`)
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(`yt tokens: ${e.message}`); process.exit(1) }
}
