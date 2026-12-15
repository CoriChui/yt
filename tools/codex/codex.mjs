#!/usr/bin/env node
// yt codex ask ["<prompt>"] [--in <file>]... [--agent <name>] [--system "<text>"] [--system-file <file>]
//        [--schema <file> | --schema <part>=<file> ...] [--out <file> | --out <part>=<file> ...]
//        [--model-field <path> | --model-field <part>:<path>] [--model <id>] [--effort <e>] [--timeout-min N]
//   One question to Codex on the owner's ChatGPT login: read-only, no tools. The prompt is the words given, then each --in file
//   under its name, then stdin when it is piped. --agent <name> uses agents/<name>.md as the instructions (front matter cut,
//   with a note that there are no tools). --schema asks for JSON of that shape: the reply is checked against it, sent back once
//   with the problems when it fails, and refused when it fails again. Several --schema <part>=<file> ask for one object with
//   one key per part, each written to its own --out <part>=<file>. --model-field puts the model Codex served at that dot path
//   (judge.model, model). With no --out the answer is printed.
// yt codex task --dir <worktree> [--model <id>] [--effort <e>] [--timeout-min N] [--commit] "<task>"
//   A code task in a workspace-write sandbox in one linked git worktree (never a main checkout). Prints Codex's short report,
//   the files changed and the session id to resume with `codex exec resume <id>`. It does not commit unless --commit is given: then the git folders of the worktree (and the foundation repo) are writable so the task can commit (no push).
// yt codex status [--refresh]
//   The plan's windows (5-hour, weekly) as used percent, from the newest Codex session on disk. --refresh makes one tiny call first.
//   --step <step> follows that step's order (config models.<step>): when Codex is out, or hits its limit now, it prints one
//   line naming the next backend ("codex hit its limit, judge continues on default") and exits 3, so the caller goes on there.
// yt codex route [<step>]
//   The same as yt models. With a step, prints only the backend it uses now: "default" or "codex", skipping one that is out
//   of its limit, or exits 3 with the reset time when all are out.
// Exit 3 on a Codex usage limit. See docs/how-to/use-codex.md.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { LIMIT_EXIT, AllOutError, activeBackend, clock, markOut, noteUsed, routeOf, usesBalance } from './lib/route.mjs'
import { promptHash, recordFallback, writeStamp } from './lib/provenance.mjs'
import { show as showModels } from './models.mjs'
import { CodexLimitError, DEFAULT_EFFORT, DEFAULT_MODEL, NO_TOOLS, agentBody, codexAsk, codexBin, codexHome, codexVersion, versionProblem, inlineRefs, jsonOf, limitLines, newestLimits, runCodex, schemaProblems, taskArgs } from './lib/codex.mjs'

const USAGE = 'usage: yt codex ask ["<prompt>"] [--in <file>]... [--agent <name>] [--schema [<part>=]<file>]... [--out [<part>=]<file>]... [--model-field [<part>:]<path>]\n       yt codex task --dir <worktree> [--commit] "<task>"\n       yt codex status [--refresh]\n       yt codex route [<step>]\n       (ask --step <step> follows the order of that step)'

class Usage extends Error {}
/** The step's Codex part is out; the message names the backend it continues on. Exit 3. */
class StepLimit extends Error {}

export function parseArgs(argv, multi = []) {
  const o = { _: [], flags: new Set() }
  for (const m of multi) o[m] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--refresh') o.flags.add('refresh')
    else if (a === '--commit') o.flags.add('commit')
    else if (a.startsWith('--')) {
      if (i + 1 >= argv.length) throw new Usage(`${a} needs a value`)
      const k = a.slice(2)
      if (multi.includes(k)) o[k].push(argv[++i])
      else o[k] = argv[++i]
    } else o._.push(a)
  }
  return o
}

function config(cwd = process.cwd()) {
  const root = resolveProjectRoot({ cwd, env: process.env })
  try {
    return { root, config: loadConfig(root ?? null, { lenient: true }).config }
  } catch {
    return { root, config: loadConfig(null).config }
  }
}

/** name=value pairs, or one bare value under `only`. */
function pairs(list, sep, what) {
  const named = list.map((x) => {
    const i = x.indexOf(sep)
    return i > 0 && !x.slice(0, i).includes('/') ? [x.slice(0, i), x.slice(i + 1)] : [null, x]
  })
  if (named.length > 1 && named.some(([k]) => !k)) throw new Usage(`several ${what} need a part name each (<part>${sep}...)`)
  return named
}

