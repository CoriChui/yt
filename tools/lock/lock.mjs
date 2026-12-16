// yt lock acquire cut|motion --who <name> [--wait S] [--stale-min N]   take the writer lock on cut.json or motion.json
// yt lock release cut|motion [--who <name>] [--force]                  free it (only its holder, unless --force)
// yt lock status [cut|motion]                                          who holds it, since when, and whether it is stale
// One writer at a time. A lock older than --stale-min (default 10) is taken over by the next writer. yt commands that write
// cut.json or motion.json warn when someone else holds the lock. docs/how-to/lock-the-writers.md
import { pathToFileURL } from 'node:url'
import { releaseMotionLock, lockStatus, takeMotionLock, STALE_MS, WAIT_MS } from '../core/lib/motion-lock.mjs'
import { resolveProjectRoot } from '../core/lib/project.mjs'
import { KINDS, fileOfKind, whoAmI } from '../core/lib/writer-lock.mjs'

export const USAGE = 'usage: yt lock acquire|release|status [cut|motion] [--who name] [--wait S] [--stale-min N] [--force]'

export function main(argv, { out = console.log, root = null } = {}) {
  const [verb, ...rest] = argv
  const opt = {}
  const kinds = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--force') opt.force = true
    else if (['--who', '--wait', '--stale-min'].includes(a)) {
      if (rest[i + 1] === undefined) throw new Error(`${a} needs a value`)
      opt[a.slice(2)] = rest[++i]
    } else if (KINDS[a]) kinds.push(a)
    else throw new Error(`unknown argument ${a}. ${USAGE}`)
  }
  if (!['acquire', 'release', 'status'].includes(verb)) throw new Error(USAGE)
  const dir = root ?? resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!dir) throw new Error('run it in a video folder')
  const who = opt.who ?? whoAmI()
  const staleMs = opt['stale-min'] === undefined ? STALE_MS : Number(opt['stale-min']) * 60000
  if (!Number.isFinite(staleMs) || staleMs <= 0) throw new Error('--stale-min is a number of minutes')
  const waitMs = opt.wait === undefined ? WAIT_MS : Number(opt.wait) * 1000
  if (!Number.isFinite(waitMs) || waitMs < 0) throw new Error('--wait is a number of seconds')
  if (verb !== 'status' && kinds.length !== 1) throw new Error(`name one of cut or motion. ${USAGE}`)
  for (const kind of kinds.length ? kinds : Object.keys(KINDS)) {
    const file = fileOfKind(kind, dir)
    if (verb === 'status') {
      const s = lockStatus(file, { staleMs })
      out(!s ? `${kind}: free` : `${kind}: held by ${s.who} for ${Math.round(s.ageMs / 1000)} s${s.stale ? ` (stale after ${Math.round(staleMs / 60000)} min: the next writer takes it over)` : ''}`)
    } else if (verb === 'acquire') {
      if (!who) throw new Error('say who takes it: --who <your agent name>')
      takeMotionLock(file, { who, waitMs, staleMs })
      out(`${kind}: locked for ${who} (taken over after ${Math.round(staleMs / 60000)} min). Release: yt lock release ${kind} --who ${who}`)
    } else {
      const r = releaseMotionLock(file, { who, force: opt.force })
      out(`${kind}: ${r === 'free' ? 'was not locked' : 'released'}`)
    }
  }
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exit(main(process.argv.slice(2)) ? 0 : 1) } catch (e) { console.error(e.message); process.exit(2) }
}
