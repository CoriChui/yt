#!/usr/bin/env node
// yt judge run <step> [--video <folder>] [--model <id>] [--effort <level>]
//   Runs one whole judge step (agents/judge.md) on a backend, so the thinking happens there and not in a The default plan Code agent.
//   It builds the packet the judge agent reads: the rules for the video, yt rules judgment and checklist (all batches), the
//   step's option files, the story principles, the brief and the facts the video really delivers. Then:
//   - codex: `codex exec` non-interactively in workspace-write, in a scratch folder that holds only judge.json and
//     rules.json (the sandbox cannot write anywhere else), so the video folder is never open to it.
//   - default (the runtime's `-p` mode, no tools): the same packet, the answer comes back as one JSON object.
//   The files are checked against schema/judgment.schema.json and schema/rules-check.schema.json, copied to judge/<step>.json
//   and rules/<step>.json, then `yt rules judgment <step> --stamp` runs and the scores are printed.
//   Which backend: the order of config models.judge when set, else balance (the plan furthest behind on its week, see
//   docs/how-to/balance-usage.md). A backend that is out, hits its limit or fails goes to the next one.
//   The packaging step is not run here: its thumbnails need pictures. A rewrite the judge marks is not applied to the
//   option file; the report lists it.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { agentBody, inlineRefs, jsonOf, runCodex, schemaProblems, taskArgs } from '../codex/lib/codex.mjs'
import { LIMIT_EXIT, LimitError, markOut, noteUsed, routeOf } from '../codex/lib/route.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { modelCallFull } from '../voice/lib/model-call.mjs'

const USAGE = 'usage: yt judge run <step> [--video <folder>] [--model <id>] [--effort <level>]'
export const STEPS = ['idea', 'hook', 'style', 'storyboard', 'script', 'music', 'sfx', 'shorts']
class Usage extends Error {}

