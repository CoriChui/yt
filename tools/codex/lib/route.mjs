// The order of backends per model step, and the switch between them when one runs out.
// config models.<step> is a string ("default", "codex", "codex:<model id>") or a list of them in the order to try.
// A step with no entry runs codex first and the default backend second (the built-in order, DEFAULT_ORDER).
// A call tries the first backend that is not out. On a usage limit it marks that backend out until its reset time
// (a small state file), prints one line and goes on with the next. Other errors don't fall back. When every backend
// is out it throws AllOutError (exit 3) with the reset time when known.
// The state file is ~/.local/share/yt/models-state.json, or YT_MODELS_STATE. It also keeps which backend each step used last.
import { readState, statePath, updateState } from './state.mjs'
import { recordFallback } from './provenance.mjs'
import { pickBalance, usageNow } from './usage.mjs'

/** The exit code for a usage limit, for yt codex and every step that falls back. */
export const LIMIT_EXIT = 3

/** A plan usage limit, in either backend's words. */
export const LIMIT_RE = /usage limit|limit reached|hit your limit|rate.limit|too many requests/i

/** How long a backend counts as out when its refusal gives no reset time. */
export const UNKNOWN_OUT_MS = 30 * 60_000

/** The steps that may go to Codex, with what each is. Any other name is allowed too and reads the same way. */
export const STEPS = {
  judge: 'the option judge (agents/judge.md)',
  spokenJudge: 'the blind spoken judge (agents/spoken-judge.md)',
  critic: 'the cold-viewer critic (agents/critic.md)',
  beatChecker: 'the beat checker (agents/beat-checker.md)',
  agePanel: 'the age panel (agents/age-panel.md)',
  factcheck: 'yt voice factcheck',
  scriptWriter: 'the script writer (agents/script-writer.md, yt voice live)',
  pictureFacts: 'yt voice facts picture',
  wordFrames: 'yt cut wordframes',
}

/** The order of a step that has no models entry: Codex first, the default backend as the fallback. */
export const DEFAULT_ORDER = ['codex', 'default']

/** A step name as the config key: script-writer and scriptWriter are the same step. */
export const stepKey = (step) => String(step).replace(/-([a-z])/g, (_, c) => c.toUpperCase())

/** The judge-type steps: auto sends them to Codex first. */
export const JUDGE_STEPS = ['judge', 'spokenJudge', 'critic', 'beatChecker', 'agePanel', 'pictureFacts', 'wordFrames']

/** A usage limit from one backend. resetAt: an ISO time, or null when the refusal gave none. */
export class LimitError extends Error {
  constructor(backend, message, resetAt = null) {
    super(message)
    this.name = 'LimitError'
    this.backend = backend
    this.resetAt = resetAt
  }
}

/** Every backend of a step is out. */
export class AllOutError extends LimitError {
  constructor(step, outs) {
    const soonest = outs.map((o) => o.until).filter(Boolean).sort()[0] ?? null
    const list = outs.map((o) => `${o.backend}${o.until ? ` until ${clock(o.until)}` : ''}`).join(', ')
    super(null, `every backend for ${step} is out of its limit (${list})${soonest ? `. Try again after ${clock(soonest)}` : ''}. yt models back <backend> clears one by hand.`, soonest)
    this.name = 'AllOutError'
  }
}

const p2 = (n) => String(n).padStart(2, '0')
/** A local time as YYYY-MM-DD HH:MM. */
export const clock = (iso) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

/** The name of a backend spec: "default" or "codex" (a pinned model is the same backend). */
export const backendName = (spec) => (String(spec).startsWith('codex') ? 'codex' : 'default')

/** One spec as { backend, model, effort }. */
export function specOf(config, v) {
  if (typeof v !== 'string' || !/^codex(:|$)/.test(v)) return { backend: 'default' }
  const pinned = v.slice('codex:'.length) || null
  return { backend: 'codex', model: pinned ?? config?.codex?.model ?? null, effort: config?.codex?.effort ?? null }
}

