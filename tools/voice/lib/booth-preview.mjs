// The cut's preview the booth plays while the owner records: it must have no voice track. A preview with the `say` draft voice (or
// the recording) on it would talk over the owner and land in the take. Music and effects are fine. `yt cut preview --no-voice`
// makes it (<output>/preview/<cut>-novoice.mp4, stamped voiceless); the booth finds it and refuses anything else.
import fs from 'node:fs'
import path from 'node:path'

import { PREVIEW_CLOCK, checkStamp, cutStampOf, readStamp } from '../../roughcut/lib/stamp.mjs'

export const FIX = 'yt cut preview --no-voice'

/**
 * The voiceless preview of this cut: the file path. Throws the reason, with the command that makes it, when there is none, when
 * the one there is stale (made from another cut list, or on the old clock), or when it was not made with --no-voice. A preview
 * made with a voice (<cut>.mp4, <cut>-focus.mp4) is never used, and the message says so when that is all there is.
 */
export function voicelessPreview({ root, config, file, raw }) {
  const base = path.join(config.paths.output, 'preview', path.basename(file, '.json'))
  const stamp = cutStampOf({ raw, file, root })
  const found = [`${base}-focus-novoice.mp4`, `${base}-novoice.mp4`].filter((f) => fs.existsSync(f))
  const reasons = []
  for (const f of found) {
    const what = path.basename(f)
    const stale = checkStamp(f, stamp, { fix: f.includes('-focus') ? `${FIX} --focus` : FIX, what, clock: PREVIEW_CLOCK })
    if (stale) reasons.push(stale)
    else if (readStamp(f)?.voiceless !== true) reasons.push(`${what} is not marked as made without a voice track; rebuild it with ${FIX}`)
    else return f
  }
  if (reasons.length) throw new Error(reasons[0])
  const voiced = [`${base}-focus.mp4`, `${base}.mp4`].some((f) => fs.existsSync(f))
  throw new Error(voiced
    ? `the cut's preview has a voice track, and the booth must play one without (it would talk over the recording); make it with: ${FIX}`
    : `there is no preview of this cut without a voice track yet; make it with: ${FIX}`)
}
