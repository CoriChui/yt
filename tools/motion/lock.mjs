// yt motion lock take [--who name] [--wait S] [--file motion.json]   take the lock on motion.json (waits up to --wait, default 30 s)
// yt motion lock release [--who name] [--force]                         free it (only its holder, unless --force)
// yt motion lock status                                                 who holds it and for how long
// yt motion lock run [--who name] -- <command...>                       take it, run the command, free it
// Every yt writer of motion.json takes this lock. A designer who edits motion.json by hand takes it first and frees it after;
// a lock older than 10 minutes is taken over, so a designer who forgot never blocks the other one for long.
// Set YT_MOTION_LOCK_WHO to the holder's name and a yt writer run by it goes on without taking the lock again.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { STALE_MS, WAIT_MS, lockStatus, releaseMotionLock, takeMotionLock } from '../core/lib/motion-lock.mjs'
import { resolveProjectRoot } from '../core/lib/project.mjs'

export const USAGE = 'usage: yt motion lock take|release|status|run [--who name] [--wait S] [--force] [--file motion.json] [-- <command...>]'

/** The motion list the lock is for: --file, else motion.json in the video folder. */
function fileOf(opt) {
  if (opt.file) return opt.file
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) throw new Error('run it in a video folder, or pass --file')
  return join(root, 'motion.json')
}

export function main(argv, { out = console.log } = {}) {
  const cut = argv.indexOf('--')
  const head = cut < 0 ? argv : argv.slice(0, cut)
  const run = cut < 0 ? [] : argv.slice(cut + 1)
  const [verb, ...rest] = head
  const opt = {}
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--force') opt.force = true
    else if (['--who', '--wait', '--file'].includes(a)) {
      if (rest[i + 1] === undefined) throw new Error(`${a} needs a value`)
      opt[a.slice(2)] = rest[++i]
    } else throw new Error(`unknown argument ${a}. ${USAGE}`)
  }
  const who = opt.who ?? process.env.YT_MOTION_LOCK_WHO
  const waitMs = opt.wait === undefined ? WAIT_MS : Number(opt.wait) * 1000
  if (!Number.isFinite(waitMs) || waitMs < 0) throw new Error('--wait is a number of seconds')
  if (verb === 'status') {
    const file = fileOf(opt)
    const s = lockStatus(file)
    out(!s ? `${file} is not locked` : `${file} is locked by ${s.who} for ${Math.round(s.ageMs / 1000)} s${s.stale ? ` (older than ${STALE_MS / 60000} min: the next writer takes it over)` : ''}`)
    return true
  }
  if (verb === 'take') {
    if (!who) throw new Error('say who takes it: --who <name> (a designer\'s own name), so the lock can be freed by the same name')
    takeMotionLock(fileOf(opt), { who, waitMs })
    out(`locked ${fileOf(opt)} for ${who} (taken over after ${STALE_MS / 60000} min). Edit it now, then: yt motion lock release --who ${who}`)
    return true
  }
  if (verb === 'release') {
    const r = releaseMotionLock(fileOf(opt), { who, force: opt.force })
    out(r === 'free' ? 'it was not locked' : 'released')
    return true
  }
  if (verb === 'run') {
    if (!run.length) throw new Error(`give the command after --. ${USAGE}`)
    const file = fileOf(opt)
    const holder = who ?? `run-${process.pid}`
    const release = takeMotionLock(file, { who: holder, waitMs })
    try {
      const r = spawnSync(run[0], run.slice(1), { stdio: 'inherit', env: { ...process.env, YT_MOTION_LOCK_WHO: holder } })
      if (r.error) throw new Error(`could not run ${run[0]}: ${r.error.message}`)
      return r.status === 0
    } finally { release() }
  }
  throw new Error(USAGE)
}
