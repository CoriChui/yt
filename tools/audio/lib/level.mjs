// yt audio level: every line of a reading brought to the median line's loudness, line by line, with short gain ramps in
// the silence around each line. The maths here is pure; measuring a line (ffmpeg ebur128) is passed in.
const round1 = (x) => Math.round(x * 10) / 10;

export function median(v) {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The 5th to 95th percentile range of the loudness values, in dB (linear interpolation). */
export function spreadDb(values) {
  if (values.length < 2) return 0;
  const s = [...values].sort((a, b) => a - b);
  const at = (p) => {
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
  };
  return at(0.95) - at(0.05);
}

/**
 * levels: [{ n, lufs }] measured per line. A line more than toleranceDb from the median moves to the median, by at most
 * maxDb either way. Returns { median, gains: [{ n, lufs, db, wanted }] } for the lines that move; `wanted` is the full
 * distance when maxDb cut it short.
 */
export function levelPlan(levels, { toleranceDb, maxDb }) {
  if (!levels.length) return { median: null, gains: [] };
  const mid = median(levels.map((l) => l.lufs));
  const gains = [];
  for (const l of levels) {
    const wanted = mid - l.lufs;
    if (Math.abs(wanted) <= toleranceDb) continue;
    gains.push({ n: l.n, lufs: l.lufs, db: round1(Math.max(-maxDb, Math.min(maxDb, wanted))), wanted: round1(wanted) });
  }
  return { median: mid, gains };
}

/** The sample index of the quietest 20 ms window centre between two times (seconds), for a gain step between lines that touch. */
export function quietestPoint(x, rate, from, to, winSec = 0.02) {
  const w = Math.max(1, Math.round(winSec * rate));
  const a = Math.max(0, Math.round(from * rate));
  const b = Math.min(x.length, Math.round(to * rate));
  let best = (a + b) >> 1;
  let bestE = Infinity;
  for (let i = a; i + w <= b; i += Math.max(1, w >> 1)) {
    let e = 0;
    for (let k = i; k < i + w; k++) e += x[k] * x[k];
    if (e < bestE) { bestE = e; best = i + (w >> 1); }
  }
  return best / rate;
}

/**
 * The gain curve: lines [{ start, end, db }] (every line of the reading, sorted; db 0 for a line that stays), a ramp of
 * rampSec between one line's gain and the next. A line's own samples get its one gain. Where the silence between two
 * lines is at least two ramps long, each ramp sits next to its own line inside that silence. Where it is shorter, or the
 * lines touch, one ramp is placed at the quietest point between them (x, the samples, is used to find it).
 */
export function gainCurve(length, rate, lines, rampSec, x = null) {
  const g = (l) => 10 ** ((l.db ?? 0) / 20);
  const pts = [];
  const push = (t, v) => pts.push([Math.max(t, pts.length ? pts[pts.length - 1][0] : -Infinity), v]);
  const first = lines[0];
  push(first.start - rampSec, 1);
  push(first.start, g(first));
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    const gap = b.start - a.end;
    if (gap >= 2 * rampSec) {
      push(a.end, g(a));
      push(a.end + rampSec, 1);
      push(b.start - rampSec, 1);
      push(b.start, g(b));
    } else {
      const lo = Math.min(a.end, b.start);
      const hi = Math.max(a.end, b.start);
      // a real silence between the lines holds the step; lines that touch or overlap have it at the quietest point near the join
      const c = x ? (hi - lo >= 0.02 ? quietestPoint(x, rate, lo, hi) : quietestPoint(x, rate, lo - 0.1, hi + 0.1)) : (lo + hi) / 2;
      push(c - rampSec / 2, g(a));
      push(c + rampSec / 2, g(b));
    }
  }
  const last = lines[lines.length - 1];
  push(last.end, g(last));
  push(last.end + rampSec, 1);
  const out = new Float32Array(length).fill(1);
  const idx = (t) => Math.max(0, Math.min(length, Math.round(t * rate)));
  for (let k = 0; k + 1 < pts.length; k++) {
    const [t0, v0] = pts[k];
    const [t1, v1] = pts[k + 1];
    const i0 = idx(t0);
    const i1 = idx(t1);
    for (let i = i0; i < i1; i++) out[i] = i1 === i0 ? v1 : v0 + ((v1 - v0) * (i - i0)) / (i1 - i0);
  }
  return out;
}

/** The loudness values as printed in the report: one decimal. */
export const fmtDb = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
