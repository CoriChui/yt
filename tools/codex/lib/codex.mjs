// One headless `codex exec` call on the owner's ChatGPT login, for the steps config sends to Codex (models.<step> = "codex").
// An ask is locked down: read-only sandbox, no tools (any tool event voids the call), the caller's system prompt in place of
// Codex's own instructions, no project docs, no web search. A task (yt codex task) is the opposite: workspace-write in one
// linked worktree, with its tools. The binary is `codex`, or YT_CODEX_BIN (the tests' fake). The model Codex served is read
// from its session file (CODEX_HOME/sessions), which also holds the plan's rate limits that yt codex status prints.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { codexHome, newestLimits, readRollout, rollouts } from './rollouts.mjs'
import { LIMIT_RE, LimitError, resetFrom } from './route.mjs'
import { RateBurstError, backoffMs, burstRetries, classify, withSlot } from './throttle.mjs'

export { codexHome, newestLimits, readRollout, rollouts }

export const codexBin = (env = process.env) => env.YT_CODEX_BIN || 'codex'

export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000

/** Codex features that add tools or hidden text. All off for an ask. Checked against Codex 0.177.4. */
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

/** The error for a failed call: a usage limit (CodexLimitError), a rate burst (burst: true, retried), or the plain one. */
function codexFailure(msg, plain, threadId, env) {
  const kind = classify(msg)
  if (kind === 'usage') return limitError(msg, threadId, env)
  if (kind === 'burst') return Object.assign(new Error(`codex: ${msg.slice(0, 300)}`), { burst: true })
  return LIMIT_RE.test(msg) ? limitError(msg, threadId, env) : new Error(plain)
}

// The model and effort every yt Codex step uses unless the step, the video or the env names another (owner 2026-12-13:
// "use sol at high"; 2026-12-15: gpt-6.2-sol is the Sol option in OpenAI's Codex model guide, gpt-6.3-sol is not served).
// The Codex default (no reasoning) stopped builds halfway. A step that writes or rewrites spoken lines passes its own
// lower effort (WRITE_EFFORT in tools/voice/lib/live.mjs); judges, fact checks, the critic and research stay at DEFAULT_EFFORT.
export const DEFAULT_MODEL = 'gpt-6.2-sol'
export const DEFAULT_EFFORT = 'high'
/** Codex takes minimal, low, medium, high and xhigh. The runtime's "max" is Codex's "xhigh". */
export const codexEffort = (e) => (e === 'max' ? 'xhigh' : e)
export const pickModel = (model, env = process.env) => model || env.YT_CODEX_MODEL || DEFAULT_MODEL
export const pickEffort = (effort, env = process.env) => codexEffort(effort || env.YT_CODEX_EFFORT || DEFAULT_EFFORT)

/** The oldest Codex yt supports: 0.177 serves gpt-6.2-sol; 0.163 does not. */
export const MIN_CODEX = [0, 177, 0]
const FIX_CODEX = 'npm install -g @openai/codex@latest'
const versions = new Map()

/** The version a `codex --version` line names as [major, minor, patch], or null (a fake binary, an unknown build). */
export const parseVersion = (text) => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''))
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

const older = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]
  return false
}

/** The version the binary reports, as { bin, path, version, text }. version is null when it prints none yt can read. Cached per binary. */
export function codexVersion(bin = codexBin(), { fresh = false } = {}) {
  if (!fresh && versions.has(bin)) return versions.get(bin)
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 20_000 })
  if (r.error) throw new Error(`could not run ${bin}: ${r.error.message}. Install it with ${FIX_CODEX}`)
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim()
  const where = spawnSync('/usr/bin/which', [bin], { encoding: 'utf8' }).stdout.trim() || bin
  const info = { bin, path: where, version: parseVersion(text), text }
  versions.set(bin, info)
  return info
}

/** The one-line refusal for a codex older than MIN_CODEX, or null when it is new enough (or prints no version). */
export function versionProblem(info) {
  if (!info.version || !older(info.version, MIN_CODEX)) return null
  return `the codex binary ${info.path} is ${info.version.join('.')}, yt needs ${MIN_CODEX.slice(0, 2).join('.')} or newer (older ones do not serve ${DEFAULT_MODEL}). Fix: ${FIX_CODEX}`
}

