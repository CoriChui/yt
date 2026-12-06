// Where a meme sound goes so it never plays under the voice (owner, 2026-12-03: "meme sound starts too early, it
// should be after the voice"). Pure: samples in, numbers or samples out; the caller reads and writes the files.
// A sound after a word in the middle of a line gets a silence gap in the voice at the real pause after that word
// (the quietest 10 ms in a window), and starts SOUND_LEAD_SEC after the gap starts. Sounds sit 6 dB under the voice peak.
export const SOUND_LEAD_SEC = 0.25
export const QUIET_WINDOW_SEC = 0.01
export const SEARCH_AFTER_SEC = 0.5
export const OVERLAP_DB = -45

const round3 = (x) => Math.round(x * 1000) / 1000
const dbOf = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity)

/** Highest absolute sample. */
export function peakOf(samples) {
  let p = 0
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i])
    if (a > p) p = a
  }
  return p
}

/** RMS of samples[from, to) as a linear number. */
export function rmsOf(samples, from, to) {
  const a = Math.max(0, Math.floor(from))
  const b = Math.min(samples.length, Math.ceil(to))
  if (b <= a) return 0
  let s = 0
  for (let i = a; i < b; i++) s += samples[i] * samples[i]
  return Math.sqrt(s / (b - a))
}

/**
 * The centre of the quietest 10 ms window that starts between fromSec and toSec, stepping half a window.
 * That is the real pause after a word: a word's end time can sit a little off the sound, the quiet cannot.
 */
export function quietestPoint(samples, rate, fromSec, toSec, windowSec = QUIET_WINDOW_SEC) {
  const win = Math.max(2, Math.round(windowSec * rate))
  const hop = Math.max(1, Math.floor(win / 2))
  const i0 = Math.max(0, Math.round(fromSec * rate))
  const i1 = Math.min(samples.length - win, Math.round(toSec * rate))
  if (i1 < i0) throw new Error(`no room to search for a pause between ${fromSec}s and ${toSec}s`)
  let best = Infinity
  let at = i0
  for (let i = i0; i <= i1; i += hop) {
    let s = 0
    for (let k = i; k < i + win; k++) s += samples[k] * samples[k]
    if (s < best) {
      best = s
      at = i
    }
  }
  return round3((at + win / 2) / rate)
}

/**
 * The gap for one meme sound after a word. wordEnd: where the word ends, seconds in the voice's clock.
 * soundSec: the sound's length. gapSec: the silence to insert, default soundSec + the 0.25 s lead, so the whole
 * sound sits in silence. Returns { gapAt, gapSec, soundAt } in the voice's clock before the gap is inserted.
 */
export function planGap(samples, rate, { wordEnd, soundSec, gapSec = null, searchSec = SEARCH_AFTER_SEC }) {
  if (!(wordEnd >= 0)) throw new Error('wordEnd must be a time in seconds')
  if (!(soundSec > 0)) throw new Error('soundSec must be more than 0')
  const gapAt = quietestPoint(samples, rate, Math.max(0, wordEnd - 0.05), wordEnd + searchSec)
  const gap = gapSec ?? round3(soundSec + SOUND_LEAD_SEC)
  return { gapAt, gapSec: gap, soundAt: round3(gapAt + SOUND_LEAD_SEC) }
}

/**
 * The samples with silence inserted. gaps: [{ at, sec }] in the original clock, in any order; each lands at its own
 * original time. Returns { samples, shift } where shift(t) is the new time of an original time t (a time at or after a
 * gap moves by it; a gap's own start does not).
 */
export function insertGaps(samples, rate, gaps) {
  const g = [...gaps].sort((a, b) => a.at - b.at)
  const total = g.reduce((a, x) => a + Math.round(x.sec * rate), 0)
  const out = new Float32Array(samples.length + total)
  let from = 0
  let to = 0
  for (const x of g) {
    const cut = Math.min(samples.length, Math.max(from, Math.round(x.at * rate)))
    out.set(samples.subarray(from, cut), to)
    to += cut - from
    to += Math.round(x.sec * rate)
    from = cut
  }
  out.set(samples.subarray(from), to)
  const shift = (t) => round3(t + g.filter((x) => x.at < t - 1e-9).reduce((a, x) => a + x.sec, 0))
  return { samples: out, shift }
}

/** Linear gain that puts a sound's peak belowDb under the voice's peak. */
export function soundGain(voicePeak, soundPeak, belowDb = 6) {
  if (!(voicePeak > 0) || !(soundPeak > 0)) throw new Error('voice and sound both need a peak above 0')
  return (voicePeak * 10 ** (-belowDb / 20)) / soundPeak
}

/**
 * Finds every meme sound that plays over speech. voice: the voice track on the timeline's clock. sounds:
 * [{ name, at, durSec }] in the same clock. A sound overlaps when the voice RMS in a 20 ms window under it is above
 * thresholdDb (dBFS). Returns [{ name, at, from, to, rmsDb }], one per stretch of speech under a sound, by timeline time.
 */
export function overlapFindings(voice, rate, sounds, { thresholdDb = OVERLAP_DB, windowSec = 0.02 } = {}) {
  const win = Math.max(1, Math.round(windowSec * rate))
  const out = []
  for (const s of sounds) {
    let run = null
    const i0 = Math.round(s.at * rate)
    const i1 = Math.round((s.at + s.durSec) * rate)
    for (let i = i0; i < i1; i += win) {
      const db = dbOf(rmsOf(voice, i, Math.min(i + win, i1)))
      if (db > thresholdDb) {
        if (!run) run = { name: s.name, at: s.at, from: i / rate, to: 0, rmsDb: db }
        run.to = Math.min(i + win, i1) / rate
        if (db > run.rmsDb) run.rmsDb = db
      } else if (run) {
        out.push(run)
        run = null
      }
    }
    if (run) out.push(run)
  }
  return out.map((r) => ({ ...r, from: round3(r.from), to: round3(r.to), rmsDb: Math.round(r.rmsDb * 10) / 10 }))
}

/**
 * Meme sounds that play over speech, from the speech spans of the timed voice. cues: [{ at, durSec, name }] in timeline
 * seconds; speech: [{ start, end }] in timeline seconds. A sound counts when it shares at least minSec with a span.
 * Returns [{ name, at, from, to }]. The cut lint uses this, so a gate fails without decoding any audio.
 */
export function memeOverSpeech(cues, speech, { minSec = 0.05 } = {}) {
  const out = []
  for (const c of cues) {
    for (const s of speech) {
      const from = Math.max(c.at, s.start)
      const to = Math.min(c.at + c.durSec, s.end)
      if (to - from >= minSec) {
        out.push({ name: c.name, at: c.at, from: round3(from), to: round3(to) })
        break
      }
    }
  }
  return out
}
