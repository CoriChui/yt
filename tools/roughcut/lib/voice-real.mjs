// The heard voice on the cut's timeline, for the story checks that would otherwise estimate it from word counts.
// realVoiceIntervals reads the saved timing (yt audio retime) and places each line's own words, first to last, on the
// timeline: { [beatNumber]: [fromSec, toSec] }. It returns null when there is no real voice timed, and leaves out any
// beat whose line changed since (the check falls back to the estimate for that beat only).
import { loadTiming, matchSpans, voicePieces } from '../../audio/lib/retime.mjs'
import { voiceFile } from './voice-mix.mjs'
import { readCut } from './cut.mjs'

export function realVoiceIntervals(raw, { config, root }) {
  if (!config?.voice?.file || !config.paths?.output) return null
  let timing
  try {
    timing = loadTiming(config, { voiceFile: voiceFile({ root, config }) })
  } catch {
    return null // a stale or missing timing is retime-check's to report, not the story's
  }
  if (!timing) return null
  const a = config.audio ?? {}
  const beats = raw.beats ?? []
  const voiced = beats.map((b, i) => ({ i, voice: String(b.voice ?? '').replace(/\s+/g, ' ').trim() })).filter((x) => x.voice)
  // per beat: take the saved span when the k-th voiced line is still the same text
  let saved = timing.spans
  const usable = voiced.every((v, k) => saved[k] && String(saved[k].voice ?? '').replace(/\s+/g, ' ').trim() === v.voice) && saved.length === voiced.length
  try {
    if (!usable) {
      // keep only the unchanged lines, placed as they were saved
      if (saved.length !== voiced.length) return null
      saved = saved.map((s, k) => (String(s.voice ?? '').replace(/\s+/g, ' ').trim() === voiced[k].voice ? s : { ...s, from: null, to: null }))
      const read = readCut(raw, { config })
      const spans = saved.map((s, k) => ({ ...s, beat: voiced[k].i + 1 }))
      return intervals(raw, read, spans, timing, a)
    }
    const spans = matchSpans(raw, saved, { config })
    return intervals(raw, readCut(raw, { config }), spans, timing, a)
  } catch {
    return null
  }
}

function intervals(raw, read, spans, timing, a) {
  const pieces = voicePieces(raw, read, spans, { lead: timing.lead ?? a.lead, tail: timing.tail ?? a.tail, joinGap: a.joinGapSec })
  const out = {}
  for (const p of pieces) out[p.beat] = [p.toTimeline(p.from), p.toTimeline(p.to)]
  return Object.keys(out).length ? out : null
}
