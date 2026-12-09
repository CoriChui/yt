// Where guide voice lines go on the timeline, and the one wav they are mixed into. Shared by yt voice guide and the
// storyboard draft. The rule (from an animated story night, 2026-12-08, where it was done by hand three times):
//   a line starts at its slot (its beat's start plus voiceAt), the first line exactly there (an opening line at 0, no gap
//   added), and every later line no earlier than gapSec after the line before it ends, so two lines never overlap.
//   A line that ends after its slot (its beat, or the last beat of its voiceSpan) overruns, and says by how much.
// The mix is one ffmpeg run with -nostdin (an ffmpeg in a shell read loop otherwise eats the loop's input) and the inputs
// given as arguments, never a list file (a list with no trailing newline lost its last line).
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'

const r3 = (x) => Math.round(x * 1000) / 1000

/**
 * The slot of every voiced beat: [{ n (1-based beat), label, text, slotStart, slotEnd }]. read: readCut's result; raw: the
 * cut list. slotStart is the beat's timeline start plus voiceAt (or `lead` when the beat has none); slotEnd is the end of
 * the beat, or of the last beat its voiceSpan runs over.
 */
export function guideSlots(raw, read, { lead = 0 } = {}) {
  const starts = timelineStarts(read)
  const runs = voiceRuns(raw.beats)
  const out = []
  raw.beats.forEach((b, i) => {
    const text = typeof b?.voice === 'string' ? b.voice.trim() : ''
    if (!text) return
    const end = runs.groupEnd[i] >= 0 ? runs.groupEnd[i] : i
    out.push({ n: i + 1, label: b.label ?? '', text, slotStart: r3(starts[i].start + (b.voiceAt ?? lead)), slotEnd: r3(starts[end].end) })
  })
  return out
}

/**
 * Places lines that have their reading length: lines [{ slotStart, slotEnd, sec, ... }] in timeline order. Returns the
 * same lines with start, end, late (seconds after its slot start it had to wait) and over (seconds past its slot end, 0
 * when it fits).
 */
export function placeLines(lines, { gapSec = 0.2 } = {}) {
  let prevEnd = null
  return lines.map((l) => {
    const start = prevEnd === null ? l.slotStart : Math.max(l.slotStart, prevEnd + gapSec)
    const end = start + l.sec
    prevEnd = end
    return { ...l, start: r3(start), end: r3(end), late: r3(start - l.slotStart), over: r3(Math.max(0, end - l.slotEnd)) }
  })
}

/** One sentence per line that runs over its slot or had to start late, by timeline time. fmt(sec) prints a time. */
export function placementProblems(placed, fmt = (s) => `${s.toFixed(1)} s`) {
  return placed.flatMap((l) => {
    const said = []
    if (l.late > 0.0005) said.push(`starts ${l.late.toFixed(2)} s late, after the line before`)
    if (l.over > 0.0005) said.push(`runs ${l.over.toFixed(2)} s past its slot (ends ${fmt(l.end)}, the slot ends ${fmt(l.slotEnd)})`)
    return said.length ? [`beat ${l.n}${l.label ? ` "${l.label}"` : ''} at ${fmt(l.start)}: ${l.sec.toFixed(2)} s line in a ${(l.slotEnd - l.slotStart).toFixed(2)} s slot, ${said.join('; ')}`] : []
  })
}

/**
 * The ffmpeg arguments that mix placed lines (each { file, start }) into one 48 kHz stereo wav, padded to totalSec when
 * given. With no lines, totalSec of silence.
 */
export function mixArgs(placed, out, { totalSec = null } = {}) {
  const pad = totalSec ? `,apad=whole_dur=${totalSec.toFixed(3)}` : ''
  if (!placed.length) return ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`, '-t', String(totalSec ?? 1), '-c:a', 'pcm_s16le', out]
  const inputs = placed.flatMap((l) => ['-i', l.file])
  const parts = placed.map((l, k) => `[${k}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(l.start * 1000)}:all=1[a${k}]`)
  const mix = `${placed.map((_, k) => `[a${k}]`).join('')}amix=inputs=${placed.length}:normalize=0:dropout_transition=0${pad}[out]`
  return ['-nostdin', '-v', 'error', '-y', ...inputs, '-filter_complex', [...parts, mix].join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', out]
}
