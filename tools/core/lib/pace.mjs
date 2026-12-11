// A video's pace: how fast it cuts. The owner picks it per video (yt pace set); the numbers behind each level live in
// config story.paces (config/defaults.json). With no pick the story check warns and uses the fallback.
export const PACE_LEVELS = ['fast', 'medium', 'slow']

/** { level, set, thresholds, why, meaning }: the video's pace from its merged config. `set` is false on the fallback. */
export function resolvePace(config) {
  const defs = config?.story?.paces ?? {}
  const levels = defs.levels ?? {}
  const set = PACE_LEVELS.includes(config?.pace)
  const level = set ? config.pace : (PACE_LEVELS.includes(defs.fallback) ? defs.fallback : 'medium')
  return { level, set, thresholds: levels[level]?.thresholds ?? {}, meaning: levels[level]?.meaning ?? null, why: config?.paceWhy ?? null }
}

/** One line about the pace for a status readout. */
export function paceLine(config) {
  const p = resolvePace(config)
  return p.set ? `pace: ${p.level}${p.why ? ` (${p.why})` : ''}` : `pace: not picked, the story check uses ${p.level}. Ask the owner: yt pace`
}
