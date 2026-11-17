// What yt channel reports about one channel: its name, whether its YouTube sign-in is in the Keychain with its own channel id set, whether its own
// channel id is set, whether it has data, and which of its paths are still the old ones. Everything outside is injected.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { channelPaths } from '../../core/lib/channel.mjs'
import { keychainHas } from '../../core/lib/keychain.mjs'
import { ITEMS } from '../../youtube/lib/client.mjs'

/** True when channels/<id>/channel.env (gitignored) has a non-empty OWN_CHANNEL_ID line. Only the key is looked at; the value is never returned. */
function ownIdSet(id, { exists, readText, foundationRoot }) {
  const file = join(foundationRoot, 'channels', id, 'channel.env')
  if (!exists(file)) return false
  try {
    return /^\s*(export\s+)?OWN_CHANNEL_ID\s*=\s*["']?[^\s"']/m.test(readText(file))
  } catch {
    return false
  }
}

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
