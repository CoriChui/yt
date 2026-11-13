// What one shot of the motion list gives its scene, before media are resolved: the composition's
// defaults, the shot's own props, the look from config (theme, unless the shot has its own) and the
// frame from the cut list (format), the kit tokens from config motion and the voice's word times, so every scene matches the timeline it goes into.
// The backdrop (look.motion.backdrop) rides in the theme. A HyperFrames shot's own theme is merged over look.motion,
// so its look never needs fallback colours; a Remotion shot keeps its theme as given.

import { timesProp } from '../../audio/lib/word-times.mjs'
import { beatFrames, rawSpan } from '../../roughcut/lib/timeline.mjs'
import { tokensFromConfig } from './kit/tokens.mjs'

/**
 * props.seconds, else the timeline length of the cut-list beat the shot names (1-based number or label
 * start): read like the cut list reads it (out, timecode strings, pad, speed) and rounded to frames.
 */
export function lengthOf(shot, props, cut, fps = cut?.fps ?? 30) {
  if (props.seconds !== undefined) return props.seconds
  if (shot.beat === undefined) throw new Error(`${shot.name}: no length (props.seconds or a cut-list beat)`)
  const beats = cut?.beats ?? []
  const b = typeof shot.beat === 'number' ? beats[shot.beat - 1] : beats.find(x => String(x.label ?? '').startsWith(shot.beat))
  if (!b) throw new Error(`${shot.name}: no beat ${shot.beat} in the cut list`)
  const span = rawSpan(b)
  if (!span) throw new Error(`${shot.name}: beat ${shot.beat} has no length the cut list can read (check its in, out, dur or placeholder)`)
  return beatFrames(span, fps) / fps
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v)

/** `over` laid over `base`, object by object; anything else in `over` replaces, except `undefined`, which is skipped. Neither is changed. */
function mergeDeep(base, over) {
  if (!isObj(over)) return base
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) if (v !== undefined) out[k] = isObj(v) && isObj(base?.[k]) ? mergeDeep(base[k], v) : v
  return out
}

export function shotProps(list, shot, { config, cut }) {
  const comp = shot.composition ?? 'Card'
  const t = config.timeline
  const props = { ...(list.defaults?.[comp] ?? {}), ...shot.props }
  // the voice's word times for this shot (yt audio times), unless the shot has its own
  const times = props.times ?? timesProp(config, shot.name)
  return {
    ...props,
    ...(times !== undefined ? { times } : {}),
    // the kit's token table from config motion (flat keys and motion.tokens), so a channel's numbers reach every scene
    tokens: props.tokens ?? tokensFromConfig(config.motion),
    theme: shot.engine === 'hyperframes' ? mergeDeep(config.look.motion, shot.props?.theme) : shot.props?.theme ?? config.look.motion,
    format: { width: cut?.width ?? t.width, height: cut?.height ?? t.height, fps: cut?.fps ?? t.fps },
  }
}
