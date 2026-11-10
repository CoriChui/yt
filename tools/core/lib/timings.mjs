// One place that writes timings.jsonl (one JSON line per run: a build or a motion render) and the side
// file a step uses to hand its sub-timings to the build that started it. The file lives in the video's
// <output>/build folder; YT_TIMINGS_DIR moves it.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { FOUNDATION_ROOT } from './foundation.mjs'

export const timingsDir = (config, env = process.env) =>
  env.YT_TIMINGS_DIR || path.join(config.paths.output ?? config.paths.outputBase, 'build')
export const timingsFile = (config, env = process.env) => path.join(timingsDir(config, env), 'timings.jsonl')

let gitCache = null
/** The commit of the foundation tools ("abc1234", "+dirty" when tools/ has uncommitted changes), or null outside a repo. */
export function toolsCommit(env = process.env) {
  if (env.YT_TOOLS_COMMIT) return env.YT_TOOLS_COMMIT
  if (gitCache !== null) return gitCache || null
  const h = spawnSync('git', ['-C', FOUNDATION_ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })
  if (h.status !== 0) { gitCache = ''; return null }
  const d = spawnSync('git', ['-C', FOUNDATION_ROOT, 'status', '--porcelain', '--', 'tools'], { encoding: 'utf8' })
  gitCache = h.stdout.trim() + (d.stdout.trim() ? '+dirty' : '')
  env.YT_TOOLS_COMMIT = gitCache // children reuse it
  return gitCache
}

/** The --why text of this run (`--why "owner note: zooms"`), or YT_WHY from the process that started it. */
export function whyOf(argv = process.argv, env = process.env) {
  const k = argv.indexOf('--why')
  if (k > 0 && argv[k + 1]) env.YT_WHY = argv[k + 1]
  return env.YT_WHY || null
}

/** Appends one line (kind, plus the time, the reason and the tools commit). Never throws: a log must not fail a build. */
export function logRun(kind, data, file, env = process.env) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const line = { at: data.at ?? new Date().toISOString(), kind, ...data, why: whyOf(['node'], env) ?? undefined, tools: toolsCommit(env) ?? undefined }
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`)
  } catch { /* a log must not fail a build */ }
}

/** The side file a step writes its sub-timings to (set by the build that runs it), or null. */
export const stepStatsFile = (env = process.env) => env.YT_STEP_STATS || null

export function writeStepStats(data, env = process.env) {
  const f = stepStatsFile(env)
  if (!f) return
  try {
    const old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
    fs.writeFileSync(f, JSON.stringify({ ...old, ...data }))
  } catch { /* ignore */ }
}

export function readStepStats(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null }
}

/**
 * What a motion render run did. A build that started the run gets it through the side file (it lands in the
 * build's line); a run by hand is its own "motion" line. A run that rendered or kept no shot is not logged.
 */
export function recordMotionRun(detail, { config, at, env = process.env }) {
  if (!detail.shots?.length) return
  if (stepStatsFile(env)) writeStepStats({ motion: detail }, env)
  else logRun('motion', { at, ...detail }, timingsFile(config, env), env)
}

/** How many error flags each QA rule raised: { rule: count }. */
export function errorsByRule(flags) {
  const out = {}
  for (const f of flags) if (f.severity === 'error') out[f.rule] = (out[f.rule] ?? 0) + 1
  return out
}
