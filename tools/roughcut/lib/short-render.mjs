// The one Short render a Short's timeline plays beat by beat (Ruling 29): the render of the Short shot of the Short's own
// motion list, when it is current. Each beat then plays its piece of that render, from the beat's start.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expandHome } from '../../core/lib/project.mjs'
import { pickRender } from '../../motion/lib/cache.mjs'
import { shortTiming } from '../../motion/lib/short-props.mjs'
import { motionListFor } from './shot-beats.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The current render keys of a motion list's shots ({ name: { draft, final } }), or null when they can't be read. */
function renderKeys(listFile) {
  const r = spawnSync(process.execPath, [path.join(here, '..', '..', 'motion', 'render.mjs'), listFile, '--keys'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) return null
  try { return JSON.parse(r.stdout.trim().split('\n').pop()) } catch { return null }
}

/**
 * null when the list has no Short shot, else { shot, file, stale, focus }: focus maps every beat to
 * { file, inSec: the beat's start } (the form runTimeline takes) when the render is current, and is null otherwise.
 */
export function shortRender({ config, root, file, raw }, { keysOf = renderKeys } = {}) {
  if (!config.short) return null
  const found = motionListFor(file, root)
  const shot = found?.list?.shots?.find((s) => s.composition === 'Short')
  if (!shot) return null
  const out = found.list.out ? path.resolve(path.dirname(found.file), expandHome(found.list.out)) : path.join(config.paths.output, 'motion')
  const keys = keysOf(found.file)?.[shot.name] ?? null
  const pick = pickRender(path.join(out, `${shot.name}.mp4`), keys && !keys.refused ? keys : null)
  if (!pick) return { shot, list: found.file, file: null, stale: true, focus: null }
  if (pick.stale) return { shot, list: found.file, file: pick.file, stale: true, focus: null }
  const focus = Object.fromEntries(shortTiming(raw, raw.fps ?? config.timeline.fps).map((t, i) => [`focus-${i}`, { file: pick.file, inSec: t.start }]))
  return { shot, list: found.file, file: pick.file, stale: false, focus }
}
