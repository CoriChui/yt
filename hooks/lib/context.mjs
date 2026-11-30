// Works out where a hook runs: a video folder, this foundation repo, or neither.
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { FOUNDATION_ROOT } from '../../tools/core/lib/foundation.mjs'
import { findProjectRoot, loadConfig } from '../../tools/core/lib/project.mjs'
import { readRecording, statePaths } from '../../tools/rec/lib/state.mjs'

export function videoRoot({ cwd, env }) {
  if (env.YT_PROJECT && existsSync(join(env.YT_PROJECT, 'video.json'))) return resolve(env.YT_PROJECT)
  return findProjectRoot(resolve(cwd))
}

// OBS records the whole machine, so any video's recording state counts. Without
// a known output folder, every folder under the output base is checked. A file
// whose watchdog is dead is left over from a crash and does not count.
export function isRecording(config, root) {
  const output = config.paths?.output
  if (output && readRecording(statePaths(config, root).dir).recording) return true
  const base = config.paths?.outputBase
  if (!base || !existsSync(base)) return false
  return readdirSync(base).some(d => existsSync(join(base, d, 'state', 'recording.json')) && readRecording(join(base, d, 'state')).recording)
}

export function buildContext({ cwd, env }) {
  const dir = resolve(cwd)
  const root = videoRoot({ cwd, env })
  if (root) {
    // lenient: the guards keep working on the defaults and name the problem in every decision
    const { config, errors } = loadConfig(root, { lenient: true, failSoft: true })
    return { kind: 'video', root, cwd: dir, config, configErrors: errors, recording: isRecording(config, root) }
  }
  if (dir === FOUNDATION_ROOT || dir.startsWith(FOUNDATION_ROOT + sep)) {
    const { config } = loadConfig(null)
    return { kind: 'foundation', root: FOUNDATION_ROOT, cwd: dir, config, configErrors: [], recording: false }
  }
  return null
}
