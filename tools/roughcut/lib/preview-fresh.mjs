// Is the preview on disk from the cut list as it is now? One answer for yt cut qa, yt doctor and yt flow, so a preview
// older than the cut is never read or shown as current. The stamp is lib/stamp.mjs; this adds who built it and when.
import fs from 'node:fs'
import path from 'node:path'

import { PREVIEW_CLOCK, checkStamp, cutStampOf, oldClock, readStamp } from './stamp.mjs'

export const PREVIEW_FIX = 'yt cut preview --focus --for-review'

const mtime = (f) => (f && fs.existsSync(f) ? fs.statSync(f).mtimeMs : null)

/** When the preview was built: the stamp's time, else the file's; null when neither is readable. */
export function previewBuiltAt(file) {
  const at = readStamp(file)?.at
  const d = at ? new Date(at) : new Date(mtime(file) ?? NaN)
  return Number.isNaN(d.getTime()) ? null : d
}

/** HH:MM of a date, or a plain phrase when there is none. */
export const hhmm = (d) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : 'at an unknown time')

/**
 * Why the preview must not be read, or null: the file exists and its stamp is missing or from another cut list.
 * allowUnstamped: a file with no stamp at all is let through (only a stamp from another cut list refuses). Returns { reason, builtAt }. (A preview on the old clock is a separate fault the callers already handle.)
 */
export function stalePreview(file, stamp, { allowUnstamped = false } = {}) {
  if (!fs.existsSync(file)) return null
  if (allowUnstamped && !readStamp(file)) return null
  const wrong = checkStamp(file, stamp, { fix: PREVIEW_FIX, what: 'the preview' })
  if (!wrong || !/cut stamp|different cut list/.test(wrong)) return null
  return { reason: wrong, builtAt: previewBuiltAt(file) }
}

/** The newest preview of the cut (the focus one first, as yt cut qa picks it), judged against the cut list now. */
export function previewState({ raw, file, root, config }) {
  const base = path.join(config.paths.output, 'preview', path.basename(file, '.json'))
  const found = [`${base}-focus.mp4`, `${base}.mp4`].find((f) => fs.existsSync(f))
  if (!found) return { state: 'none', file: null }
  const stale = stalePreview(found, cutStampOf({ raw, file, root }))
  return stale ? { state: 'stale', file: found, ...stale } : { state: 'fresh', file: found, builtAt: previewBuiltAt(found) }
}

/** The warning line for a stale preview, or null. */
export function staleLine(p) {
  return p.state === 'stale' ? `preview is stale: ${path.basename(p.file)} was built ${hhmm(p.builtAt)} from an older cut; run ${PREVIEW_FIX}` : null
}

export { PREVIEW_CLOCK, oldClock }

/** previewState for the video folder's own cut.json; 'none' when there is no cut list or no preview. */
export function previewStateOf(root, config) {
  const file = path.join(root, 'cut.json')
  try {
    return previewState({ raw: JSON.parse(fs.readFileSync(file, 'utf8')), file, root, config })
  } catch {
    return { state: 'none', file: null }
  }
}
