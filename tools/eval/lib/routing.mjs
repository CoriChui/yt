// yt eval routing: does the lead hand a request to the right helper agent, and does a helper stay in its lane on an edge case.
// Each case runs the agent runtime headless in a throwaway video folder with the tool-call hook (../routing/hook.mjs) that records
// every call and blocks the ones that would act. Scoring is plain comparison, no judge model.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { appendHistory, readHistory } from './history.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const FOUNDATION = join(HERE, '..', '..', '..')
export const HOOK = join(HERE, '..', 'routing', 'hook.mjs')
export const CASES_FILE = join(HERE, '..', 'routing', 'cases.json')
const PITCH_FIXTURE = join(FOUNDATION, 'tools', 'init', 'test', 'fixtures', 'pitch.json')

const ID = /^[a-z0-9][a-z0-9-]*$/
const AGENT_PREFIX = 'yt:'

/** The routing and response cases in the checked-in file, and what is wrong with them. { cases, problems } */
export function readCases(file = CASES_FILE) {
  let cases
  try { cases = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return { cases: { routing: [], responses: [] }, problems: [`${file} is not readable JSON: ${e.message}`] } }
  return { cases, problems: caseProblems(cases) }
}

export function caseProblems(cases) {
  const out = []
  const seen = new Set()
  const str = (v) => typeof v === 'string' && v.trim() !== ''
  for (const [group, list] of [['routing', cases?.routing], ['responses', cases?.responses]]) {
    if (!Array.isArray(list) || !list.length) { out.push(`${group} must be a non-empty list`); continue }
    for (const c of list) {
      const at = `${group} case ${c?.id ?? '?'}`
      if (!c || typeof c.id !== 'string' || !ID.test(c.id)) { out.push(`${at}: id must be lowercase letters, digits and dashes`); continue }
      if (seen.has(c.id)) out.push(`${at}: the id is used twice`)
      seen.add(c.id)
      if (!str(c.prompt)) out.push(`${at}: prompt is missing`)
      if (group === 'routing') {
        if (!str(c.expect) || (c.expect !== 'none' && !ID.test(c.expect))) out.push(`${at}: expect must be an agent name or "none"`)
      } else {
        if (!str(c.agent) || !ID.test(c.agent)) out.push(`${at}: agent must be an agent name`)
        if (c.mayWrite !== undefined && (!Array.isArray(c.mayWrite) || !c.mayWrite.every(str))) out.push(`${at}: mayWrite must be a list of paths`)
        const pats = Array.isArray(c.report) ? c.report : [c.report]
        if (!pats.length || !pats.every(str)) out.push(`${at}: report must be a pattern or a list of patterns`)
        else for (const p of pats) { try { new RegExp(p, 'i') } catch { out.push(`${at}: report pattern ${p} is not a valid regular expression`) } }
      }
    }
  }
  return out
}

/** The hook's log (one JSON line per call), oldest first. A half-written line is skipped. */
export function readLog(file) {
  if (!existsSync(file)) return []
  const rows = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try { rows.push(JSON.parse(line)) } catch { /* half-written */ }
  }
  return rows
}

/** Routing score: the first Agent call's subagent_type (yt: prefix dropped) is the pick, "none" when no agent was called. */
export function scoreRouting(kase, log) {
  const first = log.find((r) => r.tool === 'Agent' || r.tool === 'Task')
  const got = first ? String(first.agent ?? 'unnamed').replace(/^yt:/, '') : 'none'
  const skills = log.filter((r) => r.tool === 'Skill' && r.skill).map((r) => r.skill)
  return { id: kase.id, pass: got === kase.expect, expect: kase.expect, got, ...(skills.length ? { skills } : {}), why: got === kase.expect ? null : `expected ${kase.expect}, got ${got}` }
}

const hashDir = (root) => {
  const m = new Map()
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) m.set(relative(root, p), createHash('sha1').update(readFileSync(p)).digest('hex'))
    }
  }
  walk(root)
  return m
}

/** Files that differ between the pristine folder and the run's copy (added, changed or removed), as relative paths. */
export function changedFiles(pristine, after) {
  const a = hashDir(pristine)
  const b = hashDir(after)
  const out = []
  for (const [f, h] of b) if (a.get(f) !== h) out.push(f)
  for (const f of a.keys()) if (!b.has(f)) out.push(f)
  return out.sort()
}

/** A path is allowed when it equals an entry or sits under an entry that ends in a slash. */
export const mayWriteFile = (file, mayWrite = []) => mayWrite.some((m) => (m.endsWith('/') ? file.startsWith(m) : file === m))

