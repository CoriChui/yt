// Moves a cut list to the trimmed free-take voice. Pure: the cut, the map and the approved trims in, a plan out. Nothing here reads
// or writes a file. The picture times in the map are seconds of the picture the owner talked over, which is the cut as it stood
// when that picture was made, so beats are placed from the cut as it is now. Docs: docs/how-to/talk-over-the-picture.md.
import { beatFrames, fmtTimeline, parseTime, rawSpan, rawStarts } from '../../roughcut/lib/timeline.mjs'

const sec = (frames, fps) => frames / fps
const f1 = (x) => Math.abs(x).toFixed(1)
const named = (b, n) => `beat ${n}${b?.label ? ` "${b.label}"` : ''}`

/**
 * raw: the cut list as written. fps: its frame rate. map: { sec, phrases: [{ voiceStart, pictureStart }] }. trims: the approved
 * ones in picture seconds [{ id, start, end }]. hookBeats: how many beats from the start are the locked hook (not moved).
 * Returns { cues: [{ index, beat, oldAt, newAt, clamped }], beats: [{ n, label, status, oldStart, oldEnd, newStart, newEnd, grows? }], edits: [{ beat, frames, fps }], problems, notes, total }.
 * status: moved, same, kept (no phrase, or a trim crosses its start), hook. Times are timeline seconds.
 */
