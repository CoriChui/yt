// Channel profiles: one folder per channel under channels/, each with a config.json that sits between
// config/defaults.json and a video's own video.json. No channel named means the default one.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
