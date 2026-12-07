#!/usr/bin/env node
// yt archive plan [--keep <path>] [--keep-short <name>] [--finals | --everything]   a dry run: what would go where, with sizes
//   --finals: keep and upload only the finals (exports, packaging, measure); the rest is deleted with no upload
// yt archive push [--replace <path>]              uploads what the plan lists and checks every file by hash
// yt archive clean --yes "<owner's words>" [--unshipped "<owner's words>"]   removes what the plan lists from the disk
// yt archive status [--all]                       on disk, in the bucket, what can be freed; this video or every one
// yt archive restore [--short <name>] [--outside <path>]   brings files back to where they were; never writes over a different file
// Anything that can't be shown to be rebuildable is uploaded and checked before it leaves the disk. push and clean on a real
// video need the owner's words for that video. --keep, --keep-short and --finals are stored in video.json (archive).
// Locked files (uchg) are never removed.
// See docs/how-to/archive-a-video.md.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { openBucket } from './lib/bucket.mjs'
import { clean as cleanPath } from './lib/classify.mjs'
import { clean } from './lib/clean.mjs'
import { buildPlan, costText, places, planText, real, sizeText, writePlan, writeWhole } from './lib/plan.mjs'
import { push } from './lib/push.mjs'
import { restore, restoreText } from './lib/restore.mjs'
import { statusAll, statusOne } from './lib/status.mjs'

const USAGE = 'usage: yt archive plan [--keep <path>] [--keep-short <name>] [--finals | --everything] | push [--replace <path>] | clean --yes "<owner\'s words>" [--unshipped "<owner\'s words>"] | status [--all] | restore [--short <name>] [--outside <path>]'
const FLAGS = {
  plan: { '--keep': 'list', '--keep-short': 'list', '--finals': 'flag', '--everything': 'flag' },
  push: { '--replace': 'list' },
  clean: { '--yes': 'words', '--unshipped': 'words' },
  status: { '--all': 'flag' },
  restore: { '--short': 'words', '--outside': 'list' },
}
const fail = (msg, code = 1) => Object.assign(new Error(msg), { exit: code })

function parse(argv) {
  const [sub, ...rest] = argv
  const known = Object.hasOwn(FLAGS, sub ?? '') ? FLAGS[sub] : null
  if (!known) throw fail(USAGE, 2)
  const flags = {}
  for (let i = 0; i < rest.length; i++) {
    const kind = Object.hasOwn(known, rest[i]) ? known[rest[i]] : null
    if (!kind) throw fail(USAGE, 2)
    const name = rest[i].slice(2)
    if (kind === 'flag') { flags[name] = true; continue }
    const value = rest[++i]
    if (!value?.trim() || value.startsWith('--')) throw fail(`${rest[i - 1]} needs a value. ${USAGE}`, 2)
    if (kind === 'list') (flags[name] ??= []).push(value.trim())
    else flags[name] = value.trim()
  }
  return { sub, flags }
}

/** A path given by hand as an object path: in the output folder, or from the home folder when it starts with ~/. */
const objectPath = (p, key) => (p.startsWith('~/') ? cleanPath(p.slice(2)) : path.join(key, cleanPath(p)))

