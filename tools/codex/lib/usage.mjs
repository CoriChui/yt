// Weekly plan usage of the two backends, and the pick rule for `balance`.
// Each plan has its own weekly window. pace = used share / elapsed share of that window. 1.0 means on pace to end the
// week at 100%, 0.5 means half as fast. What a plan has left at its reset is lost, so `balance` sends a call to the plan
// with more headroom per hour: (100 - used%) / hours to its reset. Pace is still shown, but it does not pick.
//
// Sources, best first (the status output names the one used for each number):
//   codex   the newest rate_limits block in ~/.codex/sessions/**/rollout-*.jsonl (written by the Codex CLI itself).
//   default  1. a snapshot of the statusline input's rate_limits (seven_day), written by `yt models record-default`
//              (docs/how-to/balance-usage.md shows the one line that goes in the statusline script);
//           2. an estimate: tokens in this window from the local transcripts (the runtime's projects folder) over a budget the owner
//              sets with `yt models budget default <tokens> [--resets <time>]`.
// Nothing here reads a token or a login file, and nothing here calls a model.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { codexHome, newestLimits } from './rollouts.mjs'
import { readState, statePath, updateState } from './state.mjs'

export const WEEK_MS = 7 * 86_400_000
/** Two headroom values closer than this share of the larger one are a tie. */
export const TIE = 0.1
/** Hours to a reset are never taken below this, so a plan seconds from its reset does not give an infinite number. */
export const MIN_HOURS = 1
/** Elapsed share is never taken below this, so the first hours of a window do not give wild paces. */
export const MIN_ELAPSED = 0.02
/** A statusline snapshot older than this is replaced by the estimate when one exists. */
export const FRESH_MS = 6 * 3_600_000

const dirOf = (file = statePath()) => dirname(file)
const snapshotPath = (file) => join(dirOf(file), 'default-limits.json')
const cachePath = (file) => join(dirOf(file), 'default-tokens-cache.json')
export const runtimeHome = (env = process.env) => env.YT_RUNTIME_HOME || join(homedir(), `.${runtimeName()}`)

