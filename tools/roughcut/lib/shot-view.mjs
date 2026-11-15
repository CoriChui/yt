// A motion shot as the QA rules read it: its props with the list's defaults for its scene. A HyperFrames shot also carries what its
// scene resolves at render time (the token table, the voice's word times, the look), so a rule reads the times and the face the page
// plays with (tools/motion/lib/shots.mjs shotProps). A Remotion shot is left as it always was.
import { shotProps } from '../../motion/lib/shots.mjs'
import { isHf } from './qa-guards.mjs'

/** shot: one entry of the motion list; list: the motion list (defaults); env: { config, cut } for the HyperFrames resolution. */
export function shotView(list, shot, env = {}) {
  const comp = shot.composition ?? 'Card'
  const props = { ...(list?.defaults?.[comp] ?? {}), ...shot.props }
  if (!isHf(shot) || !env.config) return { ...shot, props }
  try {
    const { tokens, times, theme } = shotProps(list ?? {}, shot, { config: env.config, cut: env.cut })
    return { ...shot, props, tokens, ...(times !== undefined ? { times } : {}), look: theme }
  } catch {
    return { ...shot, props }
  }
}
