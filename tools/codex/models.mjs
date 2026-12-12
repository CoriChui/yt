#!/usr/bin/env node
// yt models
//   Each model step's order of backends (config models.<step>), the backend it used last in this video, and any backend
//   that is out of its usage limit until its reset time.
// yt models use codex|default|auto
//   Writes the order for every step into this video's video.json. codex: Codex first, default second. default: the other
//   way. auto: Codex first for the judge-type steps (judge, spokenJudge, critic, beatChecker, agePanel), default first for the rest.
// yt models out <codex|default> [--until <time>]
//   Marks a backend out by hand (say, the lead session hit its limit), until that time or for 30 minutes.
// yt models back <codex|default>
//   Clears an out mark, so the next call tries that backend again.
// yt models use balance
//   Every step is "balance": each call goes to the backend whose weekly plan is furthest behind (see yt models status).
// yt models status [--scan]
//   Per plan: used%, elapsed%, pace, headroom per hour, where each number came from, and the backend balance would pick now. --scan reads the
//   default-runtime transcripts (slow the first time) to refresh the estimate.
// yt models budget default <tokens> [--resets <time>]
//   The weekly token budget the estimate counts against, and when the weekly window resets (HH:MM or a date and time).
// yt models record-default
//   Reads one statusline input on stdin and saves its rate_limits. A statusline script runs it each refresh.
// See docs/how-to/use-codex.md and docs/how-to/balance-usage.md.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { STEPS, balancePick, clearOut, clock, lastUsed, markOut, orderForMode, outNow, routeOf, usesBalance } from './lib/route.mjs'
import { readStdinSync } from './lib/stdin.mjs'
import { WEEK_MS, forgetUsage, readUsage, recordDefault, scanDefaultTokens, setBudget, tokensBetween } from './lib/usage.mjs'

const USAGE = 'usage: yt models\n       yt models use codex|default|auto|balance\n       yt models status [--scan]\n       yt models budget default <tokens> [--resets <time>]\n       yt models record-default   (statusline JSON on stdin)\n       yt models out <codex|default> [--until <time>]\n       yt models back <codex|default>'
const BACKENDS = ['codex', 'default']

class Usage extends Error {}

function project(cwd = process.cwd()) {
  const root = resolveProjectRoot({ cwd, env: process.env })
  try {
    return { root, config: loadConfig(root ?? null, { lenient: true }).config }
  } catch {
    return { root, config: loadConfig(null).config }
  }
}

const name = (s) => (s.backend === 'codex' && s.model ? `codex (${s.model})` : s.backend)

/** The lines yt models prints. */
export function show({ root, config, out = console.log }) {
  const steps = [...Object.keys(STEPS), ...Object.keys(config.models ?? {}).filter((s) => !STEPS[s])]
  for (const s of steps) {
    const order = routeOf(config, s)
    const last = lastUsed(root, s)
    const lastText = last ? `, last ${last.backend}${last.model ? ` (${last.model})` : ''} at ${clock(last.at)}` : ''
    out(`${s}: ${order.map((x) => `${name(x)}${x.out ? ' [out]' : ''}`).join(' > ')}${lastText}`)
  }
  if (steps.some((s) => usesBalance(config, s))) {
    const pick = balancePick(config, steps.find((s) => usesBalance(config, s)))
    out(`balance: ${pick.order.map((b) => (b === 'codex' ? 'codex' : 'default')).join(' > ')} (${pick.why}). yt models status has the numbers.`)
  }
  for (const b of BACKENDS) {
    const o = outNow(b)
    if (o) out(`${b} is out of its limit until ${clock(o.until)}${o.known ? '' : ' (no reset time given, a guess)'}`)
  }
}

const pct = (x) => `${x.toFixed(1)}%`
const NAME = { codex: 'codex', default: 'default' }