/** The order of one step as specs. Missing means DEFAULT_ORDER: Codex first, then the default backend. */
export function orderFor(config, step, { now = new Date(), file = statePath(), usage = null } = {}) {
  const v = config?.models?.[stepKey(step)] ?? config?.models?.[step]
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : DEFAULT_ORDER
  const specs = list.flatMap((x) => (x === 'balance' ? balanceSpecs(config, step, { now, file, usage }) : [specOf(config, x)]))
  const seen = new Set()
  const out = specs.filter((s) => !seen.has(s.backend) && seen.add(s.backend))
  return out.length ? out : [{ backend: 'default' }]
}

/** True when a step's order has the balance entry. */
export const usesBalance = (config, step) => {
  const v = config?.models?.[stepKey(step)] ?? config?.models?.[step]
  return Array.isArray(v) ? v.includes('balance') : v === 'balance'
}

/** The order of fallback `balance` keeps on a tie: Codex first for the judge-type steps, default first for the rest. */
export const tieOrder = (step) => (JUDGE_STEPS.includes(stepKey(step)) ? ['codex', 'default'] : ['default', 'codex'])

/** The pick `balance` makes for a step now: { order, why, paces } (see usage.mjs). */
export function balancePick(config, step, { now = new Date(), file = statePath(), usage = null } = {}) {
  const out = ['codex', 'default'].filter((b) => outNow(b, { now, file }))
  return pickBalance({ usage: usage ?? usageNow({ now, file }), tie: tieOrder(step), out })
}

const balanceSpecs = (config, step, opts) => balancePick(config, step, opts).order.map((b) => specOf(config, b === 'codex' ? 'codex' : 'default'))

/** The models block `yt models use <mode>` writes: one order per step. */
export function orderForMode(mode, steps = Object.keys(STEPS)) {
  const codexFirst = ['codex', 'default']
  const defaultFirst = ['default', 'codex']
  if (mode === 'codex') return Object.fromEntries(steps.map((s) => [s, codexFirst]))
  if (mode === 'default') return Object.fromEntries(steps.map((s) => [s, defaultFirst]))
  if (mode === 'auto') return Object.fromEntries(steps.map((s) => [s, JUDGE_STEPS.includes(s) ? codexFirst : defaultFirst]))
  if (mode === 'balance') return Object.fromEntries(steps.map((s) => [s, 'balance']))
  throw new Error(`no mode ${mode}: use codex, default, auto or balance`)
}

// ---- the state file ----

export { readState, statePath, updateState }
const update = updateState

/** The out record of a backend while it is still out at `now`, else null. */
export function outNow(backend, { now = new Date(), file = statePath() } = {}) {
  const o = readState(file).out[backend]
  return o && new Date(o.until).getTime() > now.getTime() ? o : null
}

/** Marks a backend out until resetAt, or for UNKNOWN_OUT_MS when that is null. */
export function markOut(backend, { resetAt = null, message = '', now = new Date(), file = statePath() } = {}) {
  const until = resetAt ?? new Date(now.getTime() + UNKNOWN_OUT_MS).toISOString()
  update((s) => (s.out[backend] = { until, known: !!resetAt, at: now.toISOString(), message: String(message).slice(0, 200) }), file)
  return until
}

export function clearOut(backend, { file = statePath() } = {}) {
  update((s) => delete s.out[backend], file)
}

/** Notes which backend (and model) a step used last, under its video folder. */
export function noteUsed(root, step, backend, model = null, { now = new Date(), file = statePath() } = {}) {
  update((s) => (s.last[`${root ?? '-'}|${step}`] = { backend, model, at: now.toISOString() }), file)
}

export const lastUsed = (root, step, { file = statePath() } = {}) => readState(file).last[`${root ?? '-'}|${step}`] ?? null

