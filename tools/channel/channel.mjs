#!/usr/bin/env node
// yt channel                  the channel of the current video folder (agent-devlog outside one): id and name
// yt channel --channel <id>   the same for a folder that has no video.json yet (also with path and report). In a video folder
//                             of another channel it is an error: the folder already says its channel.
// yt channel list             one line per channel: <id>  <name>  signed in|not signed in  data|no data. No network.
// yt channel path <key>       one absolute path for the current channel. Keys: profile ideas brand ledger ranks rules voice scout-config scout-data
//                             (voice is the channel's speech format; a channel without a voice.md exits 1)
//                             (an agent-devlog folder that is still on the old paths gets the old path, and a note on stderr)
//
// yt channel report <path>    an idea report path recorded in forecasts.jsonl or video.json (idea.report), as it can be opened now:
//                             a path under the old ideas folder that migrate moved comes back at its new place. Nothing is rewritten.
//
// yt channel link [--apply] <dirs...>
//                             adds the channel-rules import line to each video folder's instructions file. Without --apply it
//                             prints the plan and writes nothing.
//
// yt channel migrate [agent-devlog] [--apply]
//                             moves agent-devlog's data from the old shared paths to its own. Without --apply it lists every
//                             move with sizes and writes nothing. With --apply: backup, copy, check, then remove the old copies
//                             (tools/channel/lib/migrate.mjs). Env values are never printed.
//
// "signed in" means the Keychain holds the YouTube token for the channel's account and OWN_CHANNEL_ID is set in
// channels/<id>/channel.env. The check never reads the token.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ChannelError, DEFAULT_CHANNEL, channelId, channelPaths, currentReportPath, listChannels, warnLegacyPaths } from '../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { ConfigError, loadChannelConfig, loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { keychainHas } from '../core/lib/keychain.mjs'
import { channelState } from './lib/state.mjs'
import { LinkError, applyLink, planLink } from './lib/link.mjs'
import { MigrateError, applyMigration, describePlan, planMigration } from './lib/migrate.mjs'

const KEYS = { profile: 'profile', ideas: 'ideas', brand: 'brand', ledger: 'ledger', ranks: 'ranks', rules: null, voice: null, 'scout-config': 'scoutConfig', 'scout-data': 'scoutData' }
const USAGE = 'usage: yt channel [--channel <id>] | yt channel list | yt channel path <key> [--channel <id>] | yt channel report <path> [--channel <id>] | yt channel link [--apply] <dirs...> | yt channel migrate [agent-devlog] [--apply]'

/** The config of the folder's channel: the video's own config in a video folder, the `channel` given or the default channel's elsewhere. */
function currentConfig({ cwd, env, home, foundationRoot, channel }) {
  const root = resolveProjectRoot({ cwd, env })
  if (channel !== null && root === null) {
    const { config, errors } = loadChannelConfig(channelId({ channel }, { foundationRoot }), { home, foundationRoot })
    if (!config) throw new ChannelError(errors[0])
    return config
  }
  if (channel !== null) {
    const { config } = loadConfig(root, { home, foundationRoot })
    if (config.channel.id !== channelId({ channel }, { foundationRoot })) throw new ChannelError(`this video folder is for ${config.channel.id} (${join(root, 'video.json')}), so --channel ${channel} cannot be used in it`)
    return config
  }
  return loadConfig(root, { home, foundationRoot }).config
}

