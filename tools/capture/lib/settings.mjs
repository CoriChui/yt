// The capture switch: config.capture resolved to one shape, and the one line every capture and recording tool prints
// when a video's capture is final. How-to: docs/how-to/capture-a-build.md.
import { loadConfig, resolveProjectRoot } from '../../core/lib/project.mjs'

export const OFF_LINE = 'capture is off for this video (capture: final)'

const FREEZE = { kind: 'copy', paths: [], exclude: ['node_modules', '.git'], build: null, serve: null }

/** config.capture with every key set: { mode, freeze: { kind, paths, exclude, build, serve }, replay: { port } }. */
export function captureSettings(config) {
  const raw = typeof config?.capture === 'string' ? { mode: config.capture } : (config?.capture ?? {})
  return {
    mode: raw.mode === 'final' ? 'final' : 'build',
    freeze: { ...FREEZE, ...(raw.freeze ?? {}) },
    replay: { port: 5299, ...(raw.replay ?? {}) },
  }
}

export const isFinal = (config) => captureSettings(config).mode === 'final'

/**
 * For a tool's entry, before it reads its arguments or touches OBS: in a video folder whose capture is final, print the
 * off line and exit 0. A broken video.json is left for the tool itself to report (lenient load: the defaults say build).
 */
export function exitIfOff({ cwd = process.cwd(), env = process.env } = {}) {
  let root
  try {
    root = resolveProjectRoot({ cwd, env })
  } catch {
    return
  }
  if (!root) return
  const { config } = loadConfig(root, { lenient: true })
  if (isFinal(config)) {
    console.log(OFF_LINE)
    process.exit(0)
  }
}
