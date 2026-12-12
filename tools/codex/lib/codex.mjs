// One headless `codex exec` call on the owner's ChatGPT login, for the steps config sends to Codex (models.<step> = "codex").
// An ask is locked down: read-only sandbox, no tools (any tool event voids the call), the caller's system prompt in place of
// Codex's own instructions, no project docs, no web search. A task (yt codex task) is the opposite: workspace-write in one
// linked worktree, with its tools. The binary is `codex`, or YT_CODEX_BIN (the tests' fake). The model Codex served is read
// from its session file (CODEX_HOME/sessions), which also holds the plan's rate limits that yt codex status prints.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { LIMIT_RE, LimitError, resetFrom } from './route.mjs'

export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000

/** Codex features that add tools or hidden text. All off for an ask. Checked against Codex 0.163.0. */
export const OFF_FEATURES = ['apps', 'browser_use', 'browser_use_external', 'computer_use', 'goals', 'image_generation',
  'multi_agent', 'plugins', 'remote_plugin', 'shell_tool', 'unified_exec', 'sleep_tool', 'skill_search',
  'tool_suggest', 'view_image', 'code_mode_host', 'hooks', 'in_app_browser']

/** Event items that are only the model talking or thinking. Anything else in an ask is a tool call. */
const QUIET_ITEMS = new Set(['agent_message', 'reasoning', 'error'])

export { LIMIT_RE }

/** A Codex plan usage limit. resetAt: from the refusal's words, else from the window that ran out, else null. */
export class CodexLimitError extends LimitError {
  constructor(msg, resetAt = null) {
    super('codex', `Codex usage limit reached: ${msg.slice(0, 200)}.${resetAt ? ` It resets about ${resetAt}.` : ''} yt codex status shows the windows; yt models shows each step's order.`, resetAt)
    this.name = 'CodexLimitError'
  }
}

/** The reset time of the window that ran out, from a rate_limits block, as an ISO time, or null. */
export function limitReset(rl) {
  if (!rl) return null
  const named = rl.rate_limit_reached_type ? rl[rl.rate_limit_reached_type] : null
  const full = [rl.primary, rl.secondary].filter((w) => w && (w.used_percent ?? 0) >= 100)
  const w = named ?? full.sort((a, b) => (b.resets_at ?? 0) - (a.resets_at ?? 0))[0]
  return w?.resets_at ? new Date(w.resets_at * 1000).toISOString() : null
}

const limitError = (msg, threadId, env) => {
  let reset = resetFrom(msg)
  if (!reset && threadId) reset = limitReset(sessionInfo(threadId, codexHome(env)).rateLimits)
  return new CodexLimitError(msg, reset)
}

export const codexHome = (env = process.env) => env.CODEX_HOME || join(homedir(), '.codex')
export const codexBin = (env = process.env) => env.YT_CODEX_BIN || 'codex'

/** The arguments of one locked-down ask. `instructions` is the file that replaces Codex's own instructions. */
export function askArgs({ dir, instructions, model, effort, schemaFile }) {
  const a = ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-C', dir,
    '-c', `model_instructions_file=${instructions}`,
    '-c', 'include_permissions_instructions=false', '-c', 'include_apps_instructions=false',
    '-c', 'include_collaboration_mode_instructions=false', '-c', 'include_environment_context=false',
    '-c', 'project_doc_max_bytes=0', '-c', 'web_search=disabled',
    '-c', 'agents.enabled=false', '-c', 'skills.include_instructions=false', '-c', 'skills.bundled.enabled=false',
    '-c', 'tools.experimental_request_user_input.enabled=false']
  if (effort) a.push('-c', `model_reasoning_effort=${effort}`)
  if (model) a.push('-m', model)
  if (schemaFile) a.push('--output-schema', schemaFile)
  for (const f of OFF_FEATURES) a.push('--disable', f)
  return a
}

/** The arguments of a code task in one worktree: its tools on, writes only inside the worktree. */
export function taskArgs({ dir, model, effort }) {
  const a = ['exec', '--json', '-s', 'workspace-write', '-C', dir]
  if (effort) a.push('-c', `model_reasoning_effort=${effort}`)
  if (model) a.push('-m', model)
  return a
}

/**
 * Runs codex with `args`, the prompt on stdin, and reads its JSONL events. tools: false voids the call on any tool event.
 * Resolves { text, threadId, usage, model, rateLimits }. Throws CodexLimitError on a usage limit, else one clear line.
 */
