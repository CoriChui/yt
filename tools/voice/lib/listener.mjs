// The speech listener (listen/listen.swift): macOS on-device speech recognition with word times, compiled once into the cache
// folder (config voice.booth.listen). Nothing leaves the Mac.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'

export const LISTEN_SOURCE = new URL('../listen/listen.swift', import.meta.url).pathname
export const BUILD_FIX = 'yt voice build-listener'

export const listenBinary = (config) => expandHome(config.voice?.booth?.listen ?? '~/Library/Caches/yt/voice/listen')

/** 'fresh' (built from this source), 'stale' (the source is newer) or 'missing'. */
export function listenState(bin, src = LISTEN_SOURCE, stat = (f) => (fs.existsSync(f) ? fs.statSync(f) : null)) {
  const b = stat(bin)
  if (!b) return 'missing'
  const s = stat(src)
  return s && b.mtimeMs < s.mtimeMs ? 'stale' : 'fresh'
}

/** Compiles the listener with swiftc. Returns { ok, error? }. run: spawnSync (tests give a fake). */
export function buildListener(bin, { src = LISTEN_SOURCE, run = spawnSync } = {}) {
  fs.mkdirSync(path.dirname(bin), { recursive: true })
  const main = path.join(path.dirname(bin), 'main.swift') // swiftc takes a file called main.swift as the program's top level
  fs.copyFileSync(src, main)
  const r = run('swiftc', ['-O', main, '-o', bin], { encoding: 'utf8' })
  if (r.error) return { ok: false, error: `swiftc not found: ${r.error.message}` }
  if (r.status !== 0) return { ok: false, error: String(r.stderr ?? '').slice(0, 800) }
  return { ok: true }
}

/** The listener's binary, built when missing or stale. Returns the path, or null with the reason in log. */
export function ensureListener(config, { log = console.log, run = spawnSync } = {}) {
  if (process.platform !== 'darwin') return null
  const bin = listenBinary(config)
  if (listenState(bin) !== 'fresh') {
    log('voice booth: building the speech listener (once)...')
    const r = buildListener(bin, { run })
    if (!r.ok) {
      log(`voice booth: the listener did not build, so words will not light as you speak:\n${r.error}\nfix: ${BUILD_FIX}`)
      return null
    }
  }
  return bin
}

/** The microphone permission of the app running this, as the listener reports it, or null when it cannot say. */
export function micStatus(bin, run = spawnSync) {
  const r = run(bin, ['--mic-status'], { encoding: 'utf8', timeout: 5000 })
  const out = String(r.stdout ?? '').trim()
  return r.status === 0 && out ? out : null
}