function setPath(obj, path, value) {
  const keys = path.split('.')
  let o = obj
  for (const k of keys.slice(0, -1)) o = o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {})
  o[keys.at(-1)] = value
}

const readStdin = () => {
  if (process.stdin.isTTY) return ''
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

export async function ask(argv, { cwd = process.cwd(), out = console.log } = {}) {
  const o = parseArgs(argv, ['in', 'schema', 'out', 'model-field'])
  const { root, config: cfg } = config(cwd)
  const step = o.step ?? null
  if (step) {
    const order = routeOf(cfg, step)
    const mine = order.find((x) => x.backend === 'codex')
    const first = order.find((x) => !x.out)
    if (usesBalance(cfg, step) && first && first.backend !== 'codex') {
      noteUsed(root, step, first.backend)
      throw new StepLimit(`balance puts ${step} on ${first.backend} now (codex is further ahead on its week)`)
    }
    if (mine?.out) {
      const next = order.find((x) => !x.out)
      if (!next) throw new AllOutError(step, order.map((x) => ({ backend: x.backend, until: x.out?.until ?? null })))
      noteUsed(root, step, next.backend)
      if (next.backend !== 'codex') recordFallback({ step, root, to: next.backend, reason: `codex is out of its limit until ${clock(mine.out.until)}`, say: () => {} })
      throw new StepLimit(`codex is out of its limit until ${clock(mine.out.until)}, ${step} continues on ${next.backend}\nCODEX FALLBACK: ${step} will run on Claude (${next.backend}), not Codex. Recorded.`)
    }
  }
  // A shell glob (`--in packet/*`) or a list (`--in a b c`) leaves the extra files as loose words. A loose word that is a
  // file is read like an --in file, so its content reaches Codex and not just its name. A path-like word with no file is an error.
  const loose = o._.filter((x) => x !== '-')
  const asFile = (w) => !/\s/.test(w) && existsSync(resolve(cwd, w)) && statSync(resolve(cwd, w)).isFile()
  const looksLikePath = (w) => !/\s/.test(w) && /^(\.{0,2}\/|[\w.-]+\/)\S*$|^[\w.-]+\.(md|json|txt|png|jpg)$/.test(w)
  const strays = loose.filter((w) => !asFile(w) && looksLikePath(w))
  if (strays.length) throw new Usage(`no file ${strays[0]} (a path in the prompt is not read: give files with --in)`)
  const words = loose.filter((w) => !asFile(w)).join(' ').trim()
  // `"Judge it. --in a.txt --in b.txt"` (the closing quote after the flags) is one prompt word with the flags inside it. Codex
  // would get paths and no files, and answer that it has nothing to judge (bug 20261213-112121-7bd1). Refuse it instead.
  const inside = /(?:^|\s)(--(?:in|schema|out|model-field|system-file))\s+(?:\S*[/=]\S*|\S+\.[a-z]{2,5})(?=\s|$)/i.exec(words)
  if (inside) throw new Usage(`${inside[1]} is inside the prompt text, so it is not read as a flag and no file would be sent: close the quote before the flags (yt codex ask "<prompt>" --in <file> ...)`)
  const files = [...o.in, ...loose.filter(asFile)]
  const parts = []
  if (words) parts.push(words)
  for (const f of files) {
    const p = resolve(cwd, f)
    if (!existsSync(p)) throw new Usage(`no file ${f}`)
    if (!statSync(p).size) throw new Usage(`${f} is empty: nothing to send`)
    parts.push(`=== ${f} ===\n${readFileSync(p, 'utf8').trimEnd()}\n=== end of ${f} ===`)
  }
  const piped = o._.includes('-') || (!words && !files.length) ? readStdin() : ''
  if (piped.trim()) parts.push(`=== stdin ===\n${piped.trim()}\n=== end of stdin ===`)
  if (!parts.length) throw new Usage('nothing to ask: give the prompt, --in files or stdin')

  let system = ''
  if (o.agent) {
    const f = join(FOUNDATION_ROOT, 'agents', `${o.agent}.md`)
    if (!existsSync(f)) throw new Usage(`no agent ${o.agent} (agents/${o.agent}.md)`)
    system = `${NO_TOOLS}\n\n${agentBody(readFileSync(f, 'utf8'))}`
  }
  if (o['system-file']) system += `\n\n${readFileSync(resolve(cwd, o['system-file']), 'utf8')}`
  if (o.system) system += `\n\n${o.system}`
  system = system.trim() || 'Answer the question in the user message. Plain short sentences.'

  const schemas = pairs(o.schema, '=', '--schema').map(([k, f]) => {
    const p = resolve(cwd, f)
    if (!existsSync(p)) throw new Usage(`no schema ${f}`)
    return [k, inlineRefs(JSON.parse(readFileSync(p, 'utf8')))]
  })
  const outs = pairs(o.out, '=', '--out')
  const multi = schemas.length > 1 || schemas.some(([k]) => k)
  if (multi && outs.some(([k]) => !k)) throw new Usage('with named schema parts, give --out <part>=<file> for each part you want written')
  const schema = !schemas.length ? null : multi
    ? { type: 'object', additionalProperties: false, required: schemas.map(([k]) => k), properties: Object.fromEntries(schemas) }
    : schemas[0][1]
  let user = parts.join('\n\n')
  if (schema) user += `\n\nAnswer with one JSON value and nothing else. It must match this JSON Schema:\n${JSON.stringify(schema)}`

  const effort = o.effort ?? cfg.codex?.effort ?? null
  const model = o.model ?? cfg.codex?.model ?? null
  const timeoutMs = Number(o['timeout-min'] ?? cfg.codex?.timeoutMin ?? 15) * 60_000
  const askOnce = async (u) => {
    try {
      return await codexAsk({ system, user: u, model, effort, schema, timeoutMs })
    } catch (e) {
      if (!(e instanceof CodexLimitError)) throw e
      const until = markOut('codex', { resetAt: e.resetAt, message: e.message })
      if (!step) throw e
      const next = activeBackend(cfg, step)
      if (!next) throw new AllOutError(step, routeOf(cfg, step).map((x) => ({ backend: x.backend, until: x.out?.until ?? null })))
      noteUsed(root, step, next.backend)
      if (next.backend !== 'codex') recordFallback({ step, root, to: next.backend, reason: `codex hit its limit (resets about ${clock(until)})`, say: () => {} })
      throw new StepLimit(`codex hit its limit (resets about ${clock(until)}), ${step} continues on ${next.backend}\nCODEX FALLBACK: ${step} will run on Claude (${next.backend}), not Codex. Recorded.`)
    }
  }
  let r = await askOnce(user)
  let value
  if (schema) {
    let bad
    try {
      value = jsonOf(r.text)
      bad = schemaProblems(schema, value)
    } catch (e) {
      bad = [e.message]
    }
    if (bad.length) {
      r = await askOnce(`${user}\n\nYour last answer was:\n${r.text}\n\nIt had these problems:\n${bad.slice(0, 20).join('\n')}\nThe material is in the message above, pasted under its file names. Answer again with the whole JSON, filled in from it, fixed.`)
      value = jsonOf(r.text)
      bad = schemaProblems(schema, value)
      if (bad.length) throw new Error(`the answer does not match the schema after one retry: ${bad.slice(0, 6).join('; ')}`)
    }
    for (const mf of pairs(o['model-field'], ':', '--model-field')) {
      const [k, path] = mf
      if (multi && !k) throw new Usage('with named schema parts, --model-field is <part>:<path>')
      setPath(multi ? value[k] : value, path, r.model)
    }
  }
  const write = (f, v) => {
    const p = resolve(cwd, f)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, typeof v === 'string' ? `${v.trimEnd()}\n` : `${JSON.stringify(v, null, 2)}\n`)
    return relative(cwd, p) || p
  }
  if (step) noteUsed(root, step, 'codex', r.model)
  if (!outs.length) out(schema ? JSON.stringify(value, null, 2) : r.text)
  else {
    const written = outs.map(([k, f]) => {
      if (multi && !(k in value)) throw new Usage(`no part ${k} in the answer`)
      const rel = write(f, multi ? value[k] : schema ? value : r.text)
      writeStamp(resolve(cwd, f), { engine: 'codex', model: r.model, promptHash: promptHash(system, user) })
      return rel
    })
    out(`codex (${r.model}): wrote ${written.join(', ')}`)
  }
  return { model: r.model, value, text: r.text }
}