/** The lines yt models status prints. */
export function status({ config = {}, out = console.log, scan = false, now = new Date(), usage = null } = {}) {
  if (scan) {
    const cache = scanDefaultTokens({ now })
    out(`default transcripts: ${tokensBetween(cache, now.getTime() - WEEK_MS, now.getTime() + 3_600_000)} tokens in the last 7 days (input, output and cache writes), the number to calibrate a budget against`)
  }
  const u = usage ?? readUsage({ now })
  for (const k of ['default', 'codex']) {
    const r = u[k]
    if (r.missing) {
      out(`${NAME[k]}: no reading. ${r.missing}`)
      continue
    }
    out(`${NAME[k]}: ${pct(r.used)} used, ${pct(r.elapsed * 100)} of the week gone, pace ${r.pace.toFixed(2)}, headroom ${r.headroom.toFixed(2)}%/h, resets ${clock(new Date(r.resetsMs).toISOString())}${r.rolled ? ' (the window rolled since the reading, counted as 0%)' : ''}`)
    out(`  source: ${r.source}${r.asOf ? `, as of ${clock(r.asOf)}` : ''}`)
  }
  for (const step of ['judge', 'factcheck']) {
    const p = balancePick(config, step, { now, usage: u })
    out(`balance would pick for ${step}: ${p.order.map((b) => (b === 'codex' ? 'codex' : 'default')).join(' > ')} (${p.why})`)
  }
}

/** Writes the models block for a mode into video.json. Returns the new block. */
export function use(root, mode) {
  if (!root) throw new Usage('yt models use runs in a video folder (no video.json here or above)')
  const file = join(root, 'video.json')
  const local = JSON.parse(readFileSync(file, 'utf8'))
  let models
  try {
    models = { ...(local.models ?? {}), ...orderForMode(mode) }
  } catch (e) {
    throw new Usage(e.message)
  }
  const next = { ...local, models }
  const bad = validate('video', next)
  if (bad.length) throw new Error(bad.join('\n'))
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
  return models
}

function untilOf(text) {
  if (!text) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (m) {
    const now = new Date()
    const d = new Date(now)
    d.setHours(Number(m[1]), Number(m[2]), 0, 0)
    if (d <= now) d.setDate(d.getDate() + 1)
    return d.toISOString()
  }
  const d = new Date(text)
  if (Number.isNaN(d.getTime())) throw new Usage(`--until ${text}: give HH:MM or a date and time`)
  return d.toISOString()
}

export function main(argv, { cwd = process.cwd(), out = console.log } = {}) {
  const [sub, ...rest] = argv
  const { root, config } = project(cwd)
  if (!sub) return show({ root, config, out })
  if (sub === 'use') {
    if (rest.length !== 1) throw new Usage(USAGE)
    use(root, rest[0])
    out(`wrote models for every step in video.json (${rest[0]})`)
    return show({ root, config: project(cwd).config, out })
  }
  if (sub === 'status') return status({ config, out, scan: rest.includes('--scan') })
  if (sub === 'record-default') {
    const snap = recordDefault(readStdinSync())
    forgetUsage()
    return
  }
  if (sub === 'budget') {
    if (rest[0] !== 'default') throw new Usage(USAGE)
    const tokens = rest[1] && !rest[1].startsWith('--') ? Number(rest[1]) : undefined
    if (tokens !== undefined && !(tokens > 0)) throw new Usage('give the weekly token budget as a number')
    const i = rest.indexOf('--resets')
    const resetsAt = i > 0 ? untilOf(rest[i + 1]) : undefined
    if (tokens === undefined && resetsAt === undefined) throw new Usage(USAGE)
    setBudget('default', { tokens, resetsAt })
    return out(`default budget saved${tokens ? `: ${tokens} tokens a week` : ''}${resetsAt ? `, weekly reset ${clock(resetsAt)}` : ''}`)
  }
  if (sub === 'out' || sub === 'back') {
    const b = rest[0]
    if (!BACKENDS.includes(b)) throw new Usage(USAGE)
    if (sub === 'back') {
      clearOut(b)
      return out(`${b} is back: the next call tries it`)
    }
    const i = rest.indexOf('--until')
    const until = markOut(b, { resetAt: i > 0 ? untilOf(rest[i + 1]) : null, message: 'marked out by hand' })
    return out(`${b} is out until ${clock(until)}`)
  }
  throw new Usage(USAGE)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(e instanceof Usage ? (e.message === USAGE ? USAGE : `yt models: ${e.message}\n${USAGE}`) : `yt models: ${e.message}`)
    process.exit(e instanceof Usage ? 2 : 1)
  }
}
