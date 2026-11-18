// The doctor's per-channel checks: each channel's quota share against the project quota, and each channel's sign-in.
// The Keychain check only asks whether the token item exists; it never reads it. Everything outside is injectable.
import { listChannels } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { channelState } from '../../channel/lib/state.mjs'
import { checkChannelSignin, checkQuotaShares } from './checks.mjs'

/**
 * [quota-shares, ...one channel-signin per channel]. `youtube` is config.youtube (projectQuota, reserve). `only` (a video
 * folder's channel id) keeps the sign-in line for that channel alone; the quota share always counts every channel.
 */
export function channelChecks(youtube, { foundationRoot = FOUNDATION_ROOT, home, only, ...fs } = {}) {
  const configs = listChannels(foundationRoot).map(id => ({ id, config: loadChannelConfig(id, { foundationRoot, ...(home ? { home } : {}) }).config })).filter(c => c.config)
  return [
    checkQuotaShares(youtube, configs.map(c => ({ id: c.id, quota: c.config.channel?.quota }))),
    ...checkChannelSignin(configs.filter(c => !only || c.id === only).map(c => channelState(c.id, { config: c.config, foundationRoot, ...fs }))),
  ]
}
