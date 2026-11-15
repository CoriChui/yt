// The booth's lines, from yt's own cut: one line per beat with a voice line, in the order and with the text retime uses
// (voicedBeats). A line is read at its beat's start plus voiceAt (else audio.lead) and must end by the beat's end minus audio.tail.
// A run-on line (lib/voice-runs.mjs) ends by its group's end instead. A pair is read in one breath: the first half's slot ends at
// the cut (joinsNext, no tail) and the second half's starts there (continues, no lead), and the page draws the two as one card.
import { voicedBeats } from '../../audio/lib/retime.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { slug } from './lines.mjs'

const r3 = (x) => +x.toFixed(3)

/**
 * The lines of a cut: [{ n, beat, label, slug, text, slotStart, slotEnd, joinsNext?, continues? }] (timeline seconds). The slug is the label's head
 * ("TOOLS 5: what came back" -> "tools-5"), made unique with a number when two beats share one. A slot is at least 0.5 s.
 */
export function boothLines(raw, { config }) {
  const cut = readCut(raw, { config })
  const starts = timelineStarts(cut)
  const lead = config.audio?.lead ?? 0.25
  const tail = config.audio?.tail ?? 0.3
  const used = new Set()
  const runs = voiceRuns(raw.beats)
  return voicedBeats(raw.beats).map((v, k) => {
    const b = cut.beats[v.i]
    const continues = runs.continues[v.i] >= 0
    const joinsNext = runs.continuedBy[v.i] >= 0
    const slotStart = continues ? starts[v.i].start : starts[v.i].start + (b.voiceAt ?? lead)
    const slotEnd = Math.max(starts[Math.max(v.i, runs.groupEnd[v.i])].end - (joinsNext ? 0 : tail), slotStart + 0.5)
    const base = slug(b.label)
    let name = base
    for (let c = 2; used.has(name); c++) name = `${base}-${c}`
    used.add(name)
    return { n: k + 1, beat: v.i + 1, label: b.label, slug: name, text: v.voice, slotStart: r3(slotStart), slotEnd: r3(slotEnd), ...(joinsNext ? { joinsNext } : {}), ...(continues ? { continues } : {}) }
  })
}

/** The seconds the cut runs on the timeline. */
export function cutSeconds(raw, { config }) {
  const starts = timelineStarts(readCut(raw, { config }))
  return starts.length ? starts[starts.length - 1].end : 0
}