/** Adds what the plan was told to video.json. A path is taken inside the output folder, absolute or not. */
function store(root, config, flags, home) {
  const { output } = places({ root, config, home })
  const inside = (p) => {
    const abs = p.startsWith('~/') ? path.join(home, p.slice(2)) : p
    return cleanPath(path.isAbsolute(abs) ? path.relative(output, real(abs) ?? abs) : abs)
  }
  const add = { keep: (flags.keep ?? []).map(inside), keepShorts: flags['keep-short'] ?? [] }
  if (flags.finals && flags.everything) throw fail(`--finals and --everything don't go together. ${USAGE}`, 2)
  const mode = flags.finals ? true : flags.everything ? false : null
  if (!Object.values(add).some((l) => l.length) && mode === null) return false
  for (const n of add.keepShorts) if (!/^[A-Za-z0-9][\w.-]*$/.test(n)) throw fail(`"${n}" is not a Short's name`)
  for (const rel of add.keep) if (!fs.existsSync(path.join(output, rel))) throw fail(`nothing at ${rel} in the output folder`)
  const file = path.join(root, 'video.json')
  const video = JSON.parse(fs.readFileSync(file, 'utf8'))
  video.archive ??= {}
  for (const [k, list] of Object.entries(add)) if (list.length) video.archive[k] = [...new Set([...(video.archive[k] ?? []), ...list])]
  if (mode === true) video.archive.finalsOnly = true
  if (mode === false) delete video.archive.finalsOnly
  writeWhole(real(file), `${JSON.stringify(video, null, 2)}\n`)
  return true
}

export async function main(argv, { cwd = process.cwd(), env = process.env, home = os.homedir(), log = console.log, bucket = null, recording = isRecording, guards = {} } = {}) {
  const { sub, flags } = parse(argv)
  const root = resolveProjectRoot({ cwd, env })
  if (sub === 'status' && flags.all) {
    log(statusAll({ config: loadConfigOrExit(root, 'yt archive').config }))
    return 0
  }
  if (!root) throw fail('run it in a video folder (no video.json found)')
  let { config } = loadConfigOrExit(root, 'yt archive')
  if (sub === 'status') { log(statusOne({ root, config, home })); return 0 }
  const rec = () => recording(config, root)
  if (sub !== 'clean' && rec()) throw fail('a recording is running; try after it stops')
  if (sub === 'plan') {
    if (store(root, config, flags, home)) config = loadConfigOrExit(root, 'yt archive').config
    const plan = buildPlan({ root, config, home })
    writePlan(places({ root, config, home }).output, plan)
    log(planText(plan))
    return 0
  }
  const note = (m) => log(`yt archive: ${m}`)
  if (sub === 'clean' && !flags.yes) throw fail('clean needs the owner\'s words: yt archive clean --yes "<their words>"', 2)
  if (rec()) throw fail('a recording is running; try after it stops')
  const b = bucket ?? openBucket({ home, env, log: note, stopWhen: () => (rec() ? 'a recording started, so the transfer was stopped' : null) })
  const ctx = { root, config, home, env, bucket: b, log: note, recording: rec, ...guards }
  if (sub === 'clean') {
    const r = await clean({ ...ctx, words: flags.yes, unshipped: flags.unshipped ?? null })
    log(`removed ${r.files} files, ${sizeText(r.bytes)}`)
    return 0
  }
  if (sub === 'push') {
    const r = await push({ ...ctx, replace: (flags.replace ?? []).map((r) => objectPath(r, places(ctx).key)) })
    log(`uploaded ${r.uploaded} files, ${r.files} are in the bucket and checked (${sizeText(r.bytes)}, ${costText(r.bytes)})`)
    return 0
  }
  const r = await restore({ ...ctx, short: flags.short ?? null, allow: (flags.outside ?? []).map((o) => cleanPath(o.startsWith('~/') ? o.slice(2) : path.isAbsolute(o) ? path.relative(home, o) : o)) })
  log(restoreText(r))
  return r.bad.length || r.different.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const argv = process.argv.slice(2)
  if (['plan', 'push', 'clean', 'status', 'restore'].includes(argv[0]) && process.platform === 'darwin' && process.env.YT_ARCHIVE_LOW !== '1') {
    const r = spawnSync('taskpolicy', ['-c', 'utility', process.execPath, fileURLToPath(import.meta.url), ...argv], { stdio: 'inherit', env: { ...process.env, YT_ARCHIVE_LOW: '1' } })
    process.exitCode = r.status ?? 1
  } else {
    main(argv).then((code) => { process.exitCode = code }, (e) => {
      console.error(`yt archive: ${e.message}`)
      process.exitCode = e.exit ?? 1
    })
  }
}