function writeJson(file, x) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(x)}\n`)
  renameSync(tmp, file)
}
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Rolls a reset time forward by whole windows when it has passed. Returns { resetsMs, rolled }. */
export function rollWindow(resetsMs, windowMs, nowMs) {
  if (resetsMs > nowMs) return { resetsMs, rolled: false }
  return { resetsMs: resetsMs + Math.ceil((nowMs - resetsMs) / windowMs) * windowMs, rolled: true }
}

/**
 * One plan's numbers: { used (0..100), resetsMs, windowMs, rolled, source, asOf }.
 * When the window has rolled since the reading, the new window starts at 0%.
 */
function finish({ used, resetsMs, windowMs = WEEK_MS, source, asOf = null, now }) {
  const nowMs = now.getTime()
  const w = rollWindow(resetsMs, windowMs, nowMs)
  const elapsed = Math.min(1, Math.max(0, (nowMs - (w.resetsMs - windowMs)) / windowMs))
  const usedPct = w.rolled ? 0 : used
  return { used: usedPct, usedRaw: used, resetsMs: w.resetsMs, windowMs, rolled: w.rolled, elapsed, pace: paceOf(usedPct, elapsed), hoursLeft: Math.max(0, (w.resetsMs - nowMs) / 3_600_000), headroom: headroomOf(usedPct, Math.max(0, (w.resetsMs - nowMs) / 3_600_000)), source, asOf }
}

/** used% over elapsed%, with elapsed floored. Null when either is not a number. */
export function paceOf(usedPct, elapsed) {
  if (!Number.isFinite(usedPct) || !Number.isFinite(elapsed)) return null
  return usedPct / 100 / Math.max(elapsed, MIN_ELAPSED)
}

/** Percent of the plan left per hour to its reset, hours floored at MIN_HOURS. Null when either is not a number. 0 at 100% used. */
export function headroomOf(usedPct, hoursLeft) {
  if (!Number.isFinite(usedPct) || !Number.isFinite(hoursLeft)) return null
  return Math.max(0, 100 - usedPct) / Math.max(hoursLeft, MIN_HOURS)
}

// ---- Codex ----

/** The weekly window of Codex from its newest session file, or { missing } with the reason. */
export function readCodexUsage({ now = new Date(), home = codexHome() } = {}) {
  const found = newestLimits(home)
  if (!found) return { missing: 'no Codex session on disk has rate limits (run yt codex status --refresh)' }
  const w = [found.rateLimits.primary, found.rateLimits.secondary].find((x) => x && x.window_minutes === 10080)
  if (!w || !w.resets_at) return { missing: 'the newest Codex session has no weekly window' }
  return finish({ used: Number(w.used_percent ?? 0), resetsMs: w.resets_at * 1000, source: 'codex session log', asOf: found.at, now })
}

// ---- The default plan ----

/** Saves the rate_limits of one statusline input (stdin JSON). Returns the snapshot, or null when it holds none. */
export function recordDefault(text, { now = new Date(), file = statePath() } = {}) {
  let d
  try {
    d = JSON.parse(text)
  } catch {
    return null
  }
  const rl = d?.rate_limits
  const wk = rl?.seven_day
  if (!wk || !Number.isFinite(Number(wk.used_percentage)) || !Number.isFinite(Number(wk.resets_at))) return null
  const snap = { at: now.toISOString(), seven_day: { used_percentage: Number(wk.used_percentage), resets_at: Number(wk.resets_at) } }
  const fh = rl.five_hour
  if (fh && Number.isFinite(Number(fh.used_percentage))) snap.five_hour = { used_percentage: Number(fh.used_percentage), resets_at: Number(fh.resets_at) }
  writeJson(snapshotPath(file), snap)
  return snap
}

/** The owner's calibration: { tokens, resetsAt } or null. */
export const budgetOf = (backend, file = statePath()) => readState(file).budget?.[backend] ?? null

export function setBudget(backend, { tokens, resetsAt = undefined }, file = statePath()) {
  updateState((s) => {
    s.budget = s.budget ?? {}
    const old = s.budget[backend] ?? {}
    s.budget[backend] = { tokens: tokens ?? old.tokens, resetsAt: resetsAt === undefined ? old.resetsAt ?? null : resetsAt }
  }, file)
}

/** Billable tokens of one assistant usage block: input, output and cache writes. Cache reads cost almost nothing against a plan. */
export const tokensOf = (u) => Number(u?.input_tokens ?? 0) + Number(u?.output_tokens ?? 0) + Number(u?.cache_creation_input_tokens ?? 0)

function* transcripts(dir, sinceMs) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* transcripts(p, sinceMs)
    else if (e.name.endsWith('.jsonl')) {
      try {
        if (statSync(p).mtimeMs >= sinceMs) yield p
      } catch {}
    }
  }
}

/**
 * Updates the token cache with what was appended to the transcripts since the last scan, and returns it.
 * The cache keeps, per file, the byte offset read and the tokens per message id with its hour (the last copy of a
 * message wins: a streamed message is written several times). The first scan reads every transcript of the last week and
 * can take a minute. Later scans read only what was added.
 */
export function scanDefaultTokens({ now = new Date(), home = runtimeHome(), file = statePath() } = {}) {
  const sinceMs = now.getTime() - WEEK_MS - 86_400_000
  const cache = readJson(cachePath(file)) ?? { files: {} }
  const files = {}
  for (const p of transcripts(join(home, 'projects'), sinceMs)) {
    const size = statSync(p).size
    const old = cache.files[p] ?? { offset: 0, msgs: {} }
    const cur = old.offset > size ? { offset: 0, msgs: {} } : old
    if (cur.offset < size) {
      const buf = readFileSync(p)
      const text = buf.subarray(cur.offset).toString('utf8')
      const lastNl = text.lastIndexOf('\n')
      const body = lastNl < 0 ? '' : text.slice(0, lastNl + 1)
      for (const l of body.split('\n')) {
        if (!l.includes('"usage"') || !l.includes('"assistant"')) continue
        let d
        try {
          d = JSON.parse(l)
        } catch {
          continue
        }
        const u = d?.message?.usage
        if (d.type !== 'assistant' || !u || !d.timestamp) continue
        const key = d.message.id ?? d.uuid
        cur.msgs[key] = [Math.floor(Date.parse(d.timestamp) / 3_600_000), tokensOf(u)]
      }
      cur.offset += Buffer.byteLength(body)
    }
    files[p] = cur
  }
  const out = { scannedAt: now.toISOString(), files }
  writeJson(cachePath(file), out)
  return out
}

/** Tokens in [fromMs, toMs) from a token cache. Hour granularity. */
export function tokensBetween(cache, fromMs, toMs) {
  const a = Math.floor(fromMs / 3_600_000)
  const b = Math.ceil(toMs / 3_600_000)
  let sum = 0
  const seen = new Set()
  for (const f of Object.values(cache?.files ?? {})) {
    for (const [id, [h, t]] of Object.entries(f.msgs)) {
      if (h < a || h >= b || seen.has(id)) continue
      seen.add(id)
      sum += t
    }
  }
  return sum
}

/**
 * The weekly window of the default (The default plan) plan, or { missing } with the reason.
 * `scan` true lets it read the transcripts (slow the first time); false uses the cache as it is.
 */
export function readDefaultUsage({ now = new Date(), file = statePath(), home = runtimeHome(), scan = false } = {}) {
  const snap = readJson(snapshotPath(file))
  const nowMs = now.getTime()
  const snapOk = snap?.seven_day && nowMs - Date.parse(snap.at) <= FRESH_MS
  if (snapOk) return finish({ used: snap.seven_day.used_percentage, resetsMs: snap.seven_day.resets_at * 1000, source: 'statusline snapshot (rate_limits.seven_day)', asOf: snap.at, now })
  const budget = budgetOf('default', file)
  const anchor = budget?.resetsAt ? Date.parse(budget.resetsAt) : snap?.seven_day ? snap.seven_day.resets_at * 1000 : null
  if (budget?.tokens && anchor) {
    const w = rollWindow(anchor, WEEK_MS, nowMs)
    const cache = scan ? scanDefaultTokens({ now, home, file }) : readJson(cachePath(file))
    if (cache) {
      const tokens = tokensBetween(cache, w.resetsMs - WEEK_MS, nowMs + 3_600_000)
      return { ...finish({ used: Math.min(999, (tokens / budget.tokens) * 100), resetsMs: w.resetsMs, source: `estimate from transcripts: ${tokens} tokens of a ${budget.tokens} budget`, asOf: cache.scannedAt, now }), tokens }
    }
  }
  if (snap?.seven_day) return finish({ used: snap.seven_day.used_percentage, resetsMs: snap.seven_day.resets_at * 1000, source: 'statusline snapshot, old', asOf: snap.at, now })
  if (budget?.tokens && !anchor) return { missing: 'the budget has no reset time: yt models budget default <tokens> --resets "<time>"' }
  if (budget?.tokens) return { missing: 'no token cache yet: run yt models status --scan' }
  return { missing: 'no statusline snapshot and no budget: see docs/how-to/balance-usage.md' }
}

/** Both plans. codex and default are each a reading or { missing }. */
export function readUsage(opts = {}) {
  return { codex: readCodexUsage(opts), default: readDefaultUsage(opts) }
}

// ---- the pick ----

/**
 * The order `balance` gives. usage: { codex, default }, each with used and hoursLeft or missing. tie: the order to keep when it
 * cannot tell ['codex', 'default']. out: backends that are out now; they go last (a call skips them anyway).
 * The plan with more headroom per hour to its reset goes first. A plan at 100% goes behind the other one.
 * Returns { order, why, paces, headroom }.
 */
export function pickBalance({ usage, tie = ['codex', 'default'], out = [] }) {
  const hr = (b) => headroomOf(usage?.[b]?.used, usage?.[b]?.hoursLeft)
  const hc = hr('codex')
  const hd = hr('default')
  const paces = { codex: usage?.codex?.pace ?? null, default: usage?.default?.pace ?? null }
  const full = (b) => Number(usage?.[b]?.used) >= 100
  let order = [...tie]
  let why
  if (full('codex') !== full('default')) {
    const f = full('codex') ? 'codex' : 'default'
    order = [...tie.filter((b) => b !== f), f]
    why = `${f} is at 100%`
  } else if (hc == null || hd == null) why = `no ${hc == null ? 'codex' : 'default'} reading, keeping the fallback order`
  else if (Math.abs(hc - hd) <= TIE * Math.max(hc, hd)) why = `headroom per hour is within ${TIE * 100}%, keeping the fallback order`
  else {
    order = hc > hd ? ['codex', 'default'] : ['default', 'codex']
    const [top, low] = order[0] === 'codex' ? [hc, hd] : [hd, hc]
    why = `${order[0]} has more to lose (headroom ${top.toFixed(2)}%/h against ${low.toFixed(2)}%/h)`
  }
  const live = order.filter((b) => !out.includes(b))
  const dead = order.filter((b) => out.includes(b))
  if (dead.length) why += `; ${dead.join(', ')} is out`
  return { order: [...live, ...dead], why, paces, headroom: { codex: hc, default: hd } }
}

let memo = null
/** Usage for a call: reads the files at most once a minute per process, never scans the transcripts. */
export function usageNow({ now = new Date(), file = statePath() } = {}) {
  if (memo && memo.file === file && now.getTime() - memo.at < 60_000 && now.getTime() >= memo.at) return memo.usage
  const usage = readUsage({ now, file })
  memo = { at: now.getTime(), file, usage }
  return usage
}
export const forgetUsage = () => {
  memo = null
}
