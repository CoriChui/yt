// The contact sheet of a built cut (yt storyboard --built): one frame per beat from the built preview, with
// the beat number and the timeline time on the tile, and one image per 12 beats (config storyboard.sheetBeats).
// The plain storyboard shows source frames before anything is built; this shows what the cut really looks
// like now, so the critic can read twelve beats in one look. It never writes the approval record.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readCut } from '../../roughcut/lib/cut.mjs'
import { PREVIEW_CLOCK, checkStamp, cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { fmtTimeline, previewSpans, timelineStarts } from '../../roughcut/lib/timeline.mjs'

export const SHEET_BEATS = 12

/**
 * The built preview for a cut: the focus preview when there is one, else the plain one, as yt cut qa picks it.
 * Returns { file } or { problem } (none made yet, or made from another cut list).
 */
export function builtPreview({ config, file, raw, root }) {
  const base = file.replace(/^.*\//, '').replace(/\.json$/, '')
  const dir = join(config.paths.output, 'preview')
  const found = [join(dir, `${base}-focus.mp4`), join(dir, `${base}.mp4`)].find((f) => existsSync(f))
  if (!found) return { problem: `no preview of ${base} in ${dir}: run yt cut preview (or yt build) first` }
  const problem = checkStamp(found, cutStampOf({ raw, file, root }), { fix: 'yt cut preview', clock: PREVIEW_CLOCK })
  return problem ? { problem } : { file: found }
}

/**
 * One entry per beat: { beat, source, t (seconds into the preview: the middle of the beat), time (timeline start of the beat) }.
 * A beat plays on the preview where previewSpans puts it: its whole frames on the timeline, retimed beats included.
 */
export function builtPlan(raw, { config, previewFile }) {
  const read = readCut(raw, { config })
  const starts = timelineStarts(read)
  const spans = previewSpans(read)
  return read.beats.map((b, i) => ({ beat: i + 1, kind: 'built', source: previewFile, t: spans[i].start + spans[i].len / 2, time: fmtTimeline(starts[i].start), len: starts[i].end - starts[i].start, label: raw.beats[i].label ?? '' }))
}

/** Tiles for the sheet from planned, extracted frames: no voice line, the caption is the beat and the time only. */
export const builtTiles = (items) => items.map((t) => ({ voice: '', scene: '', evidence: '', kind: 'footage', ...t }))

/** Splits a list into runs of n. */
export function chunk(list, n = SHEET_BEATS) {
  const out = []
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n))
  return out
}

/** The image files for `count` images: cut-built.png for one, cut-built-1.png and on for more. */
export const sheetNames = (dir, base, count) => (count === 1 ? [join(dir, `${base}-built.png`)] : Array.from({ length: count }, (_, i) => join(dir, `${base}-built-${i + 1}.png`)))
