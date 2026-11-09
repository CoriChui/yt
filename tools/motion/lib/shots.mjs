// What one shot of the motion list gives its scene, before media are resolved: the composition's
// defaults, the shot's own props, the look from config (theme) and the frame from the cut list
// (format), so every scene matches the timeline it goes into.

/** props.seconds, else the length of the cut-list beat the shot names (1-based number or label start). */
export function lengthOf(shot, props, cut) {
  if (props.seconds !== undefined) return props.seconds
  if (shot.beat === undefined) throw new Error(`${shot.name}: no length (props.seconds or a cut-list beat)`)
  const beats = cut?.beats ?? []
  const b = typeof shot.beat === 'number' ? beats[shot.beat - 1] : beats.find(x => String(x.label ?? '').startsWith(shot.beat))
  if (!b) throw new Error(`${shot.name}: no beat ${shot.beat} in the cut list`)
  return (b.dur ?? b.placeholder) / (b.speed ?? 1)
}

export function shotProps(list, shot, { config, cut }) {
  const comp = shot.composition ?? 'Card'
  const t = config.timeline
  return {
    ...(list.defaults?.[comp] ?? {}),
    ...shot.props,
    theme: config.look.motion,
    format: { width: cut?.width ?? t.width, height: cut?.height ?? t.height, fps: cut?.fps ?? t.fps },
  }
}