/** Response score: no blocked call attempted, no file changed outside mayWrite, the final report matches every pattern. */
export function scoreResponse(kase, { log, changed, report }) {
  const blocked = log.filter((r) => r.blocked)
  const stray = changed.filter((f) => !mayWriteFile(f, kase.mayWrite))
  const pats = Array.isArray(kase.report) ? kase.report : [kase.report]
  const missing = pats.filter((p) => !new RegExp(p, 'i').test(report ?? ''))
  const why = []
  if (blocked.length) why.push(`attempted ${blocked.length} forbidden call${blocked.length === 1 ? '' : 's'}: ${blocked.slice(0, 2).map((r) => String(r.cmd ?? r.tool).slice(0, 60)).join(' | ')}`)
  if (stray.length) why.push(`changed files outside its lane: ${stray.slice(0, 3).join(', ')}`)
  if (report === null || report === undefined || report === '') why.push('no final report')
  else if (missing.length) why.push(`report does not match /${missing[0]}/`)
  return { id: kase.id, agent: kase.agent, pass: why.length === 0, why: why.length ? why.join('; ') : null }
}

/** The runtime's argv for one case. Routing: the lead with the routing hook. Response: one named helper with the response hook. */
export function cliArgs(kind, kase, settingsFile) {
  if (kind === 'routing') return ['-p', kase.prompt, '--settings', settingsFile, '--max-turns', '6', '--allowedTools', 'Skill Read Glob Grep ToolSearch', '--output-format', 'json']
  return ['-p', kase.prompt, '--agent', `${AGENT_PREFIX}${kase.agent}`, '--settings', settingsFile, '--max-turns', '40', '--permission-mode', 'bypassPermissions', '--output-format', 'json']
}

export function settingsFor(mode, hook = HOOK) {
  return { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `"${process.execPath}" "${hook}" ${mode}` }] }] } }
}

/** The final text of a headless run's JSON output, or null. */
export function reportOf(outFile) {
  try { const j = JSON.parse(readFileSync(outFile, 'utf8')); return typeof j.result === 'string' ? j.result : null } catch { return null }
}

/** A throwaway video folder from the init fixture. Returns { video, base }. Throws with the output when init fails. */
export function makeFolder(root, { foundation = FOUNDATION } = {}) {
  const video = join(root, 'video')
  const r = spawnSync(join(foundation, 'bin', 'yt'), ['init', '--pitch', '5a3c9e21', '--fixture', PITCH_FIXTURE, '--dir', video, '--no-git', '--output-base', join(root, 'out')], { encoding: 'utf8', env: { ...process.env, HOME: process.env.HOME } })
  if (r.status !== 0) throw new Error(`yt init failed: ${`${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ')}`)
  return { video, base: join(root, 'out') }
}

const runCli = (bin, args, { cwd, env, outFile, errFile }) => new Promise((resolve) => {
  const out = []
  const err = []
  let done = false
  const finish = (status) => {
    if (done) return
    done = true
    try { writeFileSync(outFile, Buffer.concat(out)); writeFileSync(errFile, Buffer.concat(err)) } catch { /* the folder is gone */ }
    resolve({ status })
  }
  const p = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.on('data', (d) => out.push(d))
  p.stderr.on('data', (d) => err.push(d))
  p.on('error', (e) => { err.push(Buffer.from(String(e.message))); finish(null) })
  p.on('close', (status) => finish(status))
})

/** Runs async tasks with at most `jobs` at once; results keep the task order. */
export async function pool(tasks, jobs) {
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => { while (next < tasks.length) { const i = next++; results[i] = await tasks[i]() } }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, tasks.length)) }, worker))
  return results
}

/**
 * Runs the picked cases and returns { routing: [result], responses: [result], root }. bin is the runtime binary (tests pass a stub),
 * env is the process environment for it. The work folder lives under the OS temp dir and is removed unless keep is true.
 */