/** Throws the refusal when the binary is too old. Checked once per binary, before its first call. */
export function assertCodexVersion(bin = codexBin()) {
  const problem = versionProblem(codexVersion(bin))
  if (problem) throw new Error(problem)
}

/** The arguments of one locked-down ask. `instructions` is the file that replaces Codex's own instructions. */
export function askArgs({ dir, instructions, model, effort, schemaFile, images = [] }) {
  const a = ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-C', dir,
    '-c', `model_instructions_file=${instructions}`,
    '-c', 'include_permissions_instructions=false', '-c', 'include_apps_instructions=false',
    '-c', 'include_collaboration_mode_instructions=false', '-c', 'include_environment_context=false',
    '-c', 'project_doc_max_bytes=0', '-c', 'web_search=disabled',
    '-c', 'agents.enabled=false', '-c', 'skills.include_instructions=false', '-c', 'skills.bundled.enabled=false',
    '-c', 'tools.experimental_request_user_input.enabled=false']
  a.push('-c', `model_reasoning_effort=${pickEffort(effort)}`)
  a.push('-m', pickModel(model))
  if (schemaFile) a.push('--output-schema', schemaFile)
  for (const file of images) a.push('--image', file)
  for (const f of OFF_FEATURES) a.push('--disable', f)
  return a
}

/** The arguments of a code task in one worktree: its tools on, writes only inside the worktree (and the addDirs, e.g. the git folders of a task that may commit). */
export function taskArgs({ dir, model, effort, addDirs = [], skipGitCheck = false }) {
  const a = ['exec', '--json', ...(skipGitCheck ? ['--skip-git-repo-check'] : []), '-s', 'workspace-write', '-C', dir]
  for (const d of addDirs) a.push('--add-dir', d)
  a.push('-c', `model_reasoning_effort=${pickEffort(effort)}`)
  a.push('-m', pickModel(model))
  return a
}

/**
 * Runs codex with `args`, the prompt on stdin, and reads its JSONL events. tools: false voids the call on any tool event.
 * Resolves { text, threadId, usage, model, rateLimits }. Throws CodexLimitError on a usage limit, else one clear line.
 */
export async function runCodex(opts) {
  const env = opts.env ?? process.env
  const retries = burstRetries(env)
  for (let attempt = 0; ; attempt++) {
    try {
      // the slot is held for the call only, not for the wait before a retry
      return await withSlot(() => runCodexOnce(opts), { env })
    } catch (e) {
      if (!e?.burst) throw e
      if (attempt >= retries) throw new RateBurstError(e.message, attempt + 1)
      const wait = backoffMs(attempt, env)
      console.error(`codex rate burst (429), retry ${attempt + 1} of ${retries} in ${Math.round(wait / 1000)} s`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}

/** One codex process. A rate burst rejects with an error that has burst: true (runCodex retries it). */
function runCodexOnce({ args, user, cwd, tools = false, bin = codexBin(), timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env, onEvent = () => {} }) {
  return new Promise((resolve, reject) => {
    try {
      assertCodexVersion(bin)
    } catch (e) {
      return reject(e)
    }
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
    const failed = (msg) => fail(codexFailure(msg, `codex: ${msg.slice(0, 300)}`, threadId, env))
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
        return reject(codexFailure(msg, `codex exited ${code} without a reply: ${msg.slice(0, 300)}`, threadId, env))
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
export async function codexAsk({ system, user, model = null, effort = null, schema = null, images = [], bin, timeoutMs, env }) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-codex-'))
  const instructions = join(dir, 'instructions.md')
  writeFileSync(instructions, system)
  let schemaFile = null
  if (schema && strictSafe(schema)) {
    schemaFile = join(dir, 'schema.json')
    writeFileSync(schemaFile, JSON.stringify(schema))
  }
  const r = await runCodex({ args: askArgs({ dir, instructions, model, effort, schemaFile, images }), user, cwd: dir, bin, timeoutMs, env })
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

/** The model and rate limits of the session with this thread id, from its rollout. {} when it is not found. */
export function sessionInfo(threadId, home = codexHome()) {
  const f = rollouts(home).find((x) => x.endsWith(`-${threadId}.jsonl`))
  return f ? readRollout(f) : {}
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

