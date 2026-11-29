// own-sound-missing: a beat marked ownSound wants its own recording's sound. A Short mutes every clip and brings that sound back
// through a music cue that plays the beat's own file over the beat (from the beat to the beat). A muted ownSound beat with no
// such cue is silent: the real-miami causeway lost its city sound when a music rewrite dropped the cue.

/** Lint problems, one per muted ownSound beat no music cue of its own file covers. where(i): the text that places beat i. */
export function ownSoundCueProblems(raw, where) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const cues = Array.isArray(raw?.music) ? raw.music : []
  return beats.flatMap((b, i) => {
    if (b?.ownSound !== true || b.mute !== true || b.src === undefined || b.placeholder !== undefined) return []
    const n = i + 1
    if (cues.some((c) => c?.src === b.src && c.from <= n && n <= (c.to ?? c.from))) return []
    return [`${where(i)}: own-sound-missing: marked ownSound but muted, and no music cue plays "${b.src}" over it, so the beat is silent. Add { "src": "${b.src}", "from": ${n}, "to": ${n}, "in": <the beat's in> } to music, or take mute off the beat`]
  })
}
