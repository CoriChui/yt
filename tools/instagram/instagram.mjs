#!/usr/bin/env node
// yt instagram login [--channel <id>]       the owner runs it in their own terminal tab: the access token from the
//                                           Meta app dashboard at a hidden prompt, stored in the Keychain. The channel is the --channel id,
//                                           else the video folder's channel, else agent-devlog. Any command takes --channel the same way.
// yt instagram whoami                       the account this login belongs to: @name, id, counts, and when the token expires (warns 7 days before).
//                                           login and whoami never load video.json
// yt instagram post <file.mp4> --caption-file <txt> [--cover-at <sec>] [--share-to-feed] [--ai-generated | --no-ai-generated]
//                   [--video-url <https address>] [--dry-run] [--yes] [--again]
//                                           posts the file as a Reel. Checks the file against Instagram's Reel limits and the caption and
//                                           the publishing limit first. --dry-run shows the plan and sends nothing. Without --yes it asks
//                                           y/N on a terminal. Prints the permalink and writes the record: <output>/shorts/<name>/instagram.json
//                                           for a Short, else <output>/instagram/<file>.json. AI info is sent when the Short's cut has a
//                                           synthetic beat, or with --ai-generated. --video-url hands Instagram a public address to fetch
//                                           instead of uploading the file (the fallback when a local upload is refused).
// yt instagram stats <mediaId>              views, reach, likes, comments, saves, shares and watch time from the post's insights
//
// The command guard denies `yt instagram post` (without --dry-run) to agents in a video folder: posting is the owner's call.
// A video lifts it by setting guard.denyCommands in its video.json to a list without the instagram entry.
// Secrets stay in the Keychain (instagram-token, instagram-token-times and instagram-user-id, account from channel.keychain.instagram or its youtube
// account). The token (Unified Login system-user token, 60 days) does not renew itself: generate a new one in Meta's dashboard and run login again. See docs/how-to/post-to-instagram.md.
import fs from 'node:fs'
import path from 'node:path'

import { DEFAULT_CHANNEL } from '../core/lib/channel.mjs'
import { loadChannelConfig, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { instagramClient, itemsFor } from './lib/client.mjs'
import { postCommand } from './lib/command.mjs'
import { runLogin } from './lib/login.mjs'
import { stats, whoami } from './lib/reads.mjs'

const USAGE = 'usage: yt instagram login | whoami | post <file.mp4> --caption-file <txt> [--cover-at <sec>] [--share-to-feed] [--ai-generated] [--video-url <https>] [--dry-run] [--yes] [--again] | stats <mediaId>; yt instagram --help for more'

const fail = (msg) => {
  console.error(`yt instagram: ${String(msg).replace(/\n\s*/g, '\n  ')}`)
  process.exit(1)
}

/** The channel id from the video folder's video.json, read as plain JSON with no schema check (login and whoami never need the rest). */
function folderChannel() {
  try {
    const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
    const id = root && JSON.parse(fs.readFileSync(path.join(root, 'video.json'), 'utf8')).channel
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}

function project() {
  let root = null
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  } catch {
    return null
  }
  if (!root) return null
  return { root, config: loadConfigOrExit(root, 'yt instagram').config }
}

function takeChannel(argv) {
  const rest = []
  let id = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--channel') {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) fail('--channel needs a channel id')
      id = argv[++i]
    } else rest.push(argv[i])
  }
  return { id, rest }
}

const MEDIA_ID = /^\d{5,30}$/

async function main() {
  const taken = takeChannel(process.argv.slice(2))
  const [cmd, ...args] = taken.rest
  if (!cmd) {
    console.error(USAGE)
    process.exit(0)
  }
  // login and whoami write no record, so they never load or validate video.json (only its channel name is read)
  const noVideo = cmd === 'login' || cmd === 'whoami'
  const p = noVideo ? null : project()
  let config = p?.config
  if (noVideo && !taken.id) taken.id = folderChannel()
  if (taken.id) {
    const r = loadChannelConfig(taken.id)
    if (!r.config) fail(r.errors[0])
    config = r.config
  } else config ??= loadChannelConfig(DEFAULT_CHANNEL).config
  const items = itemsFor(config)
  const client = () => instagramClient({ items, warn: (m) => console.error(`warning: ${m}`) })

  if (cmd === 'login') {
    if (args.length) fail('login takes no arguments, only --channel <id>')
    return runLogin({ items })
  }
  if (cmd === 'whoami') {
    if (args.length) fail('whoami takes no arguments')
    const r = await whoami(client())
    r.lines.forEach((l) => console.log(l))
    return writeRead(p, 'whoami', r.data)
  }
  if (cmd === 'stats') {
    if (args.length !== 1) fail('stats takes one media id (the id in the post record, or printed by post)')
    if (!MEDIA_ID.test(args[0])) fail(`"${args[0]}" is not a media id (digits only)`)
    const r = await stats(client(), args[0])
    r.lines.forEach((l) => console.log(l))
    return writeRead(p, `stats-${args[0]}`, r.data)
  }
  if (cmd === 'post') return post(args, p, client())
  if (/^(upload|publish)/.test(cmd)) fail('the command is yt instagram post')
  fail(`unknown command ${cmd}; ${USAGE}`)
}

function writeRead(p, name, data) {
  if (!p) return
  const file = path.join(p.config.paths.output, 'build', 'instagram', `${name}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...data }, null, 2) + '\n')
  console.log(`wrote ${file}`)
}

async function post(args, p, client) {
  const opts = {}
  const pos = []
  const valued = { '--caption-file': 'captionFile', '--cover-at': 'coverAt', '--video-url': 'videoUrl' }
  const switches = { '--share-to-feed': ['shareToFeed', true], '--dry-run': ['dryRun', true], '--yes': ['yes', true], '--again': ['again', true], '--ai-generated': ['aiGenerated', true], '--no-ai-generated': ['aiGenerated', false] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (Object.hasOwn(valued, a)) {
      if (args[i + 1] === undefined) fail(`${a} needs a value`)
      opts[valued[a]] = args[++i]
    } else if (Object.hasOwn(switches, a)) opts[switches[a][0]] = switches[a][1]
    else if (a.startsWith('--')) fail(`unknown option ${a}; ${USAGE}`)
    else pos.push(a)
  }
  if (pos.length !== 1) fail(`post takes one video file; ${USAGE}`)
  if (opts.coverAt !== undefined) opts.coverAt = Number(opts.coverAt)
  if (opts.dryRun && opts.yes) fail('--dry-run and --yes together: pick one')
  await postCommand({ client, file: pos[0], opts, output: p?.config.paths.output ?? null })
}

main().catch((e) => fail(e?.message ?? e))
