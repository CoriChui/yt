// Which clips of the Resolve timeline already imported must change for the cut as it is now, and which build can
// leave the timeline alone. Resolve's scripting API can swap the media of a media-pool item (MediaPoolItem:ReplaceClip),
// and every timeline clip of that item then plays the new file with the same in, out and place. It has no safe way to
// ripple, trim or re-time a clip, and none to change the audio lanes. So only a beat whose rendered file changed, with the
// same in point and the same length, is patched in place; anything else is a full import (a new timeline).
// A state is what one import left in Resolve: { timeline, project, fps, width, height, audio, beats: [{ file, id, inSec, durFrames }] }.
// id is the content id of the file (contentId): unchanged media matches across builds whatever build-stamped folder it sits in.
import crypto from 'node:crypto'
import fs from 'node:fs'

const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)

/**
 * A content id for a media file: its size and a hash of its bytes, so a copy of the same file in another build-stamped
 * folder (clips-MMDD-HHMM) has the same id and a real change does not. A file up to 64 MB is hashed whole. A bigger one is
 * hashed at 32 evenly spaced 1 MB windows plus its head and tail, which keeps a build fast; a wrong match would put a stale
 * picture in the timeline, so the whole-file hash is the default and sampling only the large-file shortcut. A name that is
 * not a file on disk is its own id.
 */
export function contentId(file) {
  let st
  try { st = fs.statSync(file) } catch { return String(file) }
  if (!st.isFile()) return String(file)
  const h = crypto.createHash('sha256').update(String(st.size))
  const fd = fs.openSync(file, 'r')
  const read = (pos, len) => { const buf = Buffer.alloc(Math.min(len, st.size - pos)); const n = fs.readSync(fd, buf, 0, buf.length, pos); h.update(buf.subarray(0, n)) }
  try {
    const WHOLE = 64 * 1024 * 1024
    if (st.size <= WHOLE) {
      for (let pos = 0; pos < st.size; pos += 8 * 1024 * 1024) read(pos, 8 * 1024 * 1024)
    } else {
      const W = 1024 * 1024
      const spots = new Set([0, st.size - 4 * W])
      for (let i = 0; i < 32; i++) spots.add(Math.floor(((st.size - W) * i) / 31))
      for (const pos of [...spots].sort((x, y) => x - y)) read(pos, i4(pos, st.size, W))
    }
  } finally { fs.closeSync(fd) }
  return `${st.size}-${h.digest('hex').slice(0, 16)}`
}
const i4 = (pos, size, w) => (pos === size - 4 * w ? 4 * w : w)

/**
 * The state of a built timeline. beats: [{ file, inSec, durFrames }] in order (file: the media the beat's clip plays);
 * audioFiles: every file on the audio lanes and the caption overlay (voice, music, clip sound, cues, captions), with
 * the frame each starts at, in any order.
 */
export function stateOf({ timeline, project, fps, width, height, beats, audioFiles = [], idOf = contentId }) {
  return {
    timeline, project, fps, width, height,
    beats: beats.map((b) => ({ file: b.file, id: idOf(b.file), inSec: Math.round((b.inSec ?? 0) * 1000) / 1000, durFrames: b.durFrames })),
    audio: sha([...audioFiles].map((a) => (typeof a === 'string' ? { file: a } : a)).map(({ file, ...rest }) => ({ id: idOf(file), ...rest })).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))),
  }
}

/**
 * What the next import does, given the state the last import left (prev, or null) and the state just built (next).
 * Returns { mode, why, changed, clips }:
 *   'none'  nothing changed: Resolve already has this cut.
 *   'patch' only the clips listed change: clips = [{ beat (1-based), frame (start on the timeline), durFrames, oldFile, newFile }].
 *   'full'  a new timeline is imported, and why says what forced it.
 * full: true (yt build --full) always gives 'full'.
 */
export function selectUpdates(prev, next, { full = false } = {}) {
  const whole = (why) => ({ mode: 'full', why, changed: [], clips: [] })
  if (full) return whole('--full')
  if (!prev) return whole('no earlier import of this video is recorded')
  if (prev.project !== next.project) return whole('the Resolve project changed')
  if (prev.fps !== next.fps || prev.width !== next.width || prev.height !== next.height) return whole('the timeline format changed')
  if (prev.beats.length !== next.beats.length) return whole(`the beat count changed (${prev.beats.length} to ${next.beats.length})`)
  if (prev.audio !== next.audio) return whole('the voice, music, sound or captions changed, and Resolve cannot swap audio lanes in place')
  const changed = []
  let at = 0
  const starts = next.beats.map((b) => { const s = at; at += b.durFrames; return s })
  for (let i = 0; i < next.beats.length; i++) {
    const a = prev.beats[i]
    const b = next.beats[i]
    const same = a.id !== undefined && b.id !== undefined ? a.id === b.id : a.file === b.file
    if (same && a.inSec === b.inSec && a.durFrames === b.durFrames) continue
    if (a.durFrames !== b.durFrames) return whole(`beat ${i + 1} changed length (${a.durFrames} to ${b.durFrames} frames), which needs a ripple`)
    if (a.inSec !== b.inSec) return whole(`beat ${i + 1} plays another part of its file`)
    changed.push(i)
  }
  if (!changed.length) return { mode: 'none', why: 'nothing changed since the last import', changed: [], clips: [] }
  // a media-pool item is shared by every clip that plays the file: swapping it would change a beat that did not change
  const keyOf = (b) => b.id ?? b.file
  const keptFiles = new Set(next.beats.filter((_, i) => !changed.includes(i)).map(keyOf))
  for (const i of changed) {
    if (keptFiles.has(keyOf(prev.beats[i]))) return whole(`beat ${i + 1}'s old file is also played by a beat that did not change`)
  }
  // two changed beats that shared one old file must get the same new file
  const swap = new Map()
  for (const i of changed) {
    const old = prev.beats[i].file
    if (swap.has(old) && swap.get(old) !== next.beats[i].file) return whole('two changed beats shared one file and now play different ones')
    swap.set(old, next.beats[i].file)
  }
  return {
    mode: 'patch',
    why: `${changed.length} of ${next.beats.length} clips changed`,
    changed: changed.map((i) => i + 1),
    clips: changed.map((i) => ({ beat: i + 1, frame: starts[i], durFrames: next.beats[i].durFrames, oldFile: prev.beats[i].file, newFile: next.beats[i].file })),
  }
}

/** The one line the build prints about the choice. */
export function selectionLine(sel) {
  if (sel.mode === 'patch') return `Resolve update: ${sel.why} (beats ${sel.changed.join(', ')}), swapped in the existing timeline`
  if (sel.mode === 'none') return 'Resolve update: nothing changed since the last import, the timeline stays as it is'
  return `Resolve update: full import, a new timeline (${sel.why})`
}

/**
 * The state to record after a 'none' or 'patch' import. Resolve still plays the old file of a beat whose content did not
 * change, so that beat keeps its old path (a later patch swaps by it); a patched beat takes the new path.
 */
export function recordedState(prev, next, sel) {
  if (sel.mode === 'full' || !prev) return next
  const patched = new Set(sel.changed)
  return { ...next, beats: next.beats.map((b, i) => (patched.has(i + 1) ? b : { ...b, file: prev.beats[i].file })) }
}
