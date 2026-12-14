// Who made a text-work output: a stamp { engine, model, at, promptHash } beside the file, in <dir>/.codex/<name>.json.
// `yt codex ask --out` writes it for every file it makes. A file with no Codex stamp was not made by Codex through yt.
// The gate (codexProblems) warns about that, and stops when the video's role says codex and the build is a final.
// `--allow-claude --why "<reason>"` writes an engine "claude" stamp with the reason, which counts as a recorded choice.
// A fallback to Claude is recorded in codex-fallbacks.jsonl next to the models state file.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { orderFor } from './route.mjs'
import { statePath } from './state.mjs'

export const promptHash = (...parts) => createHash('sha256').update(parts.map((p) => String(p ?? '')).join('\n--\n')).digest('hex').slice(0, 16)

/** Where the stamp of a file lives. */
export const stampFile = (file) => join(dirname(file), '.codex', `${basename(file)}.json`)

export function writeStamp(file, stamp, now = new Date()) {
  const f = stampFile(file)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, `${JSON.stringify({ at: now.toISOString(), ...stamp }, null, 2)}\n`)
  return f
}

export function readStamp(file) {
  try {
    return JSON.parse(readFileSync(stampFile(file), 'utf8'))
  } catch {
    return null
  }
}

/** True when the step's first backend in this video's config is Codex (the role says codex). */
export const roleSaysCodex = (config, step) => orderFor(config, step, { file: '/nonexistent' })[0]?.backend === 'codex'

/**
 * Checks one file made by a role. Returns { warn, stop } as lists of lines. A Codex stamp or a recorded Claude escape passes.
 * stop only when the role says codex and `final` is true; otherwise the same line is a warning.
 */
export function codexProblems({ file, rel = file, config, role, final = false }) {
  const s = readStamp(file)
  if (s?.engine === 'codex') return { warn: [], stop: [] }
  if (s?.engine === 'claude' && s.allowed && s.why) return { warn: [], stop: [] }
  const line = `${rel} has no Codex stamp (not made by yt codex ask): do the ${role} work with yt codex ask --out, or record the choice with --allow-claude --why "<reason>"`
  return roleSaysCodex(config, role) && final ? { warn: [], stop: [line] } : { warn: [line], stop: [] }
}

/** The files a rules step's text work leaves, and the role that makes them. */
export const STEP_FILES = (step) => {
  if (step === 'build') return [{ rel: 'rules/build.json', role: 'critic' }]
  if (step === 'data') return [{ rel: 'flow/data-check.json', role: 'beatChecker' }]
  return [{ rel: `judge/${step}.json`, role: 'judge' }]
}

export const isFinal = (env = process.env) => env.YT_FINAL === '1'

/** { warn, stop } for the files of some rules steps that exist. A missing file is somebody else's problem. */
export function stepsCodexProblems({ root, config, steps, final = isFinal() }) {
  const out = { warn: [], stop: [] }
  for (const step of new Set(steps)) for (const { rel, role } of STEP_FILES(step)) {
    const file = join(root, rel)
    if (!existsSync(file)) continue
    const r = codexProblems({ file, rel, config, role, final })
    out.warn.push(...r.warn)
    out.stop.push(...r.stop)
  }
  return out
}

export const fallbackLog = (stateFile = statePath()) => join(dirname(stateFile), 'codex-fallbacks.jsonl')

/** The loud line for a step that ran on Claude when its order had Codex first. Also appended to the log. Returns the line. */
export function recordFallback({ step, root = null, to = 'default', reason, say = (l) => console.error(l), stateFile = statePath(), now = new Date() }) {
  const log = fallbackLog(stateFile)
  try {
    mkdirSync(dirname(log), { recursive: true })
    appendFileSync(log, `${JSON.stringify({ at: now.toISOString(), step, root, from: 'codex', to, reason: String(reason).slice(0, 300) })}\n`)
  } catch { /* the loud line still prints */ }
  const line = `CODEX FALLBACK: ${step} runs on Claude (${to}), not Codex. Reason: ${reason}. Recorded in ${log}`
  say(line)
  return line
}