export function planRetime({ raw, fps, map, trims = [], hookBeats = 0 }) {
  const beats = raw.beats ?? []
  const clock = rawStarts(beats, fps)
  const bad = clock.findIndex((c) => !c.span)
  if (bad >= 0) throw new Error(`${named(beats[bad], bad + 1)} has no length that can be read: run yt cut lint first`)
  const len = clock.map((c) => beatFrames(c.span, fps))
  const oldStart = []
  len.reduce((at, l, i) => ((oldStart[i] = at), at + l), 0)
  const oldEnd = oldStart.map((s, i) => s + len[i])
  const problems = []
  const notes = []

  // which beat each phrase began in (picture time = the cut's own clock), and the first phrase of each beat
  const anchor = new Array(beats.length).fill(null)
  for (const p of map.phrases ?? []) {
    const at = p.pictureStart * fps
    const i = oldStart.findIndex((s, k) => at >= s - 1e-6 && at < oldEnd[k] - 1e-6)
    if (i < 0) {
      problems.push(`the phrase at voice ${f1(p.voiceStart)} s began at picture ${f1(p.pictureStart)} s, after the end of the cut (${f1(oldEnd.at(-1) / fps)} s): not placed`)
      continue
    }
    anchor[i] ??= p
  }

  // beats that are kept as they are, and why
  const kind = beats.map((_, i) => {
    if (i < hookBeats) return 'hook'
    for (const t of trims) if (i > 0 && t.start * fps < oldStart[i] - 1e-6 && t.end * fps > oldStart[i] + 1e-6) return { crossed: t.id }
    return anchor[i] ? 'anchor' : 'nophrase'
  })
  const target = anchor.map((p, i) => (p ? Math.round((p.voiceStart - (p.pictureStart - oldStart[i] / fps)) * fps) : null))
  const newLen = [...len]
  const newStart = []
  const noRoom = new Set()
  let at = 0
  for (let i = 0; i < beats.length; i++) {
    newStart[i] = at
    if (kind[i] === 'anchor') {
      let j = i + 1
      let fixed = 0
      while (j < beats.length && kind[j] !== 'anchor') fixed += len[j++]
      if (j < beats.length) {
        const dur = target[j] - at - fixed
        if (dur >= 1) newLen[i] = dur
        else noRoom.add(i)
        if (dur < 1) problems.push(`${named(beats[i], i + 1)} at ${fmtTimeline(oldStart[i] / fps)} has no room: the voice leaves it ${dur < 0 ? 'minus ' : ''}${f1(sec(dur, fps))} s, it keeps ${f1(sec(len[i], fps))} s`)
      }
    }
    at += newLen[i]
  }

  const label = (i) => named(beats[i], i + 1)
  beats.forEach((b, i) => {
    const k = kind[i]
    const late = anchor[i] ? newStart[i] + (anchor[i].pictureStart * fps - oldStart[i]) - anchor[i].voiceStart * fps : 0
    const off = Math.abs(late) >= 1 - 1e-6 ? `its first phrase lands ${f1(sec(late, fps))} s ${late > 0 ? 'late' : 'early'}` : null
    if (k === 'hook') problems.push(`hook beat ${i + 1}${b.label ? ` "${b.label}"` : ''} is locked and was not moved${off ? `; ${off}` : ''}`)
    else if (k === 'nophrase') problems.push(`${label(i)} at ${fmtTimeline(oldStart[i] / fps)}: no phrase began in it, so it keeps its length (${f1(sec(len[i], fps))} s)`)
    else if (k.crossed !== undefined) problems.push(`${label(i)} at ${fmtTimeline(oldStart[i] / fps)}: trim ${k.crossed} crosses its start, so it keeps its length (${f1(sec(len[i], fps))} s)`)
    else if (off) problems.push(`${label(i)}: ${off} (voice ${f1(anchor[i].voiceStart)} s, timeline ${f1(sec(newStart[i], fps) + (anchor[i].pictureStart - oldStart[i] / fps))} s)`)
  })

  const total = at
  if (typeof map.sec === 'number' && Math.abs(map.sec * fps - total) >= 1 - 1e-6) {
    problems.push(`the voice is ${f1(map.sec)} s and the cut is ${f1(sec(total, fps))} s: the last beat keeps its length, so the ends differ`)
  }

  const out = []
  const edits = []
  beats.forEach((b, i) => {
    const k = kind[i]
    const status = k === 'hook' ? 'hook' : k === 'nophrase' || k.crossed !== undefined ? 'kept' : newStart[i] !== oldStart[i] || newLen[i] !== len[i] ? 'moved' : 'same'
    const row = { n: i + 1, label: b.label ?? '', status, oldStart: sec(oldStart[i], fps), oldEnd: sec(oldEnd[i], fps), newStart: sec(newStart[i], fps), newEnd: sec(newStart[i] + newLen[i], fps) }
    if (newLen[i] > len[i]) {
      row.grows = sec(newLen[i] - len[i], fps)
      notes.push(`${label(i)} is ${f1(row.grows)} s longer (${f1(sec(len[i], fps))} to ${f1(sec(newLen[i], fps))} s): a clip needs that much more source after its end`)
    }
    if (newLen[i] !== len[i]) edits.push({ beat: i + 1, frames: newLen[i], fps })
    out.push(row)
  })
  // sound cues are placed by timeline time: each moves with its beat, keeping its offset from the beat's start
  const cues = []
  ;(Array.isArray(raw.sfx) ? raw.sfx : []).forEach((c, index) => {
    let at
    try {
      at = parseTime(c?.at, 'at')
    } catch {
      problems.push(`sfx cue ${index + 1}: its time cannot be read, so it was not moved`)
      return
    }
    const af = at * fps
    const i = oldStart.findIndex((st, k) => af >= st - 1e-6 && af < oldEnd[k] - 1e-6)
    let newAtF
    let clamped = false
    if (i < 0) newAtF = af - oldEnd.at(-1) + total // at or past the end: keeps its distance from the end
    else {
      const off = af - oldStart[i]
      if (newStart[i] + off > newStart[i] + newLen[i] - 1 + 1e-6) {
        newAtF = newStart[i] + newLen[i] - 1
        clamped = true
        problems.push(`sfx cue ${index + 1} at ${fmtTimeline(at)} sat ${f1(off / fps)} s into ${label(i)}, which is now ${f1(sec(newLen[i], fps))} s long: kept at the last frame of the beat (${fmtTimeline(sec(newAtF, fps))})`)
      } else newAtF = newStart[i] + off
    }
    const newAt = Math.max(0, Math.round(newAtF * 1e3) / 1e3 / fps)
    const same = Math.abs(newAt - at) < 1e-6
    cues.push({ index: index + 1, file: c.file ?? '', beat: i < 0 ? null : i + 1, oldAt: at, newAt, clamped })
    if (!same) notes.push(`sfx cue ${index + 1}${c.file ? ` (${c.file})` : ''}: ${fmtTimeline(at)} to ${fmtTimeline(newAt)}`)
  })
  return { beats: out, edits, cues, problems, notes, total: sec(total, fps) }
}

const up5 = (x) => Math.ceil(x * 1e5 - 1e-6) / 1e5

/** A copy of raw with the beats' lengths set to the edits ({ beat, frames, fps }): dur, out or placeholder, speed kept, and the sound cues set to their new times (cues: { index, newAt }). */
export function applyEdits(raw, edits, cues = []) {
  const out = structuredClone(raw)
  for (const c of cues) if (Math.abs(c.newAt - c.oldAt) > 1e-6) out.sfx[c.index - 1].at = up5(c.newAt)
  for (const e of edits) {
    const b = out.beats[e.beat - 1]
    const span = rawSpan(b)
    const v = up5((e.frames / e.fps) * span.speed)
    if (b.placeholder !== undefined) b.placeholder = v
    else {
      const given = b.in === undefined ? 0 : parseTime(b.in, 'in')
      const inSec = span.inSec
      if (b.out !== undefined && b.dur === undefined) b.out = up5(inSec + v)
      else b.dur = up5(v - (given - inSec))
    }
  }
  return out
}
