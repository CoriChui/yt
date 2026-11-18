// A hand run of `yt outliers` has no scout to start it, so it starts one: `scout --channel <id> api-broker`, a small
// scout process that answers the YouTube API calls over IPC through the scout's own budget guard, quota log and Keychain
// key (scout/src/yt/broker.ts). This tool never sees the key; it only gets the answers. The broker stops when this
// process lets go of the channel or exits.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { connectApi } from './api.mjs'

const READY_MS = Number(process.env.YT_BROKER_READY_SEC) > 0 ? Number(process.env.YT_BROKER_READY_SEC) * 1000 : 60000

/** The scout launcher: YT_SCOUT_BIN (tests and unusual installs), else scout/bin/scout under the scout root. */
export const scoutLauncher = (env, scoutRoot) => env.YT_SCOUT_BIN || path.join(scoutRoot, 'bin', 'scout')

/**
 * Starts the broker and waits until it says it is listening. Returns { api } (a client like connectApi's), or
 * { api: null } when the scout is missing, exits first or does not answer in time.
 * spawnFn is a seam for tests.
 */
export function startBroker({ channel, scoutRoot, env = process.env, spawnFn = spawn, readyMs = READY_MS }) {
  const bin = scoutLauncher(env, scoutRoot)
  if (!fs.existsSync(bin)) return Promise.resolve({ api: null })
  return new Promise(resolve => {
    let child
    try {
      child = spawnFn(bin, ['--channel', channel, 'api-broker'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env })
    } catch {
      resolve({ api: null })
      return
    }
    let settled = false
    const done = ok => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.off('exit', onExit)
      child.off('error', onExit)
      child.off('message', onMessage)
      if (ok) resolve({ api: connectApi(child) })
      else {
        child.kill()
        resolve({ api: null })
      }
    }
    const onExit = () => done(false)
    const onMessage = m => {
      if (m?.type === 'yt-api-ready') done(true)
    }
    const timer = setTimeout(() => done(false), readyMs)
    child.on('exit', onExit)
    child.on('error', onExit)
    child.on('message', onMessage)
    process.on('exit', () => child.kill())
  })
}
