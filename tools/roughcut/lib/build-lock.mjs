// One `yt build` per video folder at a time. Two builds on the same folder write the same build output and mix their
// results. The lock is a folder next to the build output, taken with the same rules as the render lock
// (tools/core/lib/render-lock.mjs): mkdir is atomic, owner.json names the holder, a lock whose pid is dead is taken over.
import fs from 'node:fs'
import path from 'node:path'

import { pidAlive, sleepMs, tryTake } from '../../core/lib/render-lock.mjs'

const POLL_MS = 3000
const SAY_EVERY_MS = 30000
const ORPHAN_MS = 2 * 3600 * 1000

export const buildLockDir = (config) => path.join(config.paths.outputBase, '.build-lock')

/**
 * Takes the build lock of this video. Returns { release } or { busy } (only with wait false). While another live build
 * holds it, waits and says so every 30 s. YT_BUILD_LOCK_HELD=1 means the caller already holds it.
 */
export function acquireBuildLock(config, { wait = true, env = process.env, alive = pidAlive, sleep = sleepMs, log = (m) => console.error(m), pollMs = POLL_MS, orphanMs = ORPHAN_MS } = {}) {
  const lock = buildLockDir(config)
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  let waited = 0
  let last = null
  for (;;) {
    const said = { what: 'yt build', who: '' }
    const release = tryTake(lock, { env, alive, orphanMs, log, said, heldEnv: 'YT_BUILD_LOCK_HELD' })
    if (release) return { release }
    if (!wait) return { busy: said.who }
    if (last === null || waited - last >= SAY_EVERY_MS) {
      log(`yt build: another build is running on this video (${said.who}); waiting for it. Use --no-wait to stop instead.`)
      last = waited
    }
    sleep(pollMs)
    waited += pollMs
  }
}
