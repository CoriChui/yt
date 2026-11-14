// Where the voice really starts, against where whisper says a word starts. Measured once on a real voice to set
// audio.wordTiming.offsetSec (docs/how-to/time-the-voice.md, "Calibrate the word times").
//
// What the offset is for: with DTW, a word's start is the DTW time of the token before it plus offsetSec, so it is
// meant for a word that follows another word closely. The first word of a line after a silence follows the last token
// of the line before it, a gap away, and says nothing about the offset. So the measurement uses words inside a line:
// for each, the true onset is the end of the short quiet stretch (at least minQuietSec, a stop closure or a breath)
// just before the word, found where the level comes back to within withinDb of the loudest window around the word.
const WIN = 0.01;

/** Level in dB of each 10 ms window of the samples (RMS). */
export function windowLevels(x, rate, winSec = WIN) {
  const w = Math.round(winSec * rate);
  const out = new Float32Array(Math.floor(x.length / w));
  for (let i = 0; i < out.length; i++) {
    let e = 0;
    for (let k = i * w; k < (i + 1) * w; k++) e += x[k] * x[k];
    out[i] = 10 * Math.log10(e / w + 1e-12);
  }
  return out;
}

/**
 * Seconds at which the voice comes back after a quiet stretch, near `near` (seconds), or null when there is no such stretch.
 * db: windowLevels. The stretch is windows more than withinDb under the loudest window from lookSec before to refSec after
 * `near`, at least minQuietSec long; the one that ends nearest to `near` (within lookSec either side) counts.
 */
export function onsetNear(db, near, { winSec = WIN, withinDb = 25, lookSec = 0.3, refSec = 0.6, minQuietSec = 0.03 } = {}) {
  const k0 = Math.max(0, Math.round((near - lookSec) / winSec));
  const kEnd = Math.min(db.length - 1, Math.round((near + lookSec) / winSec));
  const kRef = Math.min(db.length - 1, Math.round((near + refSec) / winSec));
  let ref = -Infinity;
  for (let k = k0; k <= kRef; k++) ref = Math.max(ref, db[k]);
  if (ref < -70) return null;
  const floor = ref - withinDb;
  const need = Math.round(minQuietSec / winSec);
  let best = null;
  for (let k = k0; k <= kEnd; k++) {
    if (db[k] >= floor) continue;
    let e = k;
    while (e <= kEnd && db[e] < floor) e++;
    if (e - k >= need && e <= kEnd) {
      const t = e * winSec;
      if (best == null || Math.abs(t - near) < Math.abs(best - near)) best = t;
    }
    k = e;
  }
  return best;
}

/**
 * Where the voice starts again after a pause between t0 and t1 (seconds), or null. db: windowLevels. The pause is the last
 * stretch of at least minQuietSec where the level stays more than withinDb under the loudest window of the word that
 * follows (t1 - 0.05 to t1 + refSec); the voice starts where that stretch ends. Used for the first word after a pause, whose
 * DTW start would otherwise be the end of the line before it.
 */
export function onsetAfterPause(db, t0, t1, { winSec = WIN, withinDb = 25, refSec = 0.4, minQuietSec = 0.15 } = {}) {
  const k0 = Math.max(0, Math.floor(t0 / winSec));
  const k1 = Math.min(db.length - 1, Math.ceil(t1 / winSec));
  const kRef = Math.min(db.length - 1, Math.ceil((t1 + refSec) / winSec));
  let ref = -Infinity;
  for (let k = Math.max(k0, Math.floor((t1 - 0.05) / winSec)); k <= kRef; k++) ref = Math.max(ref, db[k]);
  if (ref < -70) return null;
  const floor = ref - withinDb;
  const need = Math.round(minQuietSec / winSec);
  let best = null;
  for (let k = k0; k <= k1; k++) {
    if (db[k] >= floor) continue;
    let e = k;
    while (e <= k1 && db[e] < floor) e++;
    if (e - k >= need && e <= k1) best = e * winSec;
    k = e;
  }
  return best;
}

const quantile = (s, p) => {
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const ms = (x) => Math.round(x * 1000) / 1000;

/**
 * words: [{ word, start, end }] as heard; lines: [{ start, end }] where each line sits in the file. Uses each word inside a
 * line (from 0.3 s after its start to 0.1 s before its end) that starts within maxGapSec of the end of the word before it.
 * A difference is whisper's start minus the true onset: positive means whisper is late, so offsetSec should go down by
 * the median. Returns { n, median, p10, p90, spread, diffs: [{ word, heard, onset, diff }] }.
 */
export function measureOffset(x, rate, words, lines, { maxGapSec = 0.4, ...opts } = {}) {
  const db = windowLevels(x, rate);
  const inside = (t) => lines.some((l) => t >= l.start + 0.3 && t <= l.end - 0.1);
  const diffs = [];
  for (let i = 1; i < words.length; i++) {
    const h = words[i].start;
    if (!inside(h) || h - words[i - 1].end > maxGapSec) continue;
    const onset = onsetNear(db, h, opts);
    if (onset != null) diffs.push({ word: words[i].word, heard: h, onset: ms(onset), diff: ms(h - onset) });
  }
  const s = diffs.map((d) => d.diff).sort((a, b) => a - b);
  if (!s.length) return { n: 0, median: null, p10: null, p90: null, spread: null, diffs };
  return { n: s.length, median: ms(quantile(s, 0.5)), p10: ms(quantile(s, 0.1)), p90: ms(quantile(s, 0.9)), spread: ms(quantile(s, 0.9) - quantile(s, 0.1)), diffs };
}