export function runCodex({ args, user, cwd, tools = false, bin = codexBin(), timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env, onEvent = () => {} }) {
  return new Promise((resolve, reject) => {
    let p
    try {
      p = spawn(bin, args, { cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env })
    } catch (e) {
      return reject(new Error(`could not run ${bin}: ${e.message}`))
    }
    let buf = ''
    let err = ''
    let text = ''
    let threadId = null
    let usage = null
    let done = false
    const kill = () => {
      try {
        process.kill(-p.pid, 'SIGKILL')
      } catch {
        /* gone */
      }
    }
    const fail = (e) => {
      if (done) return
      done = true
      clearTimeout(timer)
      kill()
      reject(e)
    }
    const failed = (msg) => fail(LIMIT_RE.test(msg) ? limitError(msg, threadId, env) : new Error(`codex: ${msg.slice(0, 300)}`))
    const timer = setTimeout(() => fail(new Error(`the codex call took over ${Math.round(timeoutMs / 1000)} s`)), timeoutMs)
    const line = (l) => {
      if (!l.startsWith('{')) return
      let ev
      try {
        ev = JSON.parse(l)
      } catch {
        return
      }
      onEvent(ev)
      if (ev.type === 'thread.started') threadId = ev.thread_id ?? null
      if (!tools && ev.item && !QUIET_ITEMS.has(ev.item.type)) return fail(new Error(`codex tried a tool (${ev.item.type}) in a no-tools call`))
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') text = ev.item.text ?? ''
      if (ev.type === 'turn.completed') usage = ev.usage ?? {}
      if (ev.type === 'turn.failed') return failed(ev.error?.message ?? 'the turn failed')
      if (ev.type === 'error') return failed(ev.message ?? 'error')
    }
    p.stdout.on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        line(l)
      }
    })
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => fail(new Error(`could not run ${bin}: ${e.message}`)))
    p.on('close', (code) => {
      if (buf.trim()) line(buf.trim())
      if (done) return
      done = true
      clearTimeout(timer)
      if (!usage) {
        const msg = err.trim().split('\n').filter(Boolean).slice(-3).join(' ') || `exited ${code}`
        return reject(LIMIT_RE.test(msg) ? limitError(msg, threadId, env) : new Error(`codex exited ${code} without a reply: ${msg.slice(0, 300)}`))
      }
      const s = threadId ? sessionInfo(threadId, codexHome(env)) : {}
      resolve({ text: text.trim(), threadId, usage, model: s.model ?? null, rateLimits: s.rateLimits ?? null })
    })
    p.stdin.on('error', () => {})
    p.stdin.end(user)
  })
}

/**
 * One no-tools ask. system replaces Codex's instructions; schema (an object) asks for structured output: it goes to
 * --output-schema when it is strict-safe, and into the prompt always. Resolves { text, model, threadId, usage, rateLimits }.
 * model: the one Codex served, else the one asked for, else "codex".
 */
export async function codexAsk({ system, user, model = null, effort = null, schema = null, bin, timeoutMs, env }) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-codex-'))
  const instructions = join(dir, 'instructions.md')
  writeFileSync(instructions, system)
  let schemaFile = null
  if (schema && strictSafe(schema)) {
    schemaFile = join(dir, 'schema.json')
    writeFileSync(schemaFile, JSON.stringify(schema))
  }
  const r = await runCodex({ args: askArgs({ dir, instructions, model, effort, schemaFile }), user, cwd: dir, bin, timeoutMs, env })
  return { ...r, model: r.model ?? model ?? 'codex' }
}

/** True when a JSON Schema can go to --output-schema as it is: every object closed and every property required, no conditionals. */
export function strictSafe(s) {
  if (!s || typeof s !== 'object') return true
  if (Array.isArray(s)) return s.every(strictSafe)
  if (s.if || s.then || s.else || s.not || s.patternProperties || s.dependencies) return false
  if (s.type === 'object' || s.properties) {
    if (s.additionalProperties !== false) return false
    const keys = Object.keys(s.properties ?? {})
    const req = new Set(s.required ?? [])
    if (!keys.every((k) => req.has(k))) return false
  }
  return Object.entries(s).every(([k, v]) => k === 'required' || k === 'enum' || k === 'const' || strictSafe(v))
}

