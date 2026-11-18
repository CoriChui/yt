// Channel profiles: one folder per channel under channels/, each with a config.json that sits between
// config/defaults.json and a video's own video.json. No channel named means the default one.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { FOUNDATION_ROOT } from './foundation.mjs'
import { validate } from './validate.mjs'

export const DEFAULT_CHANNEL = 'agent-devlog'
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/

/** A video names a channel that has no folder under channels/. */
export class ChannelError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ChannelError'
  }
}

/** The channel ids: folders under channels/ that hold a config.json, sorted. */
export function listChannels(foundationRoot = FOUNDATION_ROOT) {
  const dir = join(foundationRoot, 'channels')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(join(dir, e.name, 'config.json')))
    .map(e => e.name)
    .sort()
}

/** The video's channel id: its `channel`, or the default. An id with no channel folder throws a ChannelError naming the known ones. */
export function channelId(video, { foundationRoot = FOUNDATION_ROOT } = {}) {
  const id = video?.channel ?? DEFAULT_CHANNEL
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new ChannelError(`channel ${JSON.stringify(id)} is not a valid channel id (lowercase letters, digits and dashes)`)
  const known = listChannels(foundationRoot)
  if (!known.includes(id)) throw new ChannelError(`channel "${id}" is not a known channel (known: ${known.join(', ') || 'none'})`)
  return id
}

/** One channel's config.json, parsed and schema-checked. Problems come back in `errors`, each starting with the file path. */
export function loadChannelLayer(id, { foundationRoot = FOUNDATION_ROOT } = {}) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return { layer: {}, errors: [`channel ${JSON.stringify(id)} is not a valid channel id (lowercase letters, digits and dashes)`] }
  const file = join(foundationRoot, 'channels', id, 'config.json')
  let layer
  try {
    layer = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { layer: {}, errors: [`${file}: ${e.message}`] }
  }
  const errors = validate('channel', layer).map(m => m.replace(/^channel\.json: /, `${file}: `))
  return { layer: errors.length ? {} : layer, errors }
}

/** True for a folder with no entries or a file of zero bytes. */
function isEmptyPath(p) {
  const st = statSync(p)
  return st.isDirectory() ? readdirSync(p).length === 0 : st.size === 0
}

/**
 * The folder that holds one channel's scout data (scout.db, forecasts.jsonl, pack.md, finder/), or null when it has no
 * db yet. Same rule as the scout's own: <data>/<id>/ when its db exists; for agent-devlog only, the old shared <data>/
 * while that one holds the db. `db` is config.scout.db, relative to the scout root. `legacy` is true for the old folder.
 */
export function scoutDataDir(id, { scoutRoot = join(FOUNDATION_ROOT, 'scout'), db = 'data/scout.db', exists = existsSync } = {}) {
  const file = basename(db)
  const shared = dirname(join(scoutRoot, db))
  const own = join(shared, id)
  if (exists(join(own, file))) return { dir: own, dbPath: join(own, file), legacy: false }
  if (id === DEFAULT_CHANNEL && exists(join(shared, file))) return { dir: shared, dbPath: join(shared, file), legacy: true }
  return null
}

/** scoutDataDir for a loaded config: its channel (default agent-devlog), its scout root and db name. */
export const scoutDataFor = (config, { exists = existsSync } = {}) =>
  scoutDataDir(config.channel?.id ?? DEFAULT_CHANNEL, { scoutRoot: config.scout?.root, db: config.scout?.db, exists })

/** One channel's new data paths and the old shared ones agent-devlog used before channels existed. No file system access. */
export function channelPathSets(config, { foundationRoot = FOUNDATION_ROOT } = {}) {
  const id = config.channel?.id ?? DEFAULT_CHANNEL
  const own = config.channel?.paths ?? {}
  const base = config.paths.outputBase
  const dir = join(foundationRoot, 'channels', id)
  const news = {
    ideas: own.ideas ?? join(base, 'channels', id, 'ideas'),
    brand: own.brand ?? join(base, 'channels', id, 'brand'),
    ledger: own.ledger ?? join(base, 'channels', id, 'packaging-ledger.jsonl'),
    ranks: own.ranks ?? join(base, 'channels', id, 'measure-ranks.jsonl'),
    profile: join(dir, 'profile.md'),
    scoutConfig: join(dir, 'scout'),
    scoutData: join(foundationRoot, 'scout', 'data', id),
  }
  const olds = {
    ideas: join(base, 'ideas'),
    brand: join(base, 'brand'),
    ledger: join(base, 'packaging-ledger.jsonl'),
    ranks: join(base, 'measure-ranks.jsonl'),
    profile: join(foundationRoot, 'scout', 'config', 'channel.md'),
    scoutConfig: join(foundationRoot, 'scout', 'config'),
    scoutData: join(foundationRoot, 'scout', 'data'),
  }
  return { id, news, olds }
}

/**
 * Where one channel keeps its data. A new path wins when it exists and holds something. For agent-devlog only, an old
 * path that exists is used instead (until `yt channel migrate agent-devlog` moves the data). Any other channel never
 * falls back. `legacy` lists the keys that resolved to old paths. Pass `exists`, `isEmpty` and `foundationRoot` in tests.
 */
export function channelPaths(config, { exists = existsSync, isEmpty = isEmptyPath, foundationRoot = FOUNDATION_ROOT } = {}) {
  const { id, news, olds } = channelPathSets(config, { foundationRoot })
  const used = (p) => exists(p) && !isEmpty(p)
  const out = { legacy: [] }
  for (const key of Object.keys(news)) {
    // the scout data folder goes by where the db is, like the scout itself, not by whether the folder holds anything
    const fallback = key === 'scoutData'
      ? !exists(join(news.scoutData, 'scout.db')) && exists(olds.scoutData)
      : !used(news[key]) && exists(olds[key])
    if (id === DEFAULT_CHANNEL && fallback) {
      out[key] = olds[key]
      out.legacy.push(key)
    } else out[key] = news[key]
  }
  return out
}

const warned = new Set()
/** Print "using the old <key> path" to stderr, once per key per run, for the legacy keys of a channelPaths result that the caller uses (all of them when `only` is not given). */
export function warnLegacyPaths(paths, write = (line) => console.error(line), only = null) {
  for (const key of paths.legacy) {
    if (only && !only.includes(key)) continue
    if (warned.has(key)) continue
    warned.add(key)
    write(`using the old ${key} path ${paths[key]}: run yt channel migrate agent-devlog to move it`)
  }
}

/** The channel a ledger row belongs to; rows written before channels existed are agent-devlog's. */
export const rowChannel = (row) => row?.channel ?? DEFAULT_CHANNEL

/**
 * An idea report path recorded in forecasts.jsonl or a video.json (`idea.report`), as it can be opened now. A path that
 * exists stays as it is. For agent-devlog, a path that is gone and sits under the old shared ideas folder maps to the
 * same relative path under the channel's ideas folder when that file exists (`yt channel migrate` moved the folder).
 * Anything else comes back unchanged, so a report that is really missing still reads as missing. Recorded paths are
 * never rewritten; the same rule is currentReportPath in scout/src/idea/config.ts.
 */
export function currentReportPath(recorded, config, { exists = existsSync, foundationRoot = FOUNDATION_ROOT } = {}) {
  if (typeof recorded !== 'string' || !recorded || exists(recorded)) return recorded
  const { id, news, olds } = channelPathSets(config, { foundationRoot })
  if (id !== DEFAULT_CHANNEL) return recorded
  const rel = relative(olds.ideas, recorded)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return recorded
  const moved = join(news.ideas, rel)
  return exists(moved) ? moved : recorded
}
