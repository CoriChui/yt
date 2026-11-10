// Finds the video folder (the nearest video.json) and loads its config on top of
// the foundation defaults.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { FOUNDATION_ROOT } from './foundation.mjs'
import { validate } from './validate.mjs'

export function findProjectRoot(startDir) {
  let dir = resolve(startDir)
  for (;;) {
    if (existsSync(join(dir, 'video.json'))) return dir
    const up = dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

export function resolveProjectRoot({ cwd, env }) {
  if (env.YT_PROJECT) {
    const root = resolve(env.YT_PROJECT)
    if (!existsSync(join(root, 'video.json'))) throw new Error(`YT_PROJECT is ${root}, but there is no video.json there`)
    return root
  }
  return findProjectRoot(cwd)
}

export function expandHome(p, home = homedir()) {
  if (p === '~') return home
  return p.startsWith('~/') ? join(home, p.slice(2)) : p
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function deepMerge(base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) out[k] = deepMerge(base[k], v)
  return out
}

function readDefaults() {
  return JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
}

function expandPaths(config, home) {
  const paths = { ...config.paths }
  if (paths.outputBase) paths.outputBase = expandHome(paths.outputBase, home)
  if (paths.cacheDir) paths.cacheDir = expandHome(paths.cacheDir, home)
  if (paths.output) paths.output = expandHome(paths.output, home)
  else if (paths.outputBase && config.slug) paths.output = join(paths.outputBase, config.slug)
  // A relative scout root is inside the foundation (the default is its scout/ folder).
  const scout = config.scout
    ? { ...config.scout, root: resolve(FOUNDATION_ROOT, expandHome(config.scout.root, home)) }
    : config.scout
  return { ...config, paths, scout }
}

function badRegexes(config) {
  const out = []
  for (const key of ['denyCommands', 'askCommands', 'heavyCommands']) {
    for (const [i, p] of (config.guard?.[key] ?? []).entries()) {
      try { new RegExp(p) } catch (e) { out.push(`/guard/${key}/${i} is not a valid pattern: ${e.message}`) }
    }
  }
  const hook = [...(config.hook?.methodPatterns ?? []).map((p, i) => [`/hook/methodPatterns/${i}`, p])]
  if (typeof config.hook?.aiHeadline?.pattern === 'string') hook.push(['/hook/aiHeadline/pattern', config.hook.aiHeadline.pattern])
  for (const [name, scene] of Object.entries(config.recording?.scenes ?? {})) {
    if (typeof scene?.window === 'string') hook.push([`/recording/scenes/${name}/window`, scene.window])
  }
  for (const [where, p] of hook) {
    try { new RegExp(p, 'i') } catch (e) { out.push(`${where} is not a valid pattern: ${e.message}`) }
  }
  return out
}

// An invalid video.json is never merged: the defaults are used alone, so a wrong
// type can't switch a guard off, and the errors say what to fix.
export function loadConfig(root, { home = homedir() } = {}) {
  const defaults = readDefaults()
  if (root === null) return { config: expandPaths(defaults, home), errors: [] }
  const file = join(root, 'video.json')
  let local
  try {
    local = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { config: expandPaths(defaults, home), errors: [`${file}: ${e.message}`] }
  }
  const errors = [
    ...validate('video', local).map(m => m.replace(/^video\.json: /, `${file}: `)),
    ...(local && typeof local === 'object' ? badRegexes(local).map(m => `${file}: ${m}`) : []),
  ]
  if (errors.length) return { config: expandPaths(defaults, home), errors }
  const merged = deepMerge(defaults, local)
  // Raw folders add to the defaults: a video's own list never drops voice/, casts/ or raw/ from protection.
  if (Array.isArray(local.paths?.raw)) merged.paths = { ...merged.paths, raw: [...new Set([...(defaults.paths?.raw ?? []), ...local.paths.raw])] }
  return { config: expandPaths(merged, home), errors }
}
