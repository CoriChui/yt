// What one shot of the motion list gives its scene, before media are resolved: the composition's
// defaults, the shot's own props, the look from config (theme, unless the shot has its own) and the
// frame from the cut list (format), so every scene matches the timeline it goes into.

import { beatFrames, rawSpan } from '../../roughcut/lib/timeline.mjs'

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

export function shotProps(list, shot, { config, cut }) {
  const comp = shot.composition ?? 'Card'
  const t = config.timeline
  return {
    ...(list.defaults?.[comp] ?? {}),
    ...shot.props,
    theme: shot.props?.theme ?? config.look.motion,
    format: { width: cut?.width ?? t.width, height: cut?.height ?? t.height, fps: cut?.fps ?? t.fps },
  }
}
