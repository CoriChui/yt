// The paper edit: the story in words, for the owner to read before anything renders. One line per beat
// under its scene heading, at its timeline time (the same clock as lint and the FCPXML), with what the
// picture is and the voice line in full. Times are timeline times; source times say where in a recording.
import { cutHash } from './cut-hash.mjs'
import { readCut } from './cut.mjs'
import { fmtSource, fmtTimeline, timelineStarts } from './timeline.mjs'

const secs = (s) => `${s.toFixed(1)} s`

function picture(raw, b) {
  if (b.kind === 'placeholder') return `placeholder${raw.note ? ` (${raw.note})` : ''}`
  const speed = (raw.speed ?? 1) !== 1 ? ` at ${raw.speed}x` : ''
  const graphic = raw.type === 'graphic' ? 'graphic ' : ''
  return `${graphic}${b.src} ${fmtSource(b.inSec)}${speed}`
}

/** cut: the raw cut list. verify: verify's report.json rows ({ beat, status }), when there is one. */
export function paperEdit(cut, { config, verify = null } = {}) {
  if (!Array.isArray(cut.beats) || !cut.beats.length) throw new Error('the cut list has no beats')
  const read = readCut(cut, { config })
  const starts = timelineStarts(read)
  const status = new Map((verify ?? []).map((r) => [r.beat, r.status]))
  const out = [
    `# Paper edit: ${cut.name ?? 'cut'}`,
    '',
    `${cut.beats.length} beats, ${fmtTimeline(starts.at(-1).end)} long. Cut ${cutHash(cut).slice(0, 8)}. Times are timeline times.`,
  ]
  let scene
  read.beats.forEach((b, i) => {
    const raw = cut.beats[i]
    if ((raw.scene ?? '') !== scene) {
      scene = raw.scene ?? ''
      out.push('', `## ${scene || 'No scene'}`, '')
    }
    const parts = [picture(raw, b)]
    if (raw.evidence) parts.push(raw.evidence)
    let line = `- **${fmtTimeline(starts[i].start)}** beat ${i + 1} "${raw.label ?? ''}" (${secs(starts[i].end - starts[i].start)}): ${parts.join(', ')}.`
    if (raw.decisions?.length) line += ` Decisions ${raw.decisions.join(', ')}.`
    if (status.has(i + 1)) line += ` Verify: ${status.get(i + 1)}.`
    out.push(line, `  > ${String(raw.voice ?? '').trim() ? String(raw.voice).trim().replace(/\n+/g, ' ') : '(no voice line)'}`)
  })
  return out.join('\n') + '\n'
}
