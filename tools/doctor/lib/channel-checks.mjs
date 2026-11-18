// The doctor's per-channel checks: each channel's quota share against the project quota, and each channel's sign-in.
// The Keychain check only asks whether the token item exists; it never reads it. Everything outside is injectable.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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

const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD/i

/** The names of the variables in an env file's text that look secret and have a value. Comments and empty placeholders are skipped. */
export function secretNames(text) {
  const names = []
  for (const raw of String(text).split('\n')) {
    const m = raw.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (!m || !SECRET_NAME.test(m[1])) continue
    const v = m[2].trim().replace(/^(["'])(.*)\1$/, '$2')
    if (v) names.push(m[1])
  }
  return names
}

/**
 * Fails when scout/.env or a channels/<id>/channel.env holds a variable whose name looks secret (KEY, TOKEN, SECRET,
 * PASSWORD) with a value. Secrets live in the Keychain. The detail names the file and the variable; the value is read
 * only to see that it is not empty and is never kept or printed.
 */
export function envSecretCheck({ foundationRoot = FOUNDATION_ROOT, read = f => readFileSync(f, 'utf8'), exists = existsSync } = {}) {
  const files = [['scout/.env', join(foundationRoot, 'scout', '.env')], ...listChannels(foundationRoot).map(id => [`channels/${id}/channel.env`, join(foundationRoot, 'channels', id, 'channel.env')])]
  const hits = []
  for (const [label, file] of files) {
    if (!exists(file)) continue
    let names = []
    try { names = secretNames(read(file)) } catch { /* unreadable: nothing to name */ }
    if (names.length) hits.push(`${label}: ${names.join(', ')}`)
  }
  if (!hits.length) return { name: 'env-secrets', level: 'ok', detail: 'no secret-looking variable in scout/.env or any channel.env' }
  return {
    name: 'env-secrets',
    level: 'fail',
    detail: hits.join('; '),
    fix: 'move each to the Keychain and delete its line from the env file; see docs/how-to/use-the-youtube-api.md ("Secrets and the scout")',
  }
}