const yt = (args, cwd) => {
  try {
    return { code: 0, out: execFileSync(process.env.YT_JUDGE_YT || join(FOUNDATION_ROOT, 'bin', 'yt'), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }) }
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/** The files each step's options live in, relative to the video folder (or the output folder for music and sfx). */
const OPTION_FILES = {
  hook: ['hook/candidates.json'],
  script: ['voice-draft.json'],
  music: ['@audio/music-proposal.json'],
  sfx: ['@audio/sfx-proposal.json'],
  shorts: ['shorts/*/cut.json'],
}
const CONTEXT_FILES = ['brief.md', 'hook/pick.json', 'scratchpad.md', 'cut.json', 'moments/moments.json', 'voice-draft.json']

function readIf(file) {
  try {
    return readFileSync(file, 'utf8').trimEnd()
  } catch {
    return null
  }
}
const section = (name, text) => (text == null ? '' : `=== ${name} ===\n${text}\n=== end of ${name} ===\n\n`)

/** The packet text: everything the judge agent reads, as pasted sections. */
export function buildPacket(step, root, config, { run = yt } = {}) {
  let p = ''
  const rules = run(['rules', 'helper', '--voice'], root)
  p += section('rules for this video (yt rules helper --voice)', rules.out)
  p += section(`yt rules judgment ${step}`, run(['rules', 'judgment', step], root).out)
  p += section(`yt rules checklist ${step} --all`, run(['rules', 'checklist', step, '--all'], root).out)
  if (step === 'storyboard') p += section('yt storyboard', run(['storyboard'], root).out)
  if (step === 'style') {
    const list = run(['voice', 'style', 'list'], root).out
    p += section('yt voice style list', list)
    for (const id of [...list.matchAll(/^\s*([a-z0-9][a-z0-9-]+)\b/gim)].map((m) => m[1]).slice(0, 12)) p += section(`yt voice style show ${id}`, run(['voice', 'style', 'show', id], root).out)
  }
  const output = config?.paths?.output ?? null
  for (const f of OPTION_FILES[step] ?? []) {
    if (f.startsWith('@audio/')) p += output ? section(f.slice(7), readIf(join(output, 'audio', f.slice(7)))) : ''
    else if (!f.includes('*')) p += section(f, readIf(join(root, f)))
  }
  const principles = join(FOUNDATION_ROOT, 'skills', 'story-principles')
  p += section('story-principles/SKILL.md', readIf(join(principles, 'SKILL.md')))
  p += section('story-principles/creator-rules.md', readIf(join(principles, 'creator-rules.md')))
  for (const f of CONTEXT_FILES) if (!(OPTION_FILES[step] ?? []).includes(f)) p += section(f, readIf(join(root, f)))
  p += section('AGENTS.md owner notes', readIf(join(root, 'AGENTS.md')))
  return p
}

const MAIN = (step) => `You are the judge of the "${step}" step of one video. Do exactly what the instructions below say, using only the material pasted after them. You cannot read files or run commands: where the instructions say to run a command or read a file, its output is already pasted under that name. Where they say to write judge/${step}.json and rules/${step}.json, produce those two JSON documents. Where they say to rewrite an option in its file, do not: set verdict "rewritten" with rewrite.from (the old words) and rewrite.why (the rule, and the new words in full). Do not run yt rules judgment --stamp or yt rules check. Never pick, never ask anything.`

const SCHEMA_NOTE = (js, rs) => `The judge document must match this JSON Schema:\n${JSON.stringify(js)}\n\nThe rules document must match this JSON Schema:\n${JSON.stringify(rs)}`

/** The prompt for the Codex run: it writes judge.json and rules.json in its working folder. */
export function codexPrompt(step, packet, js, rs) {
  return `${MAIN(step)}\n\nYour working folder is empty. Write the two documents there as judge.json and rules.json (valid JSON, nothing else in them) and write nothing anywhere else. Finish with one line.\n\n${SCHEMA_NOTE(js, rs)}\n\n=== instructions (agents/judge.md) ===\n${agentBody(readFileSync(join(FOUNDATION_ROOT, 'agents', 'judge.md'), 'utf8'))}\n=== end of instructions ===\n\n${packet}`
}

/** The system and user text for the The default plan run: it answers with {"judge": ..., "rules": ...}. */
export function defaultPrompt(step, packet, js, rs) {
  return {
    system: `${MAIN(step)}\n\nAnswer with one JSON object and nothing else: {"judge": <the judge document>, "rules": <the rules document>}.\n\n${SCHEMA_NOTE(js, rs)}\n\n=== instructions (agents/judge.md) ===\n${agentBody(readFileSync(join(FOUNDATION_ROOT, 'agents', 'judge.md'), 'utf8'))}`,
    user: packet,
  }
}

const schemas = () => {
  const load = (n) => inlineRefs(JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', n), 'utf8')))
  return { js: load('judgment.schema.json'), rs: load('rules-check.schema.json') }
}

/** Runs one backend. Resolves { judge, rules, model }. Throws LimitError on a usage limit. */
async function runBackend(spec, { step, packet, js, rs, cwd, effort, model, timeoutMs }) {
  if (spec.backend === 'codex') {
    const stage = mkdtempSync(join(tmpdir(), 'yt-judge-'))
    try {
      const r = await runCodex({ args: taskArgs({ dir: stage, model: model ?? spec.model ?? null, effort: effort ?? spec.effort ?? null }), user: codexPrompt(step, packet, js, rs), cwd: stage, tools: true, timeoutMs })
      const read = (n) => {
        const f = join(stage, n)
        if (!existsSync(f)) throw new Error(`codex did not write ${n}`)
        return jsonOf(readFileSync(f, 'utf8'))
      }
      return { judge: read('judge.json'), rules: read('rules.json'), model: r.model ?? null }
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  }
  const { system, user } = defaultPrompt(step, packet, js, rs)
  const r = await modelCallFull({ backend: 'default', model: model ?? 'opus', effort: effort ?? 'medium', system, user, timeoutMs })
  const both = jsonOf(r.text)
  return { judge: both.judge, rules: both.rules, model: r.model ?? model ?? 'opus' }
}

const problems = (a, js, rs) => [...schemaProblems(js, a.judge).map((x) => `judge: ${x}`), ...schemaProblems(rs, a.rules).map((x) => `rules: ${x}`)]

/** The whole run. Returns { code, backend, lines }. */
export async function run(step, { cwd = process.cwd(), video = null, model = null, effort = null, say = console.error, out = console.log, timeoutMs } = {}) {
  if (!STEPS.includes(step)) {
    if (step === 'packaging') throw new Usage('packaging is judged by the judge agent: its thumbnails need pictures, and Codex gets none here')
    throw new Usage(`no step ${step}: ${STEPS.join(', ')}`)
  }
  const root = video ? resolve(cwd, video) : resolveProjectRoot({ cwd, env: process.env })
  if (!root || !existsSync(join(root, 'video.json'))) throw new Usage('run in a video folder (video.json), or give --video <folder>')
  let config
  try {
    config = loadConfig(root, { lenient: true }).config
  } catch {
    config = loadConfig(null).config
  }
  // judge follows the step's own order when the video sets one, else balance
  const cfg = config?.models?.judge ? config : { ...config, models: { ...(config.models ?? {}), judge: 'balance' } }
  const order = routeOf(cfg, 'judge')
  const { js, rs } = schemas()
  const packet = buildPacket(step, root, config)
  const tried = []
  for (const spec of order) {
    if (spec.out) {
      say(`${spec.backend === 'codex' ? 'codex' : 'default'} is out of its limit, trying the next`)
      continue
    }
    const name = spec.backend === 'codex' ? 'codex' : 'default'
    say(`judging ${step} on ${name}`)
    try {
      const a = await runBackend(spec, { step, packet, js, rs, cwd: root, effort, model, timeoutMs })
      const bad = problems(a, js, rs)
      if (bad.length) throw new Error(`the answer does not match its schema: ${bad.slice(0, 3).join('; ')}`)
      a.judge.step = step
      a.judge.judge = { model: a.model ?? name, at: new Date().toISOString(), ...(a.judge.judge ?? {}), ...(a.model ? { model: a.model } : {}) }
      mkdirSync(join(root, 'judge'), { recursive: true })
      mkdirSync(join(root, 'rules'), { recursive: true })
      writeFileSync(join(root, 'judge', `${step}.json`), `${JSON.stringify(a.judge, null, 2)}\n`)
      writeFileSync(join(root, 'rules', `${step}.json`), `${JSON.stringify(a.rules, null, 2)}\n`)
      noteUsed(root, 'judge', spec.backend, a.model ?? null)
      const lines = [`judged ${step} on ${name}${a.model ? ` (${a.model})` : ''}`]
      const stamp = yt(['rules', 'judgment', step, '--stamp'], root)
      const check = yt(['rules', 'check', step, join('rules', `${step}.json`)], root)
      lines.push(stamp.out.trimEnd(), check.out.trimEnd())
      const rewrites = (a.judge.options ?? []).filter((o) => o.verdict === 'rewritten')
      for (const o of rewrites) lines.push(`rewrite to put in the option file by hand: ${o.id}: "${o.rewrite?.from ?? ''}" (${o.rewrite?.why ?? ''})`)
      const summary = yt(['rules', 'summary', step], root)
      lines.push(summary.out.trimEnd())
      for (const l of lines.filter(Boolean)) out(l)
      return { code: stamp.code || check.code ? 1 : 0, backend: spec.backend, lines }
    } catch (e) {
      if (e instanceof LimitError) {
        markOut(spec.backend === 'codex' ? 'codex' : 'default', { resetAt: e.resetAt, message: e.message })
        say(`${name} hit its limit, trying the next`)
      } else say(`${name} failed: ${String(e.message).slice(0, 200)}${order.some((s) => s !== spec && !s.out) ? ', trying the next' : ''}`)
      tried.push(name)
    }
  }
  throw new Error(`no backend judged ${step} (tried: ${tried.join(', ') || 'none, all out'}). yt models status shows the plans.`)
}

export async function main(argv, o = {}) {
  const [sub, step, ...rest] = argv
  if (sub !== 'run' || !step) throw new Usage(USAGE)
  const flag = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : null)
  return run(step, { ...o, video: flag('--video'), model: flag('--model'), effort: flag('--effort') })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((r) => process.exit(r.code), (e) => {
    console.error(e instanceof Usage ? (e.message === USAGE ? USAGE : `yt judge: ${e.message}\n${USAGE}`) : `yt judge: ${e.message}`)
    process.exit(e instanceof Usage ? 2 : e instanceof LimitError ? LIMIT_EXIT : 1)
  })
}
