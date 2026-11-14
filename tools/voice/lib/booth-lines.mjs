// The booth's lines, from yt's own cut: one line per beat with a voice line, in the order and with the text retime uses
// (voicedBeats). A line is read at its beat's start plus voiceAt (else audio.lead) and must end by the beat's end minus audio.tail.
import { voicedBeats } from '../../audio/lib/retime.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { slug } from './lines.mjs'

const r3 = (x) => +x.toFixed(3)

/**
 * The lines of a cut: [{ n, beat, label, slug, text, slotStart, slotEnd }] (timeline seconds). The slug is the label's head
 * ("TOOLS 5: what came back" -> "tools-5"), made unique with a number when two beats share one. A slot is at least 0.5 s.
 */
export function boothLines(raw, { config }) {
  const cut = readCut(raw, { config })
  const starts = timelineStarts(cut)
  const lead = config.audio?.lead ?? 0.25
  const tail = config.audio?.tail ?? 0.3
  const used = new Set()
  return voicedBeats(raw.beats).map((v, k) => {
    const b = cut.beats[v.i]
    const slotStart = starts[v.i].start + (b.voiceAt ?? lead)
    const slotEnd = Math.max(starts[v.i].end - tail, slotStart + 0.5)
    const base = slug(b.label)
    let name = base
    for (let c = 2; used.has(name); c++) name = `${base}-${c}`
    used.add(name)
    return { n: k + 1, beat: v.i + 1, label: b.label, slug: name, text: v.voice, slotStart: r3(slotStart), slotEnd: r3(slotEnd) }
  })
}

/** The seconds the cut runs on the timeline. */
export function cutSeconds(raw, { config }) {
  const starts = timelineStarts(readCut(raw, { config }))
  return starts.length ? starts[starts.length - 1].end : 0
}
