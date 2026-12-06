// Beat lengths from a guide reading, before the owner's voice exists. Three things, each off until asked for:
//   room (voice.booth.room): a copy of the cut to record against, each voiced beat its guide reading plus the room, silent beats out;
//   pauses (voice.pauses): each voiced beat its guide reading plus a pause by kind;
//   shots (voice-shots.json): one beat cut into several shots, each starting where its phrase is said.
// Where a phrase starts is an estimate: its word's place in the line, not a measured time.
import { beatFrames, rawSpan, timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { moveCues, shareFrames, speedForFrames, withLength } from '../../audio/lib/retime.mjs'
import { WORDS_PER_SEC } from './sheet.mjs'

/** The most room the booth may add to a line, in seconds. */
export const MAX_ROOM = 3
const MAX_SPAN = 8 // voiceSpan's own limit

const words = (t) => String(t ?? '').toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []
const voiced = (b) => String(b?.voice ?? '').trim() !== ''

/** A line's seconds when there is no guide reading of it. */
export const guessSec = (text) => words(text).length / WORDS_PER_SEC

/** Which word of a line each phrase starts on, each after the one before. Throws one line for a phrase that isn't there. */
export function phraseWords(line, phrases) {
  const w = words(line)
  let from = 0
  return phrases.map((p) => {
    const q = words(p)
    let i = from
    while (i + q.length <= w.length && !q.every((x, k) => w[i + k] === x)) i++
    if (!q.length || i + q.length > w.length) throw new Error(`"${p}" is not in "${line}"${from ? ' after the phrase before it' : ''}`)
    from = i + q.length
    return i
  })
}

const FIRST_ONLY = ['voice', 'voiceAt', 'voiceContinues', 'peak', 'goal', 'built', 'section', 'decisions', 'sfx', 'overlay', 'verify', 'search', 'numbersShown', 'namesShown', 'held', 'about', 'fx', 'fadeIn']
const LAST_ONLY = ['hookEnd', 'fadeOut']

/**
 * One voiced beat cut into a shot per phrase: [{ phrase, src, in, speed? }]. The first piece keeps the beat's label, line and
 * checks and runs on over the rest (voiceSpan). sec: the beat's length; lead: where the line starts; guide: how long it is.
 * Returns the raw beats. Throws one line for a map that does not fit the beat.
 */
export function splitBeat(b, shots, { sec, lead, guide, fps = 30 }) {
  const at = `"${b.label}"`
  if (!voiced(b)) throw new Error(`${at} has no voice line to cut on`)
  if (b.voiceSpan || b.type === 'graphic' || b.placeholder !== undefined) throw new Error(`${at} is a run-on, a graphic or a placeholder: only a plain footage beat is cut by phrase`)
  if (shots.length > MAX_SPAN + 1) throw new Error(`${at}: at most ${MAX_SPAN + 1} shots on one line`)
  const n = words(b.voice).length
  const pos = phraseWords(b.voice, shots.map((s) => s.phrase))
  // the first shot starts with the beat, whatever word it is on
  const starts = pos.map((p, i) => (i === 0 ? 0 : Math.round(Math.min(lead + (guide * p) / n, sec) * fps) / fps))
  const pieces = shots.map((s, i) => ({ s, sec: (starts[i + 1] ?? sec) - starts[i] }))
  const short = pieces.find((p) => p.sec < 0.2)
  if (short) throw new Error(`${at}: the shot on "${short.s.phrase}" would last ${short.sec.toFixed(2)} s`)
  return pieces.map(({ s, sec: d }, i) => {
    const out = { ...b }
    for (const k of ['out', 'dur', 'pad', 'speed', 'speedBy']) delete out[k]
    if (i > 0) for (const k of FIRST_ONLY) delete out[k]
    if (i < pieces.length - 1) for (const k of LAST_ONLY) delete out[k]
    if (i > 0) out.label = `${b.label} (${i + 1})`
    Object.assign(out, { src: s.src, in: s.in ?? 0, dur: Math.ceil(d * (s.speed ?? 1) * 1e4 - 1e-6) / 1e4 })
    if (s.speed !== undefined) out.speed = s.speed
    if (i === 0 && pieces.length > 1) out.voiceSpan = pieces.length - 1
    return out
  })
}

/** The kind of pause after a voiced beat's line: join (the next line goes on from it), peak, or line. */
export function pauseKind(beats, i, pauses, runs = voiceRuns(beats)) {
  if (runs.continuedBy[i] >= 0 || (pauses?.joins ?? []).includes(beats[i].label)) return 'join'
  const last = Math.max(i, runs.groupEnd[i])
  return beats.slice(i, last + 1).some((b) => b.peak) ? 'peak' : 'line'
}

/** Why the room can't be used, as one line, or null. */
export function roomProblem(room) {
  if (!room) return 'voice.booth.room is not set in video.json, for example { "before": 0.5, "after": 2.5 }'
  return room.before + room.after > MAX_ROOM + 1e-9 ? `voice.booth.room adds ${room.before + room.after} s to a line; at most ${MAX_ROOM} s in all` : null
}

/**
 * The paced cut. opts: { config, guide: (label, text) => seconds or null, booth, shots: the phrase map or null, sourceLen }.
 * Returns { cut, beats: [{ label, text, kind, guide, guessed, sec, held }], dropped: [labels], split: [labels], cuesLeft, changed }.
 * booth: the room, silent beats and the music and effects out. Otherwise voice.pauses when set; with neither, lengths stay.
 */
export function pacePlan(raw, { config, guide = () => null, booth = false, shots = null, sourceLen = {} }) {
  const room = booth ? config.voice?.booth?.room : null
  const pauses = booth ? null : config.voice?.pauses ?? null
  const bad = booth ? roomProblem(room) : null
  if (bad) throw new Error(bad)
  const unknown = Object.keys(shots ?? {}).filter((l) => !raw.beats.some((b) => b.label === l))
  if (unknown.length) throw new Error(`the phrase map names ${unknown.map((l) => `"${l}"`).join(', ')}, which the cut doesn't have`)
  const read = readCut(raw, { config })
  const { fps } = read
  const starts = timelineStarts(read)
  const runs = voiceRuns(raw.beats)
  const cut = structuredClone(raw)
  const out = []
  const report = []
  const dropped = []
  const split = []
  for (let i = 0; i < raw.beats.length; ) {
    if (!voiced(raw.beats[i])) {
      if (booth) dropped.push(raw.beats[i].label)
      else out.push(cut.beats[i])
      i++
      continue
    }
    const last = Math.max(i, runs.groupEnd[i])
    const b = raw.beats[i]
    const heard = guide(b.label, b.voice)
    const g = heard ?? guessSec(b.voice)
    const kind = pauseKind(raw.beats, i, pauses, runs)
    const now = starts[last].end - starts[i].start
    const lead = booth ? (runs.continues[i] >= 0 ? 0 : room.before) : runs.continues[i] >= 0 ? 0 : b.voiceAt ?? config.audio?.lead ?? 0.25
    const after = booth ? room.after : pauses?.[kind]
    // the artifact's own sound is the point of an ownSound beat: its length is never touched
    const keep = after === undefined || raw.beats.slice(i, last + 1).some((x) => x.ownSound === true)
    const frames = keep ? Math.round(now * fps) : Math.max(1, Math.round((lead + g + after) * fps))
    const sec = frames / fps
    let held = 0
    let group = cut.beats.slice(i, last + 1)
    if (shots?.[b.label]) {
      group = splitBeat(b, shots[b.label], { sec, lead, guide: g, fps })
      split.push(b.label)
    } else if (!keep) {
      const fr = group.map((_, k) => starts[i + k].endFrame - starts[i + k].startFrame)
      const total = fr.reduce((a, x) => a + x, 0)
      const share = frames >= total ? shareFrames(frames - total, fr).map((x, k) => fr[k] + x) : scale(fr, frames)
      group = group.map((x, k) => {
        const r = fit(x, read.beats[i + k], share[k], fps, sourceLen, booth)
        held += r.held
        return r.beat
      })
    }
    if (!keep && runs.continues[i] < 0) group[0].voiceAt = +lead.toFixed(3)
    out.push(...group)
    report.push({ label: b.label, text: b.voice, kind, guide: +g.toFixed(2), guessed: heard === null, sec: +sec.toFixed(2), held })
    i = last + 1
  }
  cut.beats = out
  if (booth) {
    for (const k of ['music', 'sfx']) delete cut[k]
    cut.name = `${raw.name ?? 'cut'} booth`
  } else if (!split.length) moveCues(cut, starts, config)
  return { cut, beats: report, dropped, split, cuesLeft: !booth && split.length > 0 && ((raw.sfx ?? []).length > 0 || (raw.music ?? []).length > 0), changed: JSON.stringify(cut) !== JSON.stringify(raw) }
}

/** Whole frames scaled down to a total, every beat at least one frame. */
function scale(frames, total) {
  const sum = frames.reduce((a, b) => a + b, 0)
  const out = frames.map((f) => Math.max(1, Math.floor((f * total) / sum)))
  let left = total - out.reduce((a, b) => a + b, 0)
  for (let k = 0; left > 0; k = (k + 1) % out.length, left--) out[k]++
  return out
}

/** One beat at `frames` timeline frames. A recording that is too short plays slower in the booth's copy; else the frames it lacks are counted. */
function fit(b, rb, frames, fps, sourceLen, booth) {
  const speed = rb.speed ?? 1
  const want = (frames * speed) / fps
  const len = rb.kind === 'clip' ? sourceLen[rb.src] : undefined
  const have = len === undefined ? Infinity : len - rb.inSec
  if (want <= have + 1e-6) return { beat: withDur(b, want), held: 0 }
  if (booth) {
    const beat = withDur(b, Math.max(have, 1 / fps))
    return { beat: { ...beat, speed: speedForFrames(rawSpan(beat).durSec, fps, frames) }, held: 0 }
  }
  const beat = withDur(b, have)
  return { beat, held: frames - beatFrames(rawSpan(beat), fps) }
}

function withDur(b, durSec) {
  const c = withLength(b, durSec)
  return { ...b, [c.field]: c.to }
}
