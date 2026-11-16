// The paper edit: the story in words, for the owner to read before anything renders. One line per beat
// under its scene heading, at its timeline time (the same clock as lint and the FCPXML), with what the
// picture is and the voice line in full. Times are timeline times; source times say where in a recording.
import { join } from 'node:path'

import { listDir } from '../../core/lib/short.mjs'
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

/** Where a list's paper edit goes: paper-edit.md in the Short's folder, else in the video folder. */
export const paperFile = (file, root) => join(listDir(file, root), 'paper-edit.md')

/**
 * cut: the raw cut list. verify: verify's report.json rows ({ beat, label, src, status }), when there is one.
 * A row counts only for the beat with its number, label and source, so a reordered cut never shows another
 * beat's status. motion: the parsed motion list, for the fingerprint.
 */
export function paperEdit(cut, { config, verify = null, motion = null } = {}) {
  if (!Array.isArray(cut.beats) || !cut.beats.length) throw new Error('the cut list has no beats')
  const read = readCut(cut, { config })
  const starts = timelineStarts(read)
  const rows = Array.isArray(verify) ? verify : []
  const statusOf = (raw, n) => rows.find((r) => r?.beat === n && r.label === String(raw.label ?? '') && (r.src ?? null) === (raw.src ?? null))?.status
  const out = [
    `# Paper edit: ${cut.name ?? 'cut'}`,
    '',
    `${cut.beats.length} beats, ${fmtTimeline(starts.at(-1).end)} long. Cut ${cutHash(cut, { motion }).slice(0, 8)}. Times are timeline times.`,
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
    const status = statusOf(raw, i + 1)
    if (status) line += ` Verify: ${status}.`
    out.push(line, `  > ${String(raw.voice ?? '').trim() ? String(raw.voice).trim().replace(/\n+/g, ' ') : '(no voice line)'}`)
  })
  return out.join('\n') + '\n'
}