/** A schema with its local #/definitions refs put in place, so it can sit inside another schema. */
export function inlineRefs(schema) {
  const defs = { ...(schema.definitions ?? {}), ...(schema.$defs ?? {}) }
  const walk = (x, depth = 0) => {
    if (depth > 30 || !x || typeof x !== 'object') return x
    if (Array.isArray(x)) return x.map((v) => walk(v, depth + 1))
    if (typeof x.$ref === 'string') {
      const m = /^#\/(?:definitions|\$defs)\/(.+)$/.exec(x.$ref)
      if (m && defs[m[1]]) return walk(defs[m[1]], depth + 1)
    }
    const out = {}
    for (const [k, v] of Object.entries(x)) if (k !== 'definitions' && k !== '$defs' && k !== '$schema') out[k] = walk(v, depth + 1)
    return out
  }
  return walk(schema)
}

let ajv = null
/** The problems of `value` against `schema`, as short lines; [] when it is valid. */
export function schemaProblems(schema, value) {
  if (!ajv) {
    const A = createRequire(import.meta.url)('ajv')
    ajv = new (A.default ?? A)({ allErrors: true, allowUnionTypes: true, strict: false })
  }
  const check = ajv.compile(schema)
  if (check(value)) return []
  return check.errors.map((e) => `${e.instancePath || '/'} ${e.message}${e.keyword === 'additionalProperties' ? `: ${e.params.additionalProperty}` : ''}`)
}

/** The JSON value in a reply: the whole text, a fenced block, or the outermost object or array. Throws when there is none. */
export function jsonOf(text) {
  const t = String(text ?? '').trim()
  const tries = [t, /```(?:json)?\s*\n([\s\S]*?)\n```/.exec(t)?.[1]]
  for (const [a, b] of [['{', '}'], ['[', ']']]) {
    const i = t.indexOf(a)
    const j = t.lastIndexOf(b)
    if (i >= 0 && j > i) tries.push(t.slice(i, j + 1))
  }
  for (const x of tries) {
    if (x == null) continue
    try {
      return JSON.parse(x)
    } catch {
      /* next */
    }
  }
  throw new Error(`the reply has no JSON: ${t.slice(0, 120)}`)
}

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

/** The model and rate limits of the session with this thread id, from its rollout. {} when it is not found. */
export function sessionInfo(threadId, home = codexHome()) {
  const f = rollouts(home).find((x) => x.endsWith(`-${threadId}.jsonl`))
  return f ? readRollout(f) : {}
}

/** The newest rate limits on disk: { rateLimits, at, file } or null. Looks at the 50 newest sessions at most. */
export function newestLimits(home = codexHome()) {
  for (const f of rollouts(home).slice(0, 50)) {
    const r = readRollout(f)
    if (r.rateLimits) return { rateLimits: r.rateLimits, at: r.at ?? new Date(statSync(f).mtimeMs).toISOString(), file: f }
  }
  return null
}

const windowName = (min) => (min === 300 ? '5-hour' : min === 10080 ? 'weekly' : min % 1440 === 0 ? `${min / 1440}-day` : `${min}-minute`)
const when = (sec) => {
  const d = new Date(sec * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** The lines yt codex status prints for one rate_limits block. */
export function limitLines(found) {
  if (!found) return ['no Codex session on disk has rate limits yet: run yt codex status --refresh']
  const rl = found.rateLimits
  const out = [`plan ${rl.plan_type ?? 'unknown'}, as of ${found.at ?? 'unknown'}`]
  const seen = new Set()
  for (const w of [rl.primary, rl.secondary]) {
    if (!w) continue
    const name = windowName(w.window_minutes)
    seen.add(name)
    out.push(`${name} window: ${Math.round(w.used_percent ?? 0)}% used${w.resets_at ? `, resets ${when(w.resets_at)}` : ''}`)
  }
  if (!seen.has('5-hour')) out.push('5-hour window: none on this plan')
  if (rl.rate_limit_reached_type) out.push(`limit reached: ${rl.rate_limit_reached_type}`)
  return out
}

/** The system prompt an agent file gives: its body without the front matter, after a note that there are no tools. */
export const NO_TOOLS = 'You have no tools and cannot read files or run commands. Everything you need is in the user message: the files and command outputs the instructions below mention are pasted there under their names. Where the instructions say to run a command or write a file, give the content that file would hold instead. Answer only with what is asked.'

export function agentBody(text) {
  return String(text).replace(/^---\n[\s\S]*?\n---\n/, '').trim()
}