/** Runs one yt channel command. Returns the exit code; output goes through `out` and `err`. */
export function runChannel(argv, { cwd = process.cwd(), env = process.env, home = homedir(), foundationRoot = FOUNDATION_ROOT, keychain = keychainHas, exists, readText, migrate = {}, out = console.log, err = console.error } = {}) {
  let channel = null
  const at = argv.indexOf('--channel')
  if (at >= 0) {
    channel = argv[at + 1] ?? ''
    if (!channel || channel.startsWith('-')) { err('yt channel: --channel needs a channel id'); return 1 }
    argv = [...argv.slice(0, at), ...argv.slice(at + 2)]
  }
  const [sub, ...rest] = argv
  if (channel !== null && ![undefined, 'path', 'report'].includes(sub)) { err(USAGE); return 1 }
  const fs = { ...(exists ? { exists } : {}), ...(readText ? { readText } : {}) }
  try {
    if (sub === undefined) {
      const c = currentConfig({ cwd, env, home, foundationRoot, channel })
      out(`${c.channel.id}  ${c.channel.name}`)
      return 0
    }
    if (sub === 'list') {
      if (rest.length) { err(USAGE); return 1 }
      for (const id of listChannels(foundationRoot)) {
        const { config, errors } = loadChannelConfig(id, { home, foundationRoot })
        if (!config) { out(`${id}  config problem: ${errors[0]}`); continue }
        const s = channelState(id, { config, keychain, foundationRoot, ...fs })
        out(`${s.id}  ${s.name}  ${s.signedIn ? 'signed in' : 'not signed in'}  ${s.data ? 'data' : 'no data'}`)
      }
      return 0
    }
    if (sub === 'path') {
      const key = rest[0]
      if (rest.length !== 1 || !Object.hasOwn(KEYS, key)) { err(`yt channel path <key>: keys are ${Object.keys(KEYS).join(' ')}`); return 1 }
      const c = currentConfig({ cwd, env, home, foundationRoot, channel })
      if (key === 'rules') { out(join(foundationRoot, 'channels', c.channel.id, 'rules.md')); return 0 }
      if (key === 'voice') {
        const file = join(foundationRoot, 'channels', c.channel.id, 'voice.md')
        if (!(exists ?? existsSync)(file)) { err(`yt channel path voice: the ${c.channel.id} channel has no voice.md, so it has no speech format`); return 1 }
        out(file)
        return 0
      }
      const paths = channelPaths(c, { foundationRoot, ...fs })
      warnLegacyPaths(paths, err, [KEYS[key]])
      out(paths[KEYS[key]])
      return 0
    }
    if (sub === 'report') {
      if (rest.length !== 1) { err(USAGE); return 1 }
      const c = currentConfig({ cwd, env, home, foundationRoot, channel })
      out(currentReportPath(rest[0], c, { foundationRoot, ...(exists ? { exists } : {}) }))
      return 0
    }
    if (sub === 'link') {
      const apply = rest.includes('--apply')
      const dirs = rest.filter(a => a !== '--apply')
      if (!dirs.length || dirs.some(d => d.startsWith('--'))) { err(USAGE); return 1 }
      let skipped = 0
      const plan = planLink(dirs.map(d => resolve(cwd, d)), { foundationRoot, skip: (d, why) => { skipped++; err(`skipped ${d}: ${why}`) } })
      for (const p of plan) out(`${apply ? 'add' : 'would add'} to ${p.file}: ${p.add}`)
      if (!plan.length && skipped === dirs.length) {
        err(`yt channel link: none found under ${foundationRoot}: no folder has a video.json, an instructions file and an @${join(foundationRoot, 'AGENTS.md')} line. Run it from the checkout the video folders import from (main)`)
        return 1
      }
      if (!plan.length) out('nothing to link')
      else if (apply) applyLink(plan)
      else out('run again with --apply to write these files')
      return 0
    }
    if (sub === 'migrate') {
      const apply = rest.includes('--apply')
      const ids = rest.filter(a => a !== '--apply')
      if (ids.length > 1 || ids.some(a => a.startsWith('-'))) { err(USAGE); return 1 }
      const id = ids[0] ?? DEFAULT_CHANNEL
      let config = null
      if (id === DEFAULT_CHANNEL) {
        const loaded = loadChannelConfig(id, { home, foundationRoot })
        if (!loaded.config) { err(`yt channel migrate: ${loaded.errors[0]}`); return 1 }
        config = loaded.config
      }
      const plan = planMigration(id, { config, foundationRoot })
      if (!apply) {
        for (const line of describePlan(plan)) out(line)
        if (plan.problems.length) out('--apply refuses until the refused items above are fixed')
        else if (plan.moves.some(m => m.status === 'move') || plan.env.status === 'move' || plan.env.comment.length) out(`a backup goes to ${join(plan.base, '_backup')}/<date-time>/ first; run again with --apply to move them`)
        else out('nothing to migrate')
        return 0
      }
      for (const line of describePlan(plan).filter(l => !l.startsWith('would ') && !l.startsWith('SQLite side files'))) out(line)
      const r = applyMigration(plan, { log: out, ...migrate })
      if (r.sideFiles?.length) out(`left beside the old db: ${r.sideFiles.join(', ')} (SQLite side files from the old db, no rows in them, safe to remove by hand)`)
      out(`done: ${r.moved} ${r.moved === 1 ? 'move' : 'moves'}. The backup is at ${r.backup}`)
      return 0
    }
  } catch (e) {
    if (!(e instanceof ConfigError) && !(e instanceof ChannelError) && !(e instanceof LinkError) && !(e instanceof MigrateError)) throw e
    err(`yt channel: ${e.message}`)
    return 1
  }
  err(USAGE)
  return 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(runChannel(process.argv.slice(2)))
