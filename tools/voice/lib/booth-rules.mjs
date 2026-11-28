// The booth's small rules, as plain functions so the page (which imports this file from the server) and the tests use the same
// code. Ported from the nes-rebuild booth page, where each one was a fix for a mistake found in use.

/**
 * The line the playhead is on. A line stays current 0.25 s past its slot (time to finish the last word), unless the next line
 * has already started: a line that has started beats the previous line's grace. lines: [{ slotStart, slotEnd }].
 */
export function lineAt(lines, t, grace = 0.25) {
  for (let i = 0; i < lines.length; i++) {
    if (t < lines[i].slotEnd + grace && !(i + 1 < lines.length && t >= lines[i + 1].slotStart)) return i
  }
  return lines.length - 1
}

/**
 * The stretch of a take played for one line: its region, moved by the voiced stretches that cross an edge. A stretch that crosses
 * the start belongs to the line before when most of it lies before the edge (a take that runs on from the previous line skips
 * that line's last words); one that crosses the end stays with this line when most of it lies before the edge (a line read a
 * little past its region keeps its over-run). region: [a, b]; voiced: [[p, q]] on the timeline. Returns [from, until].
 */
export function playSpan([a, b], voiced = []) {
  let from = a
  let until = b
  for (const [p, q] of voiced) {
    if (p < from && q > from && from - p > q - from) from = Math.min(b, q + 0.05)
    if (p < until && q > until && until - p > q - until) until = q + 0.25
  }
  return [from, until]
}

/**
 * Whether the page may play any sound (the cut's music and effects, a guide reading, the count-in beeps). While recording, a
 * sound that comes out of the speakers reaches the microphone and lands in the take, so it is muted unless headphones are on.
 */
export function playbackAllowed({ recording, headphones }) {
  return !recording || headphones === true
}

/**
 * Whether the preview video's own sound (the cut's music and effects) plays. The owner's switch in the booth turns it off
 * for quiet listening to takes or the guide; it never lets the cut through while recording without headphones.
 */
export function cutSoundOn({ recording, headphones, cutSound = true }) {
  return cutSound && playbackAllowed({ recording, headphones })
}

/** The seconds of run-up before a take that starts in the middle of the cut (config voice.booth.runUpSec). */
export const runUp = (config) => config.voice?.booth?.runUpSec ?? 2
