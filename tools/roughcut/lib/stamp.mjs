// Which cut list a derived file was made from. Every preview, import file and report the framework writes
// carries the fingerprint of the cut list it came from; a step that shows or imports one checks it first
// and refuses a stale one, so the owner never reviews a picture that no longer matches the cut list.
//
// The fingerprint is cut-hash.mjs (what the viewer sees and hears; labels and notes left out), the same one
// the storyboard approval uses. Tidying the cut list does not make a preview stale; changing a beat, a
// recording, the music or a motion shot does. A preview's burned-in beat label is not part of the picture
// a viewer is judging, so a renamed label is not worth a rebuild.
//
// A file gets its stamp in a sidecar, <file>.cut-stamp.json, because an mp4 would have to be written again
// to carry metadata. Later tools (a sketch preview, a beat loop) call cutStamp, writeStamp and checkStamp.
import fs from 'node:fs'
import path from 'node:path'

import { cutHash } from './cut-hash.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { motionListFor } from './shot-beats.mjs'

/** The stamp of a cut list as raw JSON. motion: the parsed motion list, or null. fps: config timeline.fps (for a cut list with none). */
export const cutStamp = (raw, { motion = null, fps = null } = {}) => cutHash(raw, { motion, fps })

// the video's timeline frame rate from its config, for a cut list that gives none; read once per video folder
const fpsByRoot = new Map()
function timelineFps(raw, root) {
  if (Number.isInteger(raw?.fps) && raw.fps > 0) return raw.fps
  if (!root) return null
  if (!fpsByRoot.has(root)) {
    let fps = null
    try { fps = loadConfig(root).config?.timeline?.fps ?? null } catch { /* no config: the default */ }
    fpsByRoot.set(root, fps)
  }
  return fpsByRoot.get(root)
}

/** The stamp of a cut list file, with the motion list that sits next to it or in the video folder. */
export function cutStampOf({ raw, file, root = null }) {
  return cutStamp(raw, { motion: motionListFor(file, root)?.list ?? null, fps: timelineFps(raw, root) })
}

export const stampPath = (file) => `${file}.cut-stamp.json`

/**
 * The clock a preview's beats are timed by: each beat its whole frames on the timeline (lib/timeline.mjs previewSpans).
 * yt cut preview writes it into the stamp; a preview stamped without it was cut to durSec/speed and drifts from the
 * timeline by up to about 1 s, so a step that times things against a preview passes clock and refuses one without it.
 * It sits beside the cut hash, never in it: the cut did not change.
 */
export const PREVIEW_CLOCK = 'frames'
/** The reason a preview stamped without the clock is refused, naming what it is and the command that makes it again. */
export const oldClock = (what, fix) => `${what} was built on the old clock; rebuild it with ${fix}`

/** Writes the stamp beside a derived file. clock: PREVIEW_CLOCK for a preview. voiceless: a preview made with no voice track at all. */
export function writeStamp(file, stamp, { cut = null, now = new Date(), clock = null, voiceless = false, shortCaptions = null, unfocused = null } = {}) {
  fs.writeFileSync(stampPath(file), JSON.stringify({ cutHash: stamp, cut: cut ? path.basename(cut) : null, at: now.toISOString(), ...(clock ? { clock } : {}), ...(voiceless ? { voiceless: true } : {}), ...(shortCaptions === null ? {} : { shortCaptions }), ...(unfocused === null ? {} : { unfocused }) }) + '\n')
}

/** The stamp beside a file: { cutHash, cut, at }, or null when there is none or it cannot be read. */
export function readStamp(file) {
  try {
    const s = JSON.parse(fs.readFileSync(stampPath(file), 'utf8'))
    return typeof s?.cutHash === 'string' ? s : null
  } catch {
    return null
  }
}

/**
 * The reason a derived file does not match the current cut list, or null when it does. fix: the command that makes it again.
 * clock: the clock the file must be timed by (PREVIEW_CLOCK for a preview); a stamp without it gets oldClock(what, fix).
 */
export function checkStamp(file, current, { fix, what = path.basename(file), clock = null } = {}) {
  const s = readStamp(file)
  if (!s) return `${what} has no cut stamp (made before stamps, or by hand), so it cannot be shown to match the cut list; rebuild it with ${fix}`
  if (s.cutHash !== current) return `${what} was made from a different cut list (stamp ${s.cutHash.slice(0, 8)}, the cut list now ${current.slice(0, 8)}); rebuild it with ${fix}`
  if (clock && s.clock !== clock) return oldClock(what, fix)
  return null
}
