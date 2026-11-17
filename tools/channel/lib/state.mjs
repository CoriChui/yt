// What yt channel reports about one channel: its name, whether its YouTube sign-in is in the Keychain with its own channel id set, whether its own
// channel id is set, whether it has data, and which of its paths are still the old ones. Everything outside is injected.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { DEFAULT_CHANNEL, channelPaths } from '../../core/lib/channel.mjs'
import { keychainHas } from '../../core/lib/keychain.mjs'
import { ITEMS } from '../../youtube/lib/client.mjs'

const OWN_ID_LINE = /^[ \t]*(?:export[ \t]+)?OWN_CHANNEL_ID[ \t]*=[ \t]*["']?([^\s"']+)/m

/**
 * The channel's own YouTube channel id from channels/<id>/channel.env (gitignored), or '' when the file or the line is missing or empty.
 * Only this function reads the value; callers must never print it in full.
 */
export function readOwnChannelId(id, { exists = existsSync, readText = (f) => readFileSync(f, 'utf8'), foundationRoot = FOUNDATION_ROOT } = {}) {
  const file = join(foundationRoot, 'channels', id, 'channel.env')
  if (!exists(file)) return ''
  try {
    return OWN_ID_LINE.exec(readText(file))?.[1] ?? ''
  } catch {
    return ''
  }
}

/** Agent Devlog's own id while it still sits in the old scout/.env. Only agent-devlog; any other channel gets ''. */
export function readLegacyOwnChannelId(id, { exists = existsSync, readText = (f) => readFileSync(f, 'utf8'), foundationRoot = FOUNDATION_ROOT } = {}) {
  if (id !== DEFAULT_CHANNEL) return ''
  const file = join(foundationRoot, 'scout', '.env')
  if (!exists(file)) return ''
  try {
    return OWN_ID_LINE.exec(readText(file))?.[1] ?? ''
  } catch {
    return ''
  }
}

/**
 * The own channel id a sign-in checks the token against: channel.env first. Agent Devlog, until its value moves into
 * channel.env, falls back to the OWN_CHANNEL_ID already in `env`; no other channel ever does.
 */
export function ownChannelIdFor(id, { env = process.env, ...fs } = {}) {
  return readOwnChannelId(id, fs) || (id === DEFAULT_CHANNEL ? (env.OWN_CHANNEL_ID ?? '').trim() || readLegacyOwnChannelId(id, fs) : '')
}

/** Set in channel.env, or (agent-devlog only) still in the old scout/.env. Presence only. */
const ownIdSet = (id, fs) => readOwnChannelId(id, fs) !== '' || readLegacyOwnChannelId(id, fs) !== ''

/**
 * { id, name, signedIn, ownChannelIdSet, data, legacy } for one channel. `config` is that channel's loaded config.
 * `keychain({ service, account })` says whether the item exists (it never returns the secret). `data` is true when any of
 * the channel's ideas, ledger, ranks or scout data paths exists. `legacy` lists the keys still on old paths.
 */
export function channelState(id, { config, exists = existsSync, keychain = keychainHas, readText = (f) => readFileSync(f, 'utf8'), foundationRoot = FOUNDATION_ROOT } = {}) {
  const account = config.channel?.keychain?.youtube?.account ?? null
  const paths = channelPaths(config, { exists, foundationRoot })
  const ownChannelIdSet = ownIdSet(id, { exists, readText, foundationRoot })
  return {
    id,
    name: config.channel?.name ?? id,
    signedIn: ownChannelIdSet && account ? keychain({ service: ITEMS.token, account }) === true : false,
    ownChannelIdSet,
    data: ['ideas', 'ledger', 'ranks', 'scoutData'].some((k) => exists(paths[k])),
    legacy: paths.legacy,
  }
}
