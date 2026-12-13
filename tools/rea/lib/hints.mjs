// Sound and picture hints: places a reader should look at. They are never beats.
// Idea from rea-video (Apache-2.0, github.com/JuneYaooo/rea-video, rea_video/moments.py): point at moments with cheap signals
// (loud bursts, silences) and let the reader judge. No code is copied.
//
//   parseAstats        pure: ffmpeg astats text -> [{ t, db }] every 100 ms
//   rollingMedian      pure
//   burstsFromSeries   pure: stretches well over the rolling median level (laughter, applause, shouts, a hit)
//   silencesFromSeries pure: long stretches of near nothing
//   holdHints          pure: shots over holdSec
//   mergeHints         pure: one list in time order with ids 1..n (the "h:3" evidence refs)
//   loudSeries         ffmpeg: the level series of a file
import { spawnSync } from 'node:child_process'

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

const r2 = (n) => Math.round(n * 100) / 100
const r1 = (n) => Math.round(n * 10) / 10

/** The RMS level per 100 ms block from `ametadata=print` output: [{ t, db }]. -inf (digital silence) reads as -100. */
export function parseAstats(text) {
  const out = []
  let t = null
  for (const line of String(text).split('\n')) {
    const a = /pts_time:([\d.]+)/.exec(line)
    if (a) t = Number(a[1])
    const b = /RMS_level=(-?[\d.]+|-?inf|nan)/i.exec(line)
    if (b && t !== null) {
      const v = Number(b[1])
      out.push({ t, db: Number.isFinite(v) ? v : -100 })
      t = null
    }
  }
  return out
}

/** The median of the values in a window of `half` samples either side, for every sample. */
export function rollingMedian(values, half) {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - half), i + half + 1).sort((a, b) => a - b)
    const n = w.length
    return n % 2 ? w[(n - 1) / 2] : (w[n / 2 - 1] + w[n / 2]) / 2
  })
}

const runs = (flags, series, minLen, gapSamples) => {
  // runs of true flags; runs closer than gapSamples join into one
  const out = []
  let s = -1
  for (let i = 0; i <= flags.length; i++) {
    if (i < flags.length && flags[i]) {
      if (s < 0) s = i
    } else if (s >= 0) {
      const prev = out[out.length - 1]
      if (prev && s - prev.end <= gapSamples) prev.end = i
      else out.push({ start: s, end: i })
      s = -1
    }
  }
  return out.filter((r) => r.end - r.start >= minLen)
}

/**
 * Loud bursts: stretches at least burstRiseDb over the rolling median level of the windowSec around them and above burstMinDb,
 * at least burstMinSec long, joined when closer than burstMergeSec. [{ kind: 'burst', start, end, peakDb, riseDb }].
 */
export function burstsFromSeries(series, { windowSec = 10, stepSec = 0.1, burstRiseDb = 9, burstMinDb = -40, burstMinSec = 0.3, burstMergeSec = 1 } = {}) {
  if (!series.length) return []
  const med = rollingMedian(series.map((p) => p.db), Math.round(windowSec / stepSec / 2))
  const flags = series.map((p, i) => p.db >= burstMinDb && p.db - med[i] >= burstRiseDb)
  return runs(flags, series, Math.round(burstMinSec / stepSec), Math.round(burstMergeSec / stepSec)).map(({ start, end }) => {
    const seg = series.slice(start, end)
    return { kind: 'burst', start: r2(series[start].t), end: r2(series[end - 1].t + stepSec), peakDb: r1(Math.max(...seg.map((p) => p.db))), riseDb: r1(Math.max(...seg.map((p, k) => p.db - med[start + k]))) }
  })
}

/** Silences: at least silenceMinSec under silenceDb. [{ kind: 'silence', start, end }]. */
export function silencesFromSeries(series, { stepSec = 0.1, silenceDb = -55, silenceMinSec = 2.5 } = {}) {
  const flags = series.map((p) => p.db <= silenceDb)
  return runs(flags, series, Math.round(silenceMinSec / stepSec), 0).map(({ start, end }) => ({ kind: 'silence', start: r2(series[start].t), end: r2(series[end - 1].t + stepSec) }))
}

/** Holds: shots longer than holdSec. [{ kind: 'hold', start, end }]. shots: [{ start, len }]. */
export const holdHints = (shots, { holdSec = 20 } = {}) => shots.filter((s) => s.len > holdSec).map((s) => ({ kind: 'hold', start: r2(s.start), end: r2(s.start + s.len) }))

const noteOf = (h) => (h.kind === 'burst' ? `loud burst, ${h.riseDb} dB over the usual level (peak ${h.peakDb} dB)` : h.kind === 'silence' ? `silence of ${r1(h.end - h.start)} s` : `hold: one shot for ${r1(h.end - h.start)} s`)

/** All hints in time order with an id from 1: [{ id, kind, start, end, note, ... }]. */
export function mergeHints(...lists) {
  return lists.flat().sort((a, b) => a.start - b.start || a.kind.localeCompare(b.kind)).map((h, i) => ({ id: i + 1, ...h, note: noteOf(h) }))
}

/** The level series of the audio of a file, one point per 100 ms ([] when the file has no sound). */
export function loudSeries(file, { stepSec = 0.1 } = {}) {
  const rate = 16000
  const af = `aresample=${rate},asetnsamples=n=${Math.round(rate * stepSec)}:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-`
  const [c, a] = heavyCmd('ffmpeg', ['-v', 'error', '-nostats', '-threads', String(FF_THREADS), '-i', file, '-vn', '-af', af, '-f', 'null', '-'])
  const r = spawnSync(c, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0 && !/does not contain any stream|matches no streams/i.test(r.stderr || '')) throw new Error(`ffmpeg could not read the sound of ${file}: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  return parseAstats(r.stdout)
}
