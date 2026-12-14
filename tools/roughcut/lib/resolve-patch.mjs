// Which clips of the Resolve timeline already imported must change for the cut as it is now, and which build can
// leave the timeline alone. Resolve's scripting API can swap the media of a media-pool item (MediaPoolItem:ReplaceClip),
// and every timeline clip of that item then plays the new file with the same in, out and place. It has no safe way to
// ripple, trim or re-time a clip, and none to change the audio lanes. So only a beat whose rendered file changed, with the
// same in point and the same length, is patched in place; anything else is a full import (a new timeline).
// A state is what one import left in Resolve: { timeline, project, fps, width, height, audio, beats: [{ file, inSec, durFrames }] }.
import crypto from 'node:crypto'

const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)

/**
 * The state of a built timeline. beats: [{ file, inSec, durFrames }] in order (file: the media the beat's clip plays);
 * audioFiles: every file on the audio lanes and the caption overlay (voice, music, clip sound, cues, captions), with
 * the frame each starts at, in any order.
 */
export function stateOf({ timeline, project, fps, width, height, beats, audioFiles = [] }) {
  return {
    timeline, project, fps, width, height,
    beats: beats.map((b) => ({ file: b.file, inSec: Math.round((b.inSec ?? 0) * 1000) / 1000, durFrames: b.durFrames })),
    audio: sha([...audioFiles].map((a) => (typeof a === 'string' ? { file: a } : a)).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))),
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
    if (a.file === b.file && a.inSec === b.inSec && a.durFrames === b.durFrames) continue
    if (a.durFrames !== b.durFrames) return whole(`beat ${i + 1} changed length (${a.durFrames} to ${b.durFrames} frames), which needs a ripple`)
    if (a.inSec !== b.inSec) return whole(`beat ${i + 1} plays another part of its file`)
    changed.push(i)
  }
  if (!changed.length) return { mode: 'none', why: 'nothing changed since the last import', changed: [], clips: [] }
  // a media-pool item is shared by every clip that plays the file: swapping it would change a beat that did not change
  const keptFiles = new Set(next.beats.filter((_, i) => !changed.includes(i)).map((b) => b.file))
  for (const i of changed) {
    if (keptFiles.has(prev.beats[i].file)) return whole(`beat ${i + 1}'s old file is also played by a beat that did not change`)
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
