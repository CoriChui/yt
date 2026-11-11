// The cut's beats as the meme suggester sees them: timeline times, the voice line and where it ends.
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { voicePlan } from '../../roughcut/lib/voice-mix.mjs'

const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length

// The voice plan when the voice is timed, else null (no voice file, or not timed yet).
function timedPieces(raw, read, { config, root, plan }) {
  try {
    return (plan ?? voicePlan)({ root, config, raw }, read)?.pieces ?? null
  } catch {
    return null
  }
}

/**
 * [{ n, label, start, end, voice, voiceEnd, shows, peak, evidence, meme }], times in timeline seconds.
 * voiceEnd = start + voiceAt + spoken length: from the voice plan pieces when the voice is timed,
 * else from the word count at config.preview.voice.wpm. It is null for a beat with no voice line.
 */
export function memeBeats(raw, read, { config, root = null, plan = null }) {
  const starts = timelineStarts(read)
  const pieces = timedPieces(raw, read, { config, root, plan })
  const wpm = config.preview?.voice?.wpm ?? 165
  return raw.beats.map((b, i) => {
    const voice = String(b.voice ?? '').replace(/\s+/g, ' ').trim() || null
    let voiceEnd = null
    if (voice) {
      const piece = pieces?.find((p) => p.beat === i + 1)
      const spoken = piece ? piece.to - piece.from : (words(voice) * 60) / wpm
      voiceEnd = starts[i].start + (b.voiceAt ?? 0) + spoken
    }
    return {
      n: i + 1,
      label: String(b.label ?? ''),
      start: starts[i].start,
      end: starts[i].end,
      voice,
      voiceEnd,
      shows: b.shows ?? null,
      peak: b.peak ?? null,
      evidence: b.evidence ?? null,
      meme: b.meme ?? null,
    }
  })
}