/** The order of a step with the backends that are out now marked: [{ ...spec, out }]. */
export function routeOf(config, step, { now = new Date(), file = statePath(), usage = null } = {}) {
  return orderFor(config, step, { now, file, usage }).map((s) => ({ ...s, out: outNow(s.backend, { now, file }) }))
}

/** The first backend of a step that is not out now, or null when all are. */
export function activeBackend(config, step, opts) {
  return routeOf(config, step, opts).find((s) => !s.out) ?? null
}

// ---- reading a reset time ----

const at = (now, h, m) => {
  const d = new Date(now)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1)
  return d.toISOString()
}
const hour = (h, ampm) => {
  let x = Number(h)
  if (!ampm) return x
  x %= 12
  return ampm.toLowerCase() === 'pm' ? x + 12 : x
}

/**
 * The reset time a refusal names, as an ISO time, or null. Reads "…|1765000000" (epoch seconds), "resets 3pm",
 * "resets at 11:42 PM", "try again at 23:42", "try again in 2 hours 5 minutes". A clock time is the next one to come, local.
 */
export function resetFrom(message, now = new Date()) {
  const t = String(message ?? '')
  let m = /\|\s*(\d{10})\b/.exec(t)
  if (m) return new Date(Number(m[1]) * 1000).toISOString()
  m = /(?:resets|try again)(?: at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(t)
  if (m && (m[2] || m[3])) return at(now, hour(m[1], m[3]), Number(m[2] ?? 0))
  m = /try again in ((?:\s*(?:and\s+)?\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?),?)+)/i.exec(t)
  if (m) {
    const unit = { d: 86400, h: 3600, m: 60, s: 1 }
    let sec = 0
    for (const [, n, u] of m[1].matchAll(/(\d+)\s*(d|h|m|s)/gi)) sec += Number(n) * unit[u.toLowerCase()]
    if (sec) return new Date(now.getTime() + sec * 1000).toISOString()
  }
  return null
}

// ---- the fallback ----

/**
 * Runs one step through its order. run(spec) does the call on that backend and throws a LimitError on a usage limit.
 * Resolves { result, backend: spec }. Prints one line to `say` for each backend it skips or leaves. Other errors are thrown.
 */
export async function withFallback({ config, step, root = null, run, say = (l) => console.error(l), now = () => new Date(), file = statePath() }) {
  const order = routeOf(config, step, { now: now(), file })
  const outs = []
  const why = []
  for (let i = 0; i < order.length; i++) {
    const spec = order[i]
    const next = order.slice(i + 1).find((s) => !s.out)?.backend
    if (spec.out) {
      outs.push({ backend: spec.backend, until: spec.out.until })
      if (spec.backend === 'codex') why.push(`codex is out of its limit until ${clock(spec.out.until)}`)
      if (next) say(`${spec.backend} is out of its limit until ${clock(spec.out.until)}, ${step} goes on ${next}`)
      continue
    }
    try {
      const result = await run(spec)
      noteUsed(root, step, spec.backend, result?.model ?? null, { now: now(), file })
      if (spec.backend !== 'codex' && order.slice(0, i).some((x) => x.backend === 'codex')) recordFallback({ step, root, to: spec.backend, reason: why.join('; ') || 'codex was skipped', say, stateFile: file, now: now() })
      return { result, backend: spec }
    } catch (e) {
      if (!(e instanceof LimitError)) throw e
      const until = markOut(spec.backend, { resetAt: e.resetAt, message: e.message, now: now(), file })
      outs.push({ backend: spec.backend, until })
      if (spec.backend === 'codex') why.push(`codex hit its usage limit (${String(e.message).slice(0, 120)})`)
      const rest = order.slice(i + 1).find((s) => !s.out)
      if (rest) say(`${spec.backend} hit its limit, ${step} continues on ${rest.backend}`)
    }
  }
  throw new AllOutError(step, outs)
}
