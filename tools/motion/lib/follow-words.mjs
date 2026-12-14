// Name tags that follow the voice. A mark in a motion shot (props.marks) can say which word it belongs to:
//   { "at": 1.2, "word": { "beat": 12, "phrase": "rhinos", "offset": -0.1 } }
// `at` is seconds from the shot start, written once by hand. After the voice is re-read and retimed, followWords puts it
// back on the word: the word's timeline time (yt voice when) minus the shot's start, plus the optional offset. `out`
// moves by the same amount, so the mark keeps its length. Pure: lines and shots in, new shots and a report out.
import path from 'node:path'

import { phraseTime } from '../../voice/lib/line-edit.mjs'
import { revealStart } from './reveal-timing.mjs'

const r3 = (x) => Math.round(x * 1000) / 1000
const stem = (f) => path.basename(String(f ?? '')).replace(/\.(mp4|mov|webm)$/i, '').replace(/\.(draft|quick)$/, '')

/**
 * Where each shot starts on the timeline, in seconds (null when it can't be told). read: readCut() of the cut
 * (media, beats with src and overlay { src, atSec }); starts: timelineStarts() of it. A shot is the overlay of a beat
 * (its file name is the shot name), or the clip of a beat, or names its beat with `beat`.
 */
export function shotStarts(read, starts, shots) {
  return shots.map((shot) => {
    if (Number.isInteger(shot.beat) && starts[shot.beat - 1]) return starts[shot.beat - 1].start
    for (const [i, b] of read.beats.entries()) {
      if (b.overlay && stem(read.media?.[b.overlay.src]) === shot.name) return r3(starts[i].start + b.overlay.atSec)
    }
    for (const [i, b] of read.beats.entries()) {
      if (b.src && stem(read.media?.[b.src]) === shot.name) return starts[i].start
    }
    return null
  })
}

/**
 * shots: motion.json's shots. lines: timelineLines() of the voice. startOf(shot, i): its start on the timeline.
 * Returns { shots (copies), changes: [{ shot, label, from, to }], stale: [shot names whose marks moved, to render again],
 * problems: [sentences] }. A mark that can't be placed stays where it was.
 */
export function followWords({ shots, lines, startOf }) {
  const changes = []
  const problems = []
  const out = shots.map((shot, i) => {
    const marks = shot.props?.marks
    if (!Array.isArray(marks) || !marks.some((m) => m?.word)) return shot
    const start = startOf(shot, i)
    const next = marks.map((m) => {
      if (!m?.word) return m
      const where = `shot ${shot.name}, mark "${m.label ?? m.kind}"`
      if (start === null || start === undefined) {
        problems.push(`${where}: the shot is not placed on the timeline (no beat plays it), so its word "${m.word.phrase}" has no start to count from`)
        return m
      }
      let t
      try {
        t = phraseTime(lines, m.word.beat, m.word.phrase).t
      } catch (e) {
        problems.push(`${where}: ${e.message} (word "${m.word.phrase}" of beat ${m.word.beat})`)
        return m
      }
      const cue = t - start + (m.word.offset ?? 0)
      let at = r3(cue)
      if (m.word.reveal !== undefined) {
        try {
          at = r3(revealStart(cue, m.word.reveal?.duration, m.word.reveal?.fraction))
        } catch (e) {
          problems.push(`${where}: ${e.message}`)
          return m
        }
      }
      if (at < 0) {
        const why = m.word.reveal === undefined
          ? `"${m.word.phrase}" is said at ${r3(t)} s, before the shot starts at ${r3(start)} s`
          : `the transition for "${m.word.phrase}" would start ${-at} s before the shot`
        problems.push(`${where}: ${why}`)
        return m
      }
      if (Math.abs(at - m.at) < 0.0005) return m
      changes.push({ shot: shot.name, label: m.label ?? m.kind, from: m.at, to: at })
      const moved = { ...m, at }
      if (typeof m.out === 'number') moved.out = r3(m.out + (at - m.at))
      return moved
    })
    return { ...shot, props: { ...shot.props, marks: next } }
  })
  return { shots: out, changes, stale: [...new Set(changes.map((c) => c.shot))], problems }
}
