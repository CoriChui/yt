// Where a new video's pitch and idea forecasts come from: the chosen channel's own scout data folder. Same rule as the
// scout: scout/data/<id>/ when it holds the db; the old shared scout/data/ only for agent-devlog.
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { DEFAULT_CHANNEL } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

/** { dbPath, forecastsPath } for one channel. Throws an Error naming the channel and the expected db path when there is none. `db` is config.scout.db. */
export function pitchSource(id, { foundationRoot = FOUNDATION_ROOT, db = 'data/scout.db', exists = existsSync } = {}) {
  const file = basename(db)
  const own = join(foundationRoot, 'scout', 'data', id)
  const legacy = join(foundationRoot, 'scout', 'data')
  const dir = exists(join(own, file)) ? own : id === DEFAULT_CHANNEL && exists(join(legacy, file)) ? legacy : null
  if (!dir) throw new Error(`channel ${id} has no scout database yet: expected ${join(own, file)}`)
  return { dbPath: join(dir, file), forecastsPath: join(dir, 'forecasts.jsonl') }
}
