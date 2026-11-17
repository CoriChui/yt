// Where a pitch and its idea forecasts come from: the channel's own scout data folder. The rule itself is scoutDataDir
// in core/lib/channel.mjs, the scout's own rule: scout/data/<id>/ when it holds the db; the old shared scout/data/ only
// for agent-devlog.
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { DEFAULT_CHANNEL, scoutDataDir } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

/** { dbPath, forecastsPath } for one channel. Throws an Error naming the channel and the expected db path when there is none. `db` is config.scout.db. */
export function pitchSource(id, { foundationRoot = FOUNDATION_ROOT, scoutRoot = join(foundationRoot, 'scout'), db = 'data/scout.db', exists = existsSync } = {}) {
  const found = scoutDataDir(id, { scoutRoot, db, exists })
  if (!found) throw new Error(`channel ${id} has no scout database yet: expected ${join(dirname(join(scoutRoot, db)), id, basename(db))}`)
  return { dbPath: found.dbPath, forecastsPath: join(found.dir, 'forecasts.jsonl') }
}

/**
 * pitchSource for a loaded config: `id` defaults to its channel, the scout root and db name come from config.scout.
 * With `fixture` a fixture file stands in for the db, so a channel with no scout data yet gives nulls instead of throwing.
 */
export function configSource(config, { id = config.channel?.id ?? DEFAULT_CHANNEL, fixture = false, exists = existsSync } = {}) {
  const opts = { scoutRoot: config.scout.root, db: config.scout.db, exists }
  if (!fixture) return pitchSource(id, opts)
  const found = scoutDataDir(id, opts)
  return found ? { dbPath: found.dbPath, forecastsPath: join(found.dir, 'forecasts.jsonl') } : { dbPath: null, forecastsPath: null }
}
