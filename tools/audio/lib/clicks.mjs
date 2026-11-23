// Short clicks alone in the silence of a voice file: 10 to 70 ms of noise between read lines that the limiter and the
// loudness fix keep, and that show as spikes on the Resolve timeline (gta6, 2026-11-23). Found the way the gta6 session
// found them by hand: 10 ms frames, sounds less than 60 ms apart are one, and a click is one of at most 0.35 s with
// 0.25 s of silence on each side that no transcribed word covers.

/**
 * The runs of sound in mono samples, in 10 ms frames: [{ a, b, pk }] with a and b frame numbers (b exclusive), pk the
 * run's sample peak. A frame is sound when its RMS is over rmsDb or its peak over peakDb: RMS alone misses a 3 ms click
 * (it peaks near -32 dB, its 10 ms RMS sits under -50), peak alone counts the faint noise a line's tail trails off in
 * (peaks of -40 to -50 dB) and so finds no lull before the click.
 */
export function soundRuns(x, rate, { rmsDb = -50, peakDb = -40, mergeSec = 0.06 } = {}) {
  const hop = Math.round(rate / 100)
  const n = Math.floor(x.length / hop)
  const rmsFloor = 10 ** (rmsDb / 20), peakFloor = 10 ** (peakDb / 20)
  const runs = []
  for (let f = 0; f < n; f++) {
    let pk = 0, s = 0
    for (let i = f * hop; i < (f + 1) * hop; i++) { const v = x[i]; s += v * v; if (Math.abs(v) > pk) pk = Math.abs(v) }
    if (Math.sqrt(s / hop) <= rmsFloor && pk <= peakFloor) continue
    const last = runs[runs.length - 1]
    if (last && (f - last.b) / 100 < mergeSec) { last.b = f + 1; last.pk = Math.max(last.pk, pk) } else runs.push({ a: f, b: f + 1, pk })
  }
  return { runs, frames: n }
}

/**
 * The clicks in mono samples. words: words.json ({ start, end } in seconds) or null; a sound within 80 ms of a word
 * is never a click. Returns [{ start, end, peakDb }] in seconds of the file.
 */
export function findClicks(x, rate, words, { maxSec = 0.35, lullSec = 0.25, wordPadSec = 0.08, ...floors } = {}) {
  const { runs, frames: n } = soundRuns(x, rate, floors)
  const covered = (a, b) => (words ?? []).some((w) => w.start - wordPadSec < b && w.end + wordPadSec > a)
  const out = []
  runs.forEach((r, k) => {
    const a = r.a / 100, b = r.b / 100
    const before = a - (k ? runs[k - 1].b / 100 : 0)
    const after = (k + 1 < runs.length ? runs[k + 1].a / 100 : n / 100) - b
    if (b - a <= maxSec && before >= lullSec && after >= lullSec && !covered(a, b)) out.push({ start: +a.toFixed(3), end: +b.toFixed(3), peakDb: +(20 * Math.log10(r.pk)).toFixed(1) })
  })
  return out
}

/** A copy of the samples with each click zeroed 30 ms either side, sample by sample (ffmpeg's volume enable= switches whole frames and missed most). */
export function muteClicks(x, rate, clicks, padSec = 0.03) {
  const y = Float32Array.from(x)
  for (const c of clicks) y.fill(0, Math.max(0, Math.floor((c.start - padSec) * rate)), Math.min(y.length, Math.ceil((c.end + padSec) * rate)))
  return y
}
