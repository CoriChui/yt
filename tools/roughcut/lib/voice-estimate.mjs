// One formula for where a voice line ends: the line starts at voiceAt (else the lead), then takes
// spokenWords at wpm. The meme beats and the storyboard timeline both use it.
import { spokenWords } from './story.mjs'
import { timelineStarts } from './timeline.mjs'
import { voiceRuns } from './voice-runs.mjs'

const DEFAULT_WPM = 165
const DEFAULT_LEAD = 0.25
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const goodWpm = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_WPM)

/** Timeline second where the beat's voice line ends, or null when the beat has no voice line. */
export function voiceEnd(rawBeat, start, { wpm, lead } = {}) {
  const line = String(rawBeat?.voice ?? '').replace(/\s+/g, ' ').trim()
  if (!line) return null
  return start + num(rawBeat.voiceAt, num(lead, DEFAULT_LEAD)) + (spokenWords(line) * 60) / goodWpm(wpm)
}

/**
 * One entry per beat: null with no voice line, else { n, start, end, lineStart, beatEnd, over }.
 * start is the beat start, lineStart is where the line starts, over is how far the line runs past the beat.
 */
export function estimateVoice(raw, read, { config } = {}) {
  const wpm = config?.preview?.voice?.wpm
  const lead = config?.audio?.lead
  const starts = timelineStarts(read)
  const runs = voiceRuns(raw.beats)
  return raw.beats.map((b, i) => {
    // a run-on line (voiceSpan) has its whole group's time: beatEnd is the group's end
    const { start } = starts[i]
    const beatEnd = starts[Math.max(i, runs.groupEnd[i])].end
    const end = voiceEnd(b, start, { wpm, lead })
    if (end === null) return null
    const lineStart = start + num(b.voiceAt, num(lead, DEFAULT_LEAD))
    return { n: i + 1, start, end, lineStart, beatEnd, over: Math.max(0, end - beatEnd) }
  })
}
