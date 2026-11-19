// yt cut prune-resolve [--keep N] [--apply]
// Drops old rough-cut timelines from the video's Resolve project, and the Media Pool clips only they used.
// Dry run unless --apply. It reads Resolve first (resolve/prune.lua, mode inventory), plans in JS
// (lib/prune.mjs), prints the plan, and with --apply runs the same Lua again to delete exactly the
// timelines and clips the plan named. Clips under paths.raw are never dropped. Files on disk are never deleted.
import fs from 'node:fs'
import path from 'node:path'

import { machine } from './lib/resolve-click.mjs'
import { formatPlan, parseInventory, planPrune, DEFAULT_PATTERN } from './lib/prune.mjs'
import { installMenuScript, realDeps, runTask } from './lib/resolve-task.mjs'

/** Parse the flags. Returns { keep, apply }; throws on a bad value. */
export function parseArgs(args, dflt) {
  const i = args.indexOf('--keep')
  const keep = i >= 0 ? Number(args[i + 1]) : dflt
  if (!Number.isInteger(keep) || keep < 1) throw new Error('--keep must be a whole number, 1 or more')
  return { keep, apply: args.includes('--apply') }
}

/** The video's Shorts: the folders under <root>/shorts/ that hold a cut.json. */
export function shortNamesOf(root) {
  const dir = path.join(root ?? '', 'shorts')
  if (!root || !fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'cut.json'))).map((e) => e.name)
}

/** The long cut's name (cut.json in the video folder), or null: a Short's timelines are named after it. */
export function longNameOf(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'cut.json'), 'utf8')).name || null } catch { return null }
}

/** deps and install are injectable so the flow can be tested without Resolve. */
export async function main(args, { root, config, deps = null, install = installMenuScript, log = console.log }) {
  const prune = config.resolve.prune ?? {}
  const { keep, apply } = parseArgs(args, prune.keepNewest ?? 3)
  const project = config.resolve.project ?? config.slug
  const report = path.join(config.paths.outputBase, 'prune-report.txt')
  const d = deps ?? realDeps(machine, report)
  if (!deps) install(config) // so the menu script knows to run a waiting task file
  const run = (spec) => runTask({ task: 'prune', luaFile: 'prune.lua', spec: { ...spec, project, createProject: config.resolve.createProject === true, report }, config }, d)

  const first = await run({ mode: 'inventory' })
  if (!first.ok) { log(`yt cut: prune-resolve: ${first.why}`); return 1 }
  const inv = parseInventory(first.text)
  const plan = planPrune(inv, { keepNewest: keep, pattern: prune.pattern ?? DEFAULT_PATTERN, rawDirs: config.paths.raw, root, project, longName: longNameOf(root), shortNames: shortNamesOf(root) })
  log(`prune-resolve (${apply ? 'APPLY' : 'dry run'}) on project ${inv.project ?? project}`)
  for (const l of formatPlan(plan, { apply })) log(l)
  if (plan.problems.length) return 1
  if (!apply) return 0
  if (!plan.drop.length && !plan.dropClips.length) { log('  Nothing to delete.'); return 0 }
  const second = await run({ mode: 'apply', timelines: plan.drop.map((t) => t.uid), clips: plan.dropClips.map((c) => c.uid) })
  if (!second.ok) { log(`yt cut: prune-resolve: ${second.why}`); return 1 }
  const after = second.text.trim().split('\n')
  for (const l of after) if (/^(deleted_|applied|error)/.test(l)) log(`  ${l}`)
  return after.some((l) => l.startsWith('error=')) ? 1 : 0
}
