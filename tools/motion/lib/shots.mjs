// What one shot of the motion list gives its scene, before media are resolved: the composition's
// defaults, the shot's own props, the look from config (theme, unless the shot has its own) and the
// frame from the cut list (format), the kit tokens from config motion and the voice's word times, so every scene matches the timeline it goes into.
// The backdrop (look.motion.backdrop) rides in the theme. A shot's own theme is merged over look.motion,
// so its look never needs fallback colours.

import { timesProp } from '../../audio/lib/word-times.mjs'
import { shotBeatIndex } from '../../roughcut/lib/shot-beats.mjs'
import { beatFrames, rawSpan } from '../../roughcut/lib/timeline.mjs'
import { isHfShot } from './engine.mjs'
import { isPortrait, portraitOf } from './portrait.mjs'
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

/** The overlay (look.motion.hf without its note) a shot takes, or null: IntoTheScreen takes none. */
function overlayFor(shot, comp, motion) {
  if (!isHfShot(shot) || OVERLAY_SKIP.has(comp)) return null
  const { why, ...overlay } = isObj(motion.hf) ? motion.hf : {}
  return overlay
}

/**
 * The look a shot draws with. look.motion.hf (the 06 Test run stage the owner picked on 2026-11-15) is laid over look.motion
 * for a HyperFrames kit shot, then the shot's own theme on top. IntoTheScreen never sees the overlay, so
 * its props stay as they were. `grain` in the overlay is a token, not a look colour: it is read by shotProps and kept out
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
 * wins over it. IntoTheScreen keeps the config's grain.
 */
function tokensOf(shot, comp, props, config) {
  const base = props.tokens ?? tokensFromConfig(config.motion)
  const grain = overlayFor(shot, comp, config.look.motion)?.grain
  return grain === undefined || props.tokens?.grain !== undefined ? base : { ...base, grain }
}

/** The 0-based index of the cut-list beat a shot draws, linked the way the cut's checks link it (shotsByBeat), or -1. */
const beatIndex = (shot, cut) => shotBeatIndex(shot, cut?.beats ?? [], cut?.media ?? null)

/** The index of the beat that starts the section beat `i` is in (the last beat at or before it with a `section`), or -1. */
function sectionStart(i, cut) {
  for (let j = i; j >= 0; j--) if (typeof cut.beats[j]?.section === 'string' && cut.beats[j].section.trim()) return j
  return -1
}

// the shots that can print the section rules: the kit pages (IntoTheScreen has none)
const printsRules = shot => isHfShot(shot) && !OVERLAY_SKIP.has(shot.composition ?? 'Card')

/**
 * Whether `shot` is the first kit shot of its section: a cut-list beat with `section: "<name>"` starts a section, which
 * runs to the next such beat. Of the kit shots whose beat is in one section, the one on the earliest beat prints the
 * section rules (list order breaks a tie). A shot with no beat, or a beat before any section, is in none.
 */
export function firstOfSection(list, shot, cut) {
  if (!cut?.beats || !printsRules(shot)) return false
  const at = beatIndex(shot, cut)
  const start = at < 0 ? -1 : sectionStart(at, cut)
  if (start < 0) return false
  const mine = list.shots.indexOf(shot)
  return !list.shots.some((o, k) => {
    if (o === shot || !printsRules(o)) return false
    const b = beatIndex(o, cut)
    return b >= 0 && sectionStart(b, cut) === start && (b < at || (b === at && k < mine))
  })
}

/**
 * Why a shot may not carry a `rules` prop, as a sentence, or null: the rules come from the cut list's sections only, never from
 * the shot's props or the motion list's defaults for its composition.
 */
export function rulesPropProblem(shot, list = null) {
  if (shot?.props?.rules !== undefined) return `${shot.name}: rules comes from the cut list (a beat's section), never from a shot's props`
  if (list?.defaults?.[shot?.composition ?? 'Card']?.rules !== undefined) return `${shot.name}: rules comes from the cut list (a beat's section), never from the motion list's defaults`
  return null
}

export function shotProps(list, shot, { config, cut }) {
  const comp = shot.composition ?? 'Card'
  const t = config.timeline
  // rules is never the shot's own (rulesPropProblem refuses one): it is true on a section's first shot only
  const { rules: _own, ...props } = { ...(list.defaults?.[comp] ?? {}), ...shot.props }
  const format = { width: cut?.width ?? t.width, height: cut?.height ?? t.height, fps: cut?.fps ?? t.fps }
  // a portrait frame (a Short) prints no section rules, and its scenes read the vertical look from config shorts
  const portrait = isPortrait(format)
  const rules = !portrait && firstOfSection(list, shot, cut)
  // the voice's word times for this shot (yt audio times), unless the shot has its own
  const times = props.times ?? timesProp(config, shot.name)
  return {
    ...props,
    ...(times !== undefined ? { times } : {}),
    ...(rules ? { rules: true } : {}),
    // the kit's token table from config motion (flat keys and motion.tokens), so a channel's numbers reach every scene
    tokens: tokensOf(shot, comp, props, config),
    theme: lookFor(shot, comp, config.look.motion),
    // the video's one ease and durations (video.json motionStyle): the render warns about a designed shot that strays from them
    ...(config.motionStyle ? { motionStyle: config.motionStyle } : {}),
    format,
    ...(portrait ? { portrait: portraitOf(config) } : {}),
  }
}
