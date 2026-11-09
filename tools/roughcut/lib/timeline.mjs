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
