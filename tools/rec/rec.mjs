#!/usr/bin/env node
// yt rec start [--force]   check the scene's audio and its shot test, start recording, the watchdog
//                          and caffeinate (no sleep while recording); writes <out>/state/recording.json
// yt rec stop              stop recording, the watchdog and caffeinate; removes recording.json
// yt rec status            recording or not, timecode, speed, scene, watchdog, last log lines
// How-to: docs/how-to/record-a-session.md.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { ObsError, obsRequests } from '../obs/lib/obs.mjs'
import { start, status, stop } from './lib/control.mjs'
import { pidAlive, statePaths } from './lib/state.mjs'

const USAGE = 'usage: yt rec start [--force] | stop | status'
const [step, ...rest] = process.argv.slice(2)
const STEPS = { start, stop, status }
if (!Object.hasOwn(STEPS, step) || rest.some((a) => !(step === 'start' && a === '--force'))) {
  console.error(USAGE)
  process.exit(2)
}
const fail = (msg) => {
  console.error(`yt rec ${step}: ${msg}`)
  process.exit(1)
}

let config
try {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const loaded = loadConfig(root)
  if (loaded.errors.length) fail(loaded.errors.join('\n'))
  config = loaded.config
} catch (e) {
  fail(e.message)
}
const paths = statePaths(config)
mkdirSync(paths.dir, { recursive: true })
const readPid = (file) => {
  try {
    const pid = Number(readFileSync(file, 'utf8'))
    return pidAlive(pid) ? pid : null
  } catch {
    return null
  }
}

const ctx = {
  config,
  obs: (requests) => obsRequests(requests, { config }),
  state: paths.dir,
  alive: pidAlive,
  watchPid: () => readPid(paths.watchPid),
  spawnWatch: () => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'watch'], { stdio: 'ignore', detached: true, env: { ...process.env, YT_PROJECT: process.env.YT_PROJECT ?? '' } })
    child.unref()
    writeFileSync(paths.watchPid, String(child.pid))
    return child.pid
  },
  caffeinate: {
    start: () => {
      if (readPid(paths.caffeinatePid)) return
      const c = spawn('caffeinate', ['-dis'], { stdio: 'ignore', detached: true })
      c.unref()
      writeFileSync(paths.caffeinatePid, String(c.pid))
    },
    stop: () => {
      const pid = readPid(paths.caffeinatePid)
      if (pid) process.kill(pid)
      rmSync(paths.caffeinatePid, { force: true })
    },
  },
  kill: (pid) => process.kill(pid),
  now: () => new Date(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

try {
  const r = await STEPS[step](ctx, { force: rest.includes('--force') })
  for (const line of r.lines) console.log(line)
  process.exit(r.ok ? 0 : 1)
} catch (e) {
  if (!(e instanceof ObsError)) throw e
  fail(e.message)
}
