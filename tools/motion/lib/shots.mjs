// What one shot of the motion list gives its scene, before media are resolved: the composition's
// defaults, the shot's own props, the look from config (theme, unless the shot has its own) and the
// frame from the cut list (format), the kit tokens from config motion and the voice's word times, so every scene matches the timeline it goes into.
// The backdrop (look.motion.backdrop) rides in the theme. A HyperFrames shot's own theme is merged over look.motion,
// so its look never needs fallback colours; a Remotion shot keeps its theme as given.

import { timesProp } from '../../audio/lib/word-times.mjs'
import { beatFrames, rawSpan } from '../../roughcut/lib/timeline.mjs'
import { isHfShot } from './engine.mjs'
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

// IntoTheScreen keeps the look as it was: the spec leaves it out of the phase-out
const OVERLAY_SKIP = new Set(['IntoTheScreen'])

/** The overlay (look.motion.hf without its note) a shot takes, or null: a Remotion shot (an explicit "engine": "remotion") and IntoTheScreen take none. */
function overlayFor(shot, comp, motion) {
  if (!isHfShot(shot) || OVERLAY_SKIP.has(comp)) return null
  const { why, ...overlay } = isObj(motion.hf) ? motion.hf : {}
  return overlay
}

/**
 * The look a shot draws with. look.motion.hf (the 06 Test run stage the owner picked on 2026-11-15) is laid over look.motion
 * for a HyperFrames kit shot, then the shot's own theme on top. A Remotion shot and IntoTheScreen never see the overlay, so
 * their props stay as they were. `grain` in the overlay is a token, not a look colour: it is read by shotProps and kept out
 * of the theme.
 */
export function lookFor(shot, comp, motion) {
  const { hf, ...base } = motion
  if (!isHfShot(shot)) return shot.props?.theme ?? base
  const { grain, ...overlay } = overlayFor(shot, comp, motion) ?? {}
  return mergeDeep(mergeDeep(base, overlay), shot.props?.theme)
}

/**
 * The shot's token table. A HyperFrames kit shot takes the overlay's grain (0 on the 06 stage) over the config's, whether the
 * table comes from config (flat keys or motion.tokens) or from the shot's own tokens; only a grain the shot's own tokens name
 * wins over it. Remotion and IntoTheScreen keep the config's grain.
 */
function tokensOf(shot, comp, props, config) {
  const base = props.tokens ?? tokensFromConfig(config.motion)
  const grain = overlayFor(shot, comp, config.look.motion)?.grain
  return grain === undefined || props.tokens?.grain !== undefined ? base : { ...base, grain }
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
    tokens: tokensOf(shot, comp, props, config),
    theme: lookFor(shot, comp, config.look.motion),
    format: { width: cut?.width ?? t.width, height: cut?.height ?? t.height, fps: cut?.fps ?? t.fps },
  }
}
