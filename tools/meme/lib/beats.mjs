// The cut's beats as the meme suggester sees them: timeline times, the voice line and where it ends.
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { voiceEnd as estimateEnd } from '../../roughcut/lib/voice-estimate.mjs'
import { voicePlan } from '../../roughcut/lib/voice-mix.mjs'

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
 * voiceEnd: where the voice piece ends on the timeline when the voice is timed, else start + voiceAt (default
 * config.audio.lead) + the spoken word count (numerals as words) at config.preview.voice.wpm. It is null for a beat with no voice line.
 */
export function memeBeats(raw, read, { config, root = null, plan = null }) {
  const starts = timelineStarts(read)
  const pieces = timedPieces(raw, read, { config, root, plan })
  const wpm = config.preview?.voice?.wpm ?? 165
  const lead = config.audio?.lead ?? 0.25
  return raw.beats.map((b, i) => {
    const voice = String(b.voice ?? '').replace(/\s+/g, ' ').trim() || null
    let voiceEnd = null
    if (voice) {
      const piece = pieces?.find((p) => p.beat === i + 1)
      // a timed piece knows where it ends on the timeline; else the line starts at voiceAt, or the lead, as retime does
      voiceEnd = piece ? piece.toTimeline(piece.to) : estimateEnd(b, starts[i].start, { wpm, lead })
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
