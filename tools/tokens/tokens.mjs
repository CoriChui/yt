// yt tokens [--project <video folder>] [--since YYYY-MM-DD] [--top N] | yt tokens --all [--since YYYY-MM-DD] [--top N]
// Who used the tokens in this project's agent sessions, and why. It reads the session transcripts in the agent runtime's user folder,
// counts each assistant message once (streamed copies share a message id) and prints totals, a price-weighted split,
// main sessions against agents, and the top consumers with the context each one re-reads per message.
// A long session or agent with a big context per message is the one to hand over and restart.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { pathToFileURL } from 'node:url'

import { runtimeName } from '../core/lib/foundation.mjs'
import { localDate } from '../core/lib/local-date.mjs'

export const WEIGHTS = { input_tokens: 1, cache_creation_input_tokens: 1.25, cache_read_input_tokens: 0.1, output_tokens: 5 }
const KEYS = Object.keys(WEIGHTS)

export const cost = (t) => KEYS.reduce((s, k) => s + (t[k] ?? 0) * WEIGHTS[k], 0)

/** The runtime names a project's transcript folder after its absolute path, every character that is not a letter or digit turned into a dash. */
export const projectSlug = (abs) => abs.replace(/[^A-Za-z0-9]/g, '-')

export const userFolder = (home) => path.join(home, `.${runtimeName()}`)

// API prices in US dollars per million tokens: [input, 5 minute cache write, 1 hour cache write, cache read, output].
// Source: the vendor's official API pricing page, read 2026-11-23. Cache reads on Fable 5.1 and 5.2 are 0.025x input,
// on Opus 5.5 and Sonnet 5.5 0.05x, on the rest 0.1x. Haiku 5.5 has a second row for prompts over 100,000 tokens (input, cache reads and writes together).
// A model that is not listed here is counted as unpriced in the output, never guessed.
const PRICES = {
  'fable 5.2': [8, 10, 16, 0.2, 40],
  'fable 5.1': [10, 12.5, 20, 0.25, 50],
  'fable 5': [10, 12.5, 20, 1, 50],
  'opus 5.5': [4, 5, 8, 0.2, 20],
  'opus 5': [5, 6.25, 10, 0.5, 25],
  'opus 4.8': [5, 6.25, 10, 0.5, 25],
  'opus 4.7': [5, 6.25, 10, 0.5, 25],
  'opus 4.6': [5, 6.25, 10, 0.5, 25],
  'opus 4.5': [5, 6.25, 10, 0.5, 25],
  'sonnet 5.5': [2, 2.5, 4, 0.1, 10],
  'sonnet 5': [2, 2.5, 4, 0.2, 10],
  'sonnet 4.6': [3, 3.75, 6, 0.3, 15],
  'sonnet 4.5': [3, 3.75, 6, 0.3, 15],
  'haiku 5.5': [0.1, 0.125, 0.2, 0.01, 0.5],
  'haiku 4.5': [1, 1.25, 2, 0.1, 5],
}
const HAIKU_55_LONG = [0.5, 0.625, 1, 0.05, 2.5]
const LONG_PROMPT = 100000

