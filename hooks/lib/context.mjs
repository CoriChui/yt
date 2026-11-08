// Works out where a hook runs: a video folder, this foundation repo, or neither.
import { existsSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { FOUNDATION_ROOT } from '../../tools/core/lib/foundation.mjs'
import { findProjectRoot, loadConfig } from '../../tools/core/lib/project.mjs'

export function buildContext({ cwd, env }) {
  const dir = resolve(cwd)
  let root = null
  if (env.YT_PROJECT && existsSync(join(env.YT_PROJECT, 'video.json'))) root = resolve(env.YT_PROJECT)
  else root = findProjectRoot(dir)
  if (root) {
    const { config, errors } = loadConfig(root)
    const output = config.paths?.output
    const recording = Boolean(output && existsSync(join(output, 'state', 'recording.json')))
    return { kind: 'video', root, cwd: dir, config, configErrors: errors, recording }
  }
  if (dir === FOUNDATION_ROOT || dir.startsWith(FOUNDATION_ROOT + sep)) {
    const { config } = loadConfig(null)
    return { kind: 'foundation', root: FOUNDATION_ROOT, cwd: dir, config, configErrors: [], recording: false }
  }
  return null
}