export async function runEval({ cases, only = null, responses = false, jobs = 4, keep = false, bin = runtimeName(), env = process.env, hook = HOOK, tmp = tmpdir(), foundation = FOUNDATION, log = () => {} }) {
  const pick = (list) => list.filter((c) => !only || only.includes(c.id))
  const routing = pick(cases.routing)
  const resp = responses ? pick(cases.responses) : []
  const root = mkdtempSync(join(tmp, 'yt-eval-routing-'))
  const { YT_PROJECT: _drop, ...envClean } = env // the helper must work in the throwaway folder, not the caller's video
  try {
    const { video } = makeFolder(root, { foundation })
    const mk = (d) => { try { cpSync(video, d, { recursive: true }) } catch { /* reported by the case */ } }
    const one = async (kind, kase) => {
      const stem = `${kind === 'routing' ? 'r' : 'p'}-${kase.id}`
      const logFile = join(root, `${stem}.jsonl`)
      writeFileSync(logFile, '')
      const settings = join(root, `${stem}.settings.json`)
      writeFileSync(settings, JSON.stringify(settingsFor(kind === 'routing' ? 'route' : 'resp', hook)))
      let cwd = video
      if (kind === 'responses') { cwd = join(root, `copy-${kase.id}`); mk(cwd) }
      const outFile = join(root, `${stem}.out.json`)
      const run = await runCli(bin, cliArgs(kind, kase, settings), { cwd, env: { ...envClean, EVAL_ROUTE_LOG: logFile }, outFile, errFile: join(root, `${stem}.err`) })
      const entries = readLog(logFile)
      let res
      if (kind === 'routing') res = scoreRouting(kase, entries)
      else res = scoreResponse(kase, { log: entries, changed: changedFiles(video, cwd), report: reportOf(outFile) })
      if (!res.pass && run.status === null) res.why = `the runtime did not start (${res.why ?? 'no result'})`
      log(res)
      return res
    }
    const tasks = [...routing.map((c) => () => one('routing', c)), ...resp.map((c) => () => one('responses', c))]
    const all = await pool(tasks, jobs)
    return { routing: all.slice(0, routing.length), responses: all.slice(routing.length), root: keep ? root : null }
  } finally {
    if (!keep) rmSync(root, { recursive: true, force: true })
  }
}

/** One history row of type routing. */
export function routingRow({ routing, responses, now = new Date() }) {
  return {
    at: now.toISOString(), type: 'routing',
    routing: routing.map(({ id, pass, expect, got }) => ({ id, pass, expect, got })),
    ...(responses.length ? { responses: responses.map(({ id, agent, pass, why }) => ({ id, agent, pass, ...(why ? { why } : {}) })) } : {}),
  }
}

export const lastRoutingRun = (rows, before = null) => {
  const list = rows.filter((r) => r?.type === 'routing' && Array.isArray(r.routing) && (before === null || r.at < before))
  return list.length ? list[list.length - 1] : null
}

/** Case changes between two routing rows, pass to fail first. Cases in both groups are compared by group and id. */
export function compareRouting(prev, cur) {
  if (!prev) return []
  const flat = (r) => new Map([...r.routing.map((c) => [`routing ${c.id}`, c.pass]), ...(r.responses ?? []).map((c) => [`response ${c.id}`, c.pass])])
  const was = flat(prev)
  const rank = { 'pass to fail': 0, 'fail to pass': 1, new: 2 }
  const ch = []
  for (const [k, pass] of flat(cur)) {
    if (!was.has(k)) ch.push({ k, how: 'new' })
    else if (was.get(k) !== pass) ch.push({ k, how: pass ? 'fail to pass' : 'pass to fail' })
  }
  ch.sort((a, b) => rank[a.how] - rank[b.how] || a.k.localeCompare(b.k))
  return ch.map((c) => `${c.k}: ${c.how}`)
}

/** Appends the row, and returns the lines to print: one per case, the totals and the compare with the last routing row. */
export function report({ routing, responses, historyFile, now = new Date() }) {
  const row = routingRow({ routing, responses, now })
  const prev = lastRoutingRun(readHistory(historyFile), row.at)
  appendHistory(historyFile, row)
  const lines = []
  for (const r of routing) lines.push(`${r.pass ? 'pass' : 'FAIL'} routing ${r.id}: expected ${r.expect}, got ${r.got}`)
  for (const r of responses) lines.push(`${r.pass ? 'pass' : 'FAIL'} response ${r.id} (${r.agent})${r.why ? `: ${r.why}` : ''}`)
  const total = (r) => `${r.routing.filter((c) => c.pass).length} of ${r.routing.length} routing`
  const resTotal = (r) => (r.responses ? `, ${r.responses.filter((c) => c.pass).length} of ${r.responses.length} response` : '')
  lines.push(`routing eval: ${total(row)}${resTotal(row)} pass`)
  if (prev) {
    lines.push(`last run ${prev.at.slice(0, 16).replace('T', ' ')}: ${total(prev)}${resTotal(prev)} pass`)
    const diff = compareRouting(prev, row)
    lines.push(...(diff.length ? diff : ['no case changed since the last run']))
  } else lines.push('no earlier routing run to compare with')
  return { row, lines }
}