/** True when dir is a linked worktree: its git dir is not the common one. */
export function linkedWorktree(dir) {
  try {
    const g = (a) => resolve(dir, execFileSync('git', ['-C', dir, 'rev-parse', a], { encoding: 'utf8' }).trim())
    return g('--git-dir') !== g('--git-common-dir')
  } catch {
    return false
  }
}

/**
 * The git folders a task that may commit must write: the common git dir of the worktree (it holds the worktree's own git
 * dir, the index.lock and the refs), and the foundation repo's when that is another repo. Only existing folders.
 */
export function gitWriteDirs(dir, { foundation = FOUNDATION_ROOT } = {}) {
  const common = (d) => {
    try { return resolve(d, execFileSync('git', ['-C', d, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()) } catch { return null }
  }
  return [...new Set([common(dir), common(foundation)].filter((d) => d && existsSync(d)))]
}

export const TASK_TAIL_COMMIT = 'Work only inside this worktree. Run the related tests. You may commit on this worktree\'s branch with a plain message (no attribution lines); never push or merge. End with a report under 10 lines in plain short sentences, no em-dashes: what changed (files), the commit hashes, the tests run and their results, what is not done.'

export const TASK_TAIL = 'Work only inside this worktree. Run the related tests. Do not commit, push or merge. End with a report under 10 lines in plain short sentences, no em-dashes: what changed (files), the tests run and their results, what is not done.'

export async function task(argv, { out = console.log } = {}) {
  const o = parseArgs(argv)
  const text = o._.join(' ').trim()
  if (!o.dir || !text) throw new Usage('yt codex task --dir <worktree> "<task>"')
  const dir = resolve(o.dir)
  if (!existsSync(dir)) throw new Usage(`no folder ${o.dir}`)
  if (!linkedWorktree(dir)) throw new Usage(`${o.dir} is not a linked git worktree: yt codex task runs only in one (git worktree add ...), never in a main checkout`)
  const { config: cfg } = config(dir)
  const commit = o.flags.has('commit')
  const r = await runCodex({
    args: taskArgs({ dir, model: o.model ?? cfg.codex?.model ?? null, effort: o.effort ?? cfg.codex?.effort ?? null, addDirs: commit ? gitWriteDirs(dir) : [] }),
    user: `${text}\n\n${commit ? TASK_TAIL_COMMIT : TASK_TAIL}`, cwd: dir, tools: true, timeoutMs: Number(o['timeout-min'] ?? 60) * 60_000,
  })
  let changed = ''
  try {
    changed = execFileSync('git', ['-C', dir, 'status', '--short'], { encoding: 'utf8' }).trimEnd()
  } catch {
    /* not a repo any more */
  }
  out(r.text || '(no report)')
  out(`files changed: ${changed ? `\n${changed}` : 'none'}`)
  out(`codex ${r.model ?? ''} session ${r.threadId ?? 'unknown'}${r.threadId ? ` (codex exec resume ${r.threadId} "<more>" to go on)` : ''}`.replace('  ', ' '))
  return r
}

export async function status(argv, { out = console.log } = {}) {
  const o = parseArgs(argv)
  const info = codexVersion(codexBin(), { fresh: true })
  out(`codex binary: ${info.path}, ${info.version ? info.version.join('.') : `version unknown (${info.text || 'no output'})`}; default model ${DEFAULT_MODEL} at ${DEFAULT_EFFORT}`)
  const problem = versionProblem(info)
  if (problem) throw new Error(problem)
  if (o.flags.has('refresh')) {
    const r = await codexAsk({ system: 'Reply with the single word ok.', user: 'ok?', effort: 'low', timeoutMs: 120_000 })
    if (r.rateLimits) return limitLines({ rateLimits: r.rateLimits, at: new Date().toISOString() }).forEach((l) => out(l))
  }
  for (const l of limitLines(newestLimits(codexHome()))) out(l)
}

export function route(argv, { cwd = process.cwd(), out = console.log } = {}) {
  const o = parseArgs(argv)
  const { root, config: cfg } = config(cwd)
  if (!o._[0]) return showModels({ root, config: cfg, out })
  const step = o._[0]
  const now = activeBackend(cfg, step)
  if (!now) throw new AllOutError(step, routeOf(cfg, step).map((x) => ({ backend: x.backend, until: x.out?.until ?? null })))
  out(now.backend)
}

async function main(argv) {
  const [sub, ...rest] = argv
  try {
    if (sub === 'ask') await ask(rest)
    else if (sub === 'task') await task(rest)
    else if (sub === 'status') await status(rest)
    else if (sub === 'route') route(rest)
    else throw new Usage(USAGE)
  } catch (e) {
    if (e instanceof Usage) {
      console.error(e.message === USAGE ? USAGE : `yt codex: ${e.message}\n${USAGE}`)
      process.exit(2)
    }
    console.error(e instanceof StepLimit ? e.message : `yt codex: ${e.message}`)
    process.exit(e instanceof CodexLimitError || e instanceof AllOutError || e instanceof StepLimit ? LIMIT_EXIT : 1)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
