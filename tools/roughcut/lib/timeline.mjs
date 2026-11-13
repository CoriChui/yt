// Timeline times. Every report about a beat gives its place on the timeline, with
// the source time in brackets, and every one of them comes from here, with the
// same frame rounding as the FCPXML (lib/fcpxml.mjs), so no two reports disagree.

/** Whole frames a beat takes on the timeline: never less than one, and speed shortens it. */
export function beatFrames(beat, fps) {
  return Math.max(1, Math.floor((beat.durSec / (beat.speed ?? 1)) * fps + 1e-6))
}

/** Where each beat sits: [{ beat, startFrame, endFrame, start, end }], seconds from frames. */
export function timelineStarts(cut) {
  let at = 0
  return cut.beats.map((beat, i) => {
    const startFrame = at
    at += beatFrames(beat, cut.fps)
    return { beat: i + 1, startFrame, endFrame: at, start: startFrame / cut.fps, end: at / cut.fps }
  })
}

/**
 * The beat a timeline time belongs to (1-based), from timelineStarts: the last beat that starts at or before it, so a time
 * exactly at a beat's end belongs to the next beat. A time at or past the cut's end gives beats + 1.
 */
export function beatAt(starts, t) {
  if (!starts.length || t >= starts.at(-1).end - 1e-9) return starts.length + 1
  let i = starts.length - 1
  while (i > 0 && starts[i].start > t + 1e-9) i--
  return i + 1
}

/**
 * A time on the timeline before beats changed length -> the same place after: it keeps its offset from the start of the
 * beat that holds it (beatAt), and a time at or past the end keeps its offset from the end. before and after are
 * timelineStarts of the same beats before and after the change. The meme insert (tools/meme/lib/insert.mjs) moves
 * cue times by the same boundary rule.
 */
export function shiftForGrowth(before, after) {
  if (before.length !== after.length) throw new Error(`shiftForGrowth: the cut had ${before.length} beats and has ${after.length}`)
  return (t) => {
    const n = beatAt(before, t)
    if (n > before.length) return after.at(-1).end + (t - before.at(-1).end)
    return after[n - 1].start + (t - before[n - 1].start)
  }
}

/** The preview video's frame rate (yt cut preview), whatever the timeline's is. */
export const PREVIEW_FPS = 30

/**
 * Where each beat plays in the preview: [{ start, len, end, frames }], seconds and whole preview frames. Each beat edge is
 * the timeline's own edge rounded to a preview frame, so the preview keeps the timeline's clock and never drifts from it.
 * At 30 fps (or any rate that divides into it) the two are the same; at 60 fps an edge is at most half a preview frame off.
 * A beat never gets less than one frame.
 */
export function previewSpans(cut, rate = PREVIEW_FPS) {
  let at = 0
  return timelineStarts(cut).map(s => {
    const start = at
    at = Math.max(start + 1, Math.round((s.endFrame * rate) / cut.fps))
    return { start: start / rate, len: (at - start) / rate, end: at / rate, frames: at - start }
  })
}

/** Seconds as m:ss.s, the way the owner reads a timeline position. */
export function fmtTimeline(sec) {
  const tenths = Math.round(sec * 10)
  const m = Math.floor(tenths / 600)
  const s = (tenths - m * 600) / 10
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

/** Seconds as h:mm:ss or m:ss, the way a recording's own clock reads. */
export function fmtSource(sec) {
  const whole = Math.floor(sec + 1e-6)
  const frac = sec - whole > 1e-6 ? (sec - whole).toFixed(1).slice(1) : ''
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = String(whole % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}${frac}` : `${m}:${s}${frac}`
}

/** 'beat 3 "Ring" at 0:07.5 (source A 1:27:51)' */
export function beatWhere(cut, i, starts = timelineStarts(cut)) {
  const b = cut.beats[i]
  const label = b.label ? ` "${b.label}"` : ''
  const source = b.kind === 'clip' ? ` (source ${b.src} ${fmtSource(b.inSec)})` : ''
  return `beat ${i + 1}${label} at ${fmtTimeline(starts[i].start)}${source}`
}

/** "1:27:51", "27:51", "51", "51.5" or a number -> seconds. */
export function parseTime(v, what = 'time') {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v
  const s = String(v ?? '').trim()
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const m = /^(?:(\d+):)?(?:(\d{1,2}):)?(\d{1,2}(?:\.\d+)?)$/.exec(s)
  if (!m || s === '') throw new Error(`bad ${what} "${v}": use h:mm:ss, m:ss or seconds`)
  // one colon -> m:ss, two -> h:mm:ss
  const parts = s.split(':').map(Number)
  if (parts.some((n, i) => i > 0 && n >= 60)) throw new Error(`bad ${what} "${v}": minutes and seconds go up to 59`)
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

/**
 * Where a beat of a raw cut list sits on the source and how long it runs, read the way readCut reads it
 * (pad starts it earlier and keeps the end), or null when its length can't be read.
 */
export function rawSpan(b) {
  try {
    if (b?.placeholder !== undefined) {
      const durSec = parseTime(b.placeholder, 'placeholder length')
      return durSec > 0 ? { inSec: null, durSec, speed: 1 } : null
    }
    const given = b?.in === undefined ? 0 : parseTime(b.in, 'in')
    const inSec = Math.max(0, given - (b?.pad === undefined ? 0 : parseTime(b.pad, 'pad')))
    const durSec = b?.out !== undefined && b?.dur === undefined ? parseTime(b.out, 'out') - inSec : parseTime(b?.dur, 'dur') + (given - inSec)
    const speed = typeof b?.speed === 'number' && b.speed > 0 ? b.speed : 1
    return durSec > 0 ? { inSec, durSec, speed } : null
  } catch {
    return null
  }
}

/**
 * Timeline starts for a raw cut list that may be broken: the one forgiving clock lint, readCut and the raw-cut
 * checks all place beats by. A beat whose length can be read takes its time even when something else about it
 * is wrong (a typo in src); a beat whose length can't be read takes none. [{ start, span }]
 */
export function rawStarts(beats, fps) {
  let at = 0
  return beats.map(b => {
    const span = rawSpan(b)
    const start = at / fps
    if (span) at += beatFrames(span, fps)
    return { start, span }
  })
}