/** "<vendor>-opus-5-5-20261001" -> "opus 5.5". Returns '' when the id is not a family and version. */
export function modelKey(id = '') {
  const m = /(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id)
  return m ? `${m[1]} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : ''
}

/** Dollars for one set of token counts on one model, or null when the model has no confirmed price. t.ephemeral_1h_input_tokens is the part of the cache writes that used the 1 hour cache. */
export function dollarsOf(model, t, { prompt = 0 } = {}) {
  const key = modelKey(model)
  let p = PRICES[key]
  if (!p) return null
  if (key === 'haiku 5.5' && prompt > LONG_PROMPT) p = HAIKU_55_LONG
  const w = t.cache_creation_input_tokens ?? 0
  const w1h = Math.min(t.ephemeral_1h_input_tokens ?? 0, w)
  return ((t.input_tokens ?? 0) * p[0] + (w - w1h) * p[1] + w1h * p[2] + (t.cache_read_input_tokens ?? 0) * p[3] + (t.output_tokens ?? 0) * p[4]) / 1e6
}

const IDLE_MS = 5 * 60e3
const CHUNK_BYTES = 64 << 20
const MAX_LINE_BYTES = 64 << 20
const HEAD_BYTES = 64 << 10

/** Lines of a file as strings, read in chunks. A line over maxLineBytes (a huge tool result) is cut to its first 64 KB: nothing we need is in it, and it cannot be decoded whole. */
export function* lines(file, chunkBytes = CHUNK_BYTES, maxLineBytes = MAX_LINE_BYTES) {
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(chunkBytes)
  let pending = []
  let pendingLen = 0
  let head = null
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null)
      if (!n) break
      let start = 0
      let i
      while ((i = buf.indexOf(10, start)) !== -1 && i < n) {
        const seg = buf.subarray(start, i)
        if (head) yield head.toString('utf8')
        else if (pendingLen + seg.length > maxLineBytes) yield Buffer.concat([...pending, seg]).subarray(0, HEAD_BYTES).toString('utf8')
        else yield (pending.length ? Buffer.concat([...pending, seg]) : seg).toString('utf8')
        pending = []
        pendingLen = 0
        head = null
        start = i + 1
      }
      if (start < n) {
        const seg = buf.subarray(start, n)
        if (head) continue
        if (pendingLen + seg.length > maxLineBytes) {
          head = Buffer.from(Buffer.concat([...pending, seg]).subarray(0, HEAD_BYTES))
          pending = []
          pendingLen = 0
        } else {
          pending.push(Buffer.from(seg))
          pendingLen += seg.length
        }
      }
    }
    if (head) yield head.toString('utf8')
    else if (pendingLen) yield Buffer.concat(pending).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

const TS = /"timestamp":"([^"]+)"/

/**
 * One transcript. Streams the file; JSON.parse runs only on lines that carry usage or a compaction mark.
 * Other user and assistant lines give only their time (for active hours), read with a regex.
 */
export function scanFile(file, since = '', { chunkBytes, maxLineBytes } = {}) {
  const seen = new Map()
  const stamps = []
  let compactions = 0
  let compactTokens = 0
  for (const raw of lines(file, chunkBytes, maxLineBytes)) {
    if (!raw) continue
    const usage = raw.includes('"usage"')
    const compact = raw.includes('"compact_boundary"')
    if (!usage && !compact) {
      if (raw.includes('"type":"user"') || raw.includes('"type":"assistant"')) {
        const t = TS.exec(raw)
        if (t && !(since && t[1].slice(0, 10) < since)) stamps.push(Date.parse(t[1]))
      }
      continue
    }
    let o
    try { o = JSON.parse(raw) } catch { const t = TS.exec(raw); if (t) stamps.push(Date.parse(t[1])); continue }
    const ts = o?.timestamp ?? ''
    if (since && ts && ts.slice(0, 10) < since) continue
    if (ts && (o.type === 'assistant' || o.type === 'user')) stamps.push(Date.parse(ts))
    if (o?.subtype === 'compact_boundary') {
      compactions++
      compactTokens += o.compactMetadata?.preTokens ?? 0
      continue
    }
    const u = o?.message?.usage
    if (o?.type !== 'assistant' || !u) continue
    seen.set(o.message.id ?? o.uuid, { u, ts, model: o.message.model ?? '' })
  }
  const tot = Object.fromEntries(KEYS.map((k) => [k, 0]))
  tot.ephemeral_1h_input_tokens = 0
  const models = {}
  const unpriced = {}
  let dollars = 0
  let first = ''
  let last = ''
  const times = []
  const rewrites = { n: 0, tokens: 0 }
  let prevMs = null
  const ordered = [...seen.values()].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
  for (const { u, ts, model } of ordered) {
    for (const k of KEYS) tot[k] += u[k] ?? 0
    const h1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
    tot.ephemeral_1h_input_tokens += h1
    const m = { ...u, ephemeral_1h_input_tokens: h1 }
    const d = dollarsOf(model, m, { prompt: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) })
    if (d === null) unpriced[model || '?'] = (unpriced[model || '?'] ?? 0) + 1
    else dollars += d
    const name = (model || '?').replace(/-\d{8}$/, '')
    models[name] = (models[name] ?? 0) + 1
    if (ts) {
      times.push(ts)
      if (!first || ts < first) first = ts
      if (!last || ts > last) last = ts
      const ms = Date.parse(ts)
      if (prevMs !== null && ms - prevMs > IDLE_MS && (u.cache_creation_input_tokens ?? 0) > 0) {
        rewrites.n++
        rewrites.tokens += u.cache_creation_input_tokens
      }
      prevMs = ms
    }
  }
  stamps.sort((a, b) => a - b)
  const spans = []
  for (const t of stamps) {
    const s = spans.at(-1)
    if (s && t - s[1] <= IDLE_MS) s[1] = t
    else spans.push([t, t])
  }
  const active = spans.reduce((a, [x, y]) => a + (y - x), 0)
  return { tot, n: seen.size, first, last, times, models, dollars, unpriced, compactions, compactTokens, rewrites, spans, active }
}

/** Wall clock milliseconds covered by the active spans of several transcripts, overlaps counted once. */
export function unionMs(spanLists) {
  const all = spanLists.flat().sort((a, b) => a[0] - b[0])
  let total = 0
  let cur = null
  for (const [a, b] of all) {
    if (cur && a <= cur[1]) cur[1] = Math.max(cur[1], b)
    else { if (cur) total += cur[1] - cur[0]; cur = [a, b] }
  }
  return cur ? total + cur[1] - cur[0] : 0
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

/** --all: every project's transcripts in the runtime's user folder, one line each, most expensive first. */
export function allProjects({ home = os.homedir(), since = '', top = 12, log = console.log } = {}) {
  const root = path.join(userFolder(home), 'projects')
  if (!fs.existsSync(root)) throw new Error(`no transcripts at ${root}`)
  const rows = []
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const p = { name: d.name, dollars: 0, weighted: 0, agents: 0, n: 0, big: 0 }
    for (const f of collectFiles(path.join(root, d.name))) {
      if (since && localDate(fs.statSync(f).mtime) < since) continue
      const r = scanFile(f, since)
      if (!r.n) continue
      const w = cost(r.tot)
      p.dollars += r.dollars
      p.weighted += w
      p.n += r.n
      if (!labelOf(f).startsWith('main')) p.agents += w
      if ((r.tot.cache_read_input_tokens + r.tot.cache_creation_input_tokens + r.tot.input_tokens) / r.n >= 150e3) p.big += w
    }
    if (p.n) rows.push(p)
  }
  const dollars = rows.reduce((s, r) => s + r.dollars, 0)
  const weighted = rows.reduce((s, r) => s + r.weighted, 0) || 1
  const pct = (x) => `${Math.round((100 * x) / weighted)}%`
  log(`${rows.length} projects${since ? ` since ${since}` : ''} . about $${dollars.toFixed(0)} at API prices . agents ${pct(rows.reduce((s, r) => s + r.agents, 0))} . transcripts at 150k+ context per message ${pct(rows.reduce((s, r) => s + r.big, 0))}`)
  for (const r of rows.sort((a, b) => b.weighted - a.weighted).slice(0, top)) {
    log(`  ${pct(r.weighted).padStart(4)}  $${r.dollars.toFixed(0).padStart(5)}  agents ${pct(r.agents).padStart(4)} of all . msgs ${String(r.n).padStart(6)}  ${r.name}`)
  }
  return true
}

export function main(args, { cwd = process.cwd(), home = os.homedir(), log = console.log } = {}) {
  const val = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null }
  if (args.includes('--all')) return allProjects({ home, since: val('--since') ?? '', top: Number(val('--top') ?? 12), log })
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
  const dollars = rows.reduce((s, r) => s + r.dollars, 0)
  const unpriced = {}
  const models = {}
  for (const r of rows) {
    for (const [m, n] of Object.entries(r.unpriced)) unpriced[m] = (unpriced[m] ?? 0) + n
    for (const [m, n] of Object.entries(r.models)) models[m] = (models[m] ?? 0) + n
  }
  log(`weighted ${Math.round(total).toLocaleString('en-US')} units . about $${dollars.toFixed(2)} at API prices${Object.keys(unpriced).length ? ` (no price for ${Object.entries(unpriced).map(([m, n]) => `${m}: ${n} msgs`).join(', ')}, left out)` : ''}`)
  log(`models ${Object.entries(models).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(' . ')}`)
  const rw = rows.reduce((s, r) => ({ n: s.n + r.rewrites.n, tokens: s.tokens + r.rewrites.tokens }), { n: 0, tokens: 0 })
  log(`compactions ${rows.reduce((s, r) => s + r.compactions, 0)} . cache re-writes after idle gaps over 5 min: ${rw.n} (${(rw.tokens / 1e6).toFixed(1)}M tokens written again)`)
  const hours = (ms) => (ms / 3600e3).toFixed(1)
  log(`active ${hours(unionMs(rows.map((r) => r.spans)))} h wall clock . ${hours(rows.reduce((s, r) => s + r.active, 0))} agent-hours (gaps over 5 min not counted)`)
  log('')
  log(`top ${top} by weighted cost:`)
  for (const r of [...rows].sort((a, b) => cost(b.tot) - cost(a.tot)).slice(0, top)) {
    const ctx = r.tot.cache_read_input_tokens / Math.max(r.n, 1) / 1e3
    log(`  ${((100 * cost(r.tot)) / total).toFixed(1).padStart(5)}%  ${r.name.slice(0, 52).padEnd(52)} ${r.first.slice(0, 10)}  msgs ${String(r.n).padStart(5)}  ~${ctx.toFixed(0).padStart(4)}k context/msg  out ${(r.tot.output_tokens / 1e6).toFixed(2)}M`)
  }
  log('')
  log('rule of thumb: a helper agent hands over at 150k context (the hook says when); never resume a large agent after more than 5 minutes idle.')
  log(`handoffs for this project: ${path.join(user, 'handoffs', path.basename(project))}`)
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(`yt tokens: ${e.message}`); process.exit(1) }
}
