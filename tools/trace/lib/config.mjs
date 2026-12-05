// The trace settings for one call: config.trace (defaults, then the channel, then the video), with the video's paths made
// absolute and the glove-raster cache under the runtime cache folder. They reach the python steps as JSON in
// YT_TRACE_SETTINGS (tools/trace/py/colour.py reads it).
import { homedir } from 'node:os'
import path from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { expandHome } from '../../core/lib/project.mjs'

export const PY_DIR = path.join(FOUNDATION_ROOT, 'tools', 'trace', 'py')

const abs = (p, root) => (p ? path.resolve(root ?? process.cwd(), expandHome(p)) : null)

/**
 * The trace block with paths resolved. root: the video folder (gloves, hands and prompt.attach are relative to it).
 * over: values from flags (body.color from --color, say) that win over the config.
 */
export function traceSettings(config, { root = null, over = {}, home = homedir() } = {}) {
  const t = config?.trace ?? {}
  const body = { ...(t.body ?? {}), ...(over.body ?? {}) }
  const gloves = abs(over.gloves ?? t.gloves, root)
  return {
    body,
    ink: { ...(t.ink ?? {}) },
    gloves,
    hands: abs(over.hands ?? t.hands, root),
    // one cache per glove library: two videos with their own libraries never share rasters
    cache: path.join(home, 'Library', 'Caches', 'yt', 'trace', gloves ? Buffer.from(gloves).toString('base64url').slice(-48) : 'none'),
    proportion: { ...(t.proportion ?? {}) },
    continuity: { ...(t.continuity ?? {}) },
    prompt: { attach: (t.prompt?.attach ?? []).map((p) => abs(p, root)) },
  }
}

/** the env for a python step: YT_TRACE_SETTINGS on top of the caller's env */
export function pyEnv(settings, env = process.env) {
  return { ...env, YT_TRACE_SETTINGS: JSON.stringify(settings) }
}

/** a #rrggbb colour, or null */
export function hexColour(s) {
  return /^#[0-9a-f]{6}$/i.test(String(s ?? '')) ? String(s) : null
}
