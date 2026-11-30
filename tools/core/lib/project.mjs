// Finds the video folder (the nearest video.json) and loads its config on top of
// the foundation defaults.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { FOUNDATION_ROOT } from './foundation.mjs'
import { validate, validateIssues } from './validate.mjs'
import { ChannelError, DEFAULT_CHANNEL, channelId, loadChannelLayer } from './channel.mjs'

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

// emptyClears: an empty object under a key of the top layer replaces the object below it instead of leaving it as it was.
// Only a channel layer uses it, so a channel can say "this table is empty" (the story channel's hook families).
export function deepMerge(base, over, { emptyClears = false } = {}) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) {
    out[k] = emptyClears && isPlainObject(v) && isPlainObject(base[k]) && Object.keys(v).length === 0 ? v : deepMerge(base[k], v, { emptyClears })
  }
  return out
}

function readDefaults() {
  return widenCapture(JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8')))
}

function expandPaths(config, home) {
  const channel = config.channel
    ? { ...config.channel, paths: Object.fromEntries(Object.entries(config.channel.paths ?? {}).map(([k, v]) => [k, expandHome(v, home)])) }
    : config.channel
  const paths = { ...config.paths }
  if (paths.outputBase) paths.outputBase = expandHome(paths.outputBase, home)
  if (paths.cacheDir) paths.cacheDir = expandHome(paths.cacheDir, home)
  if (paths.output) paths.output = expandHome(paths.output, home)
  else if (paths.outputBase && config.slug) paths.output = join(paths.outputBase, config.slug)
  // A relative scout root is inside the foundation (the default is its scout/ folder).
  const scout = config.scout
    ? { ...config.scout, root: resolve(FOUNDATION_ROOT, expandHome(config.scout.root, home)) }
    : config.scout
  return { ...config, paths, scout, channel }
}

function badRegexIssues(config) {
  const out = []
  for (const key of ['denyCommands', 'askCommands', 'heavyCommands']) {
    for (const [i, p] of (Array.isArray(config.guard?.[key]) ? config.guard[key] : []).entries()) {
      try { new RegExp(p) } catch (e) { out.push({ path: `/guard/${key}/${i}`, message: `/guard/${key}/${i} is not a valid pattern: ${e.message}` }) }
    }
  }
  const hook = [...(Array.isArray(config.hook?.methodPatterns) ? config.hook.methodPatterns : []).map((p, i) => [`/hook/methodPatterns/${i}`, p])]
  if (typeof config.hook?.aiHeadline?.pattern === 'string') hook.push(['/hook/aiHeadline/pattern', config.hook.aiHeadline.pattern])
  for (const [name, scene] of Object.entries(config.recording?.scenes && typeof config.recording.scenes === 'object' ? config.recording.scenes : {})) {
    if (typeof scene?.window === 'string') hook.push([`/recording/scenes/${name}/window`, scene.window])
  }
  for (const [where, p] of hook) {
    try { new RegExp(p, 'i') } catch (e) { out.push({ path: where, message: `${where} is not a valid pattern: ${e.message}` }) }
  }
  return out
}

const badRegexes = config => badRegexIssues(config).map(i => i.message)

/** Removes the value a JSON pointer names. An array element takes its whole list with it (dropping one would shift the others). Returns the pointer that went, or null. */
function dropPointer(obj, path) {
  const segs = path.split('/').slice(1).map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'))
  while (segs.length && /^\d+$/.test(segs[segs.length - 1])) segs.pop()
  if (!segs.length) return null
  let at = obj
  for (const s of segs.slice(0, -1)) {
    if (!at || typeof at !== 'object' || !(s in at)) return null
    at = at[s]
  }
  const last = segs[segs.length - 1]
  if (!at || typeof at !== 'object' || !(last in at)) return null
  delete at[last]
  return '/' + segs.map(s => s.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')
}

/**
 * failSoft: drops each key that fails the schema or holds a bad pattern, and keeps the rest. Each drop is named in `errors`
 * with its path and the reason. A missing required key is reported and left (nothing to drop). Problems with no key to
 * drop (the file itself is the wrong type) come back as `stuck`, and the caller falls back to the defaults.
 */
function dropBadKeys(local, file) {
  const errors = []
  const dropped = new Set()
  const reported = new Set()
  for (let pass = 0; pass < 20; pass++) {
    const issues = [
      ...validateIssues('video', local),
      ...(local && typeof local === 'object' && !Array.isArray(local) ? badRegexIssues(local) : []),
    ]
    if (!issues.length) break
    let progress = false
    for (const i of issues) {
      const msg = i.message.replace(/^video\.json: /, `${file}: `)
      if (i.key) {
        if (!reported.has(msg)) { reported.add(msg); errors.push(msg) }
        continue
      }
      const gone = local && typeof local === 'object' ? dropPointer(local, i.path) : null
      // nothing to drop: an earlier problem of this pass took the key already (two bad patterns in one list), or the file
      // itself is wrong. What is still bad after the last pass decides.
      if (!gone) { if (!reported.has(msg)) { reported.add(msg); errors.push(msg) } continue }
      progress = true
      if (!dropped.has(gone)) { dropped.add(gone); errors.push(`${msg} (dropped ${gone})`) }
    }
    if (!progress) break
  }
  const left = [...validateIssues('video', local).filter(i => !i.key), ...(local && typeof local === 'object' && !Array.isArray(local) ? badRegexIssues(local) : [])]
  return { errors, stuck: left.length > 0, value: local }
}

/** A video.json that is not valid JSON or fails the schema. `errors` lists each problem with the file's path. */
export class ConfigError extends Error {
  constructor(errors) {
    super(`video.json has ${errors.length === 1 ? 'a problem' : `${errors.length} problems`}, so nothing was run:\n${errors.map(e => `  ${e}`).join('\n')}`)
    this.name = 'ConfigError'
    this.errors = errors
  }
}

// A broken video.json never falls back to the defaults: they hold the real library and output paths, so a command run on them
// would read and write the wrong place. Only a reader that reports the problem itself (yt doctor, the guard hooks) asks for
// lenient, and gets the defaults with the problems listed.
// The defaults carry the default channel block when that layer loads, so a lenient caller sees the same shape as on success.
// If the default channel's own file is broken too, `channel` is null.
function refuse(errors, { defaults, home, lenient, failSoft = false, foundationRoot }) {
  if (!lenient) throw new ConfigError(errors)
  if (failSoft) errors = errors.map(e => `${e} (defaults used)`)
  const r = layerChannel(defaults, DEFAULT_CHANNEL, foundationRoot)
  return { config: expandPaths(r.errors.length ? { ...defaults, channel: null } : r.merged, home), errors }
}

/** Raw folders add up across layers: a later list never drops one from an earlier layer (voice/, casts/, raw/ stay protected). */
function unionRaw(paths, below, own) {
  if (!Array.isArray(own)) return paths
  return { ...paths, raw: [...new Set([...(below ?? []), ...own])] }
}

/** `capture` may be the bare string "build" or "final", short for { mode }. Each layer is widened before the merge, so a channel's "final" and a video's { freeze } combine. */
export function widenCapture(layer) {
  return typeof layer?.capture === 'string' ? { ...layer, capture: { mode: layer.capture } } : layer
}

/** The base config with one channel's layer merged on top and its identity block set. */
function layerChannel(base, id, foundationRoot) {
  const { layer, errors } = loadChannelLayer(id, { foundationRoot })
  if (errors.length) return { errors }
  const { channel, ...sections } = widenCapture(layer)
  const merged = deepMerge(base, sections, { emptyClears: true })
  merged.channel = { id, ...channel }
  merged.paths = unionRaw(merged.paths, base.paths?.raw, sections.paths?.raw)
  return { merged, errors }
}

/**
 * The video's config: config/defaults.json with its video.json merged in, ~ expanded. A video.json that is not JSON or fails
 * the schema is never merged, so a wrong type can't switch a guard off: it throws a ConfigError, or with `lenient` the defaults
 * come back alone with the problems in `errors`. root null: the defaults.
 */
export function loadConfig(root, { home = homedir(), lenient = false, failSoft = false, foundationRoot = FOUNDATION_ROOT } = {}) {
  const defaults = readDefaults()
  if (root === null) {
    const r = layerChannel(defaults, DEFAULT_CHANNEL, foundationRoot)
    if (r.errors.length) return refuse(r.errors, { defaults, home, lenient, failSoft, foundationRoot })
    return { config: expandPaths(r.merged, home), errors: [] }
  }
  const file = join(root, 'video.json')
  let local
  try {
    local = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return refuse([`${file}: not valid JSON: ${e.message}`], { defaults, home, lenient, failSoft, foundationRoot })
  }
  let errors = [
    ...validate('video', local).map(m => m.replace(/^video\.json: /, `${file}: `)),
    ...(local && typeof local === 'object' ? badRegexes(local).map(m => `${file}: ${m}`) : []),
  ]
  if (errors.length && lenient && failSoft) {
    const soft = dropBadKeys(structuredClone(local), file)
    if (soft.stuck) return refuse(errors, { defaults, home, lenient, failSoft, foundationRoot })
    local = soft.value
    errors = soft.errors
  } else if (errors.length) return refuse(errors, { defaults, home, lenient, failSoft, foundationRoot })
  let id
  try {
    id = channelId(local, { foundationRoot })
  } catch (e) {
    if (!(e instanceof ChannelError)) throw e
    return refuse([`${file}: ${e.message}`], { defaults, home, lenient, failSoft, foundationRoot })
  }
  const layered = layerChannel(defaults, id, foundationRoot)
  if (layered.errors.length) return refuse(layered.errors, { defaults, home, lenient, failSoft, foundationRoot })
  // The video's `channel` is the id string, already resolved above: it must not overwrite the channel block.
  const { channel: _id, ...own } = widenCapture(local)
  const merged = deepMerge(layered.merged, own)
  merged.paths = unionRaw(merged.paths, layered.merged.paths?.raw, own.paths?.raw)
  const config = expandPaths(merged, home)
  setConfigRoot(config, root)
  return { config, errors }
}

/**
 * The video folder a config was loaded from, or null. It rides on the config as a hidden field, so the config prints,
 * hashes and compares as before; readCut uses it to read a relative media path against the video folder.
 */
export function configRoot(config) {
  return (config && Object.getOwnPropertyDescriptor(config, 'root')?.value) ?? null
}

/** Puts the hidden video folder on a config (loadConfig, and listConfig for a Short's copy). */
export function setConfigRoot(config, root) {
  if (config && root) Object.defineProperty(config, 'root', { value: root, enumerable: false, configurable: true })
  return config
}

/**
 * One channel's config with no video on top: defaults, then channels/<id>/config.json, ~ expanded. A channel file that
 * fails its check comes back as { config: null, errors }.
 */
export function loadChannelConfig(id, { home = homedir(), foundationRoot = FOUNDATION_ROOT } = {}) {
  const r = layerChannel(readDefaults(), id, foundationRoot)
  if (r.errors.length) return { config: null, errors: r.errors }
  return { config: expandPaths(r.merged, home), errors: [] }
}

/** loadConfig for a command's entry: a ConfigError prints `<tool>: <the problems>` and exits 1; other errors are thrown. */
export function loadConfigOrExit(root, tool, opts) {
  try {
    return loadConfig(root, opts)
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e
    console.error(`${tool}: ${e.message}`)
    process.exit(1)
  }
}
