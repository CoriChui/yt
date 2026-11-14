// Following the script while you speak: which script words have been said, from what the speech recognizer heard.
// The recognizer misspells names ("Gidra" for Ghidra) and drops or adds small words, so matching is loose: each heard word may
// match one of the next few script words, and the furthest match is where you are. Also measures pitch for the intonation
// read-out. Plain functions, used by the booth page and tested in Node.

/** Lowercase letters and digits only. */
export const norm = (w) => String(w).toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The script as tokens: every word of every line, split at hyphens ("reverse-engineering" is two spoken words).
 * Returns { tokens: [{ line, word, n }], first: [index of each line's first token] }.
 */
export function tokenize(lines) {
  const tokens = [], first = [];
  lines.forEach((l, i) => {
    first.push(tokens.length);
    l.words.forEach((w, j) => {
      for (const part of w.split(/[-–—/]/)) {
        const n = norm(part);
        if (n) tokens.push({ line: i, word: j, n });
      }
    });
  });
  return { tokens, first };
}

function lev(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

/** Whether a heard word is the script word: equal, or close enough for a misspelled name ("gidra" ~ "ghidra"). */
export function same(heard, script) {
  if (!heard || !script) return false;
  if (heard === script) return true;
  const L = Math.max(heard.length, script.length);
  if (L < 4) return false;
  return 1 - lev(heard, script) / L >= 0.6;
}

/**
 * Matches heard words to script tokens, starting at token `from`. Each heard word may match exactly one of the next `ahead`
 * tokens after the last match, or loosely one of the next 3; heard words that match nothing (fillers, mishearings) are passed over.
 * Returns [{ token, heard }] in order (heard: index into the heard list).
 */
export function follow(tokens, heard, from, ahead = 6) {
  const out = [];
  let p = from - 1;
  heard.forEach((h, k) => {
    const n = norm(h);
    if (!n) return;
    // an exact match may be up to `ahead` words on (skipped words were misheard); a loose one only within the next 3,
    // so a misheard word ("river" for "reverse") can't jump ahead to a lookalike ("over")
    const last = Math.min(tokens.length - 1, p + ahead);
    let hit = -1;
    for (let t = p + 1; t <= last && hit < 0; t++) if (n === tokens[t].n) hit = t;
    for (let t = p + 1; t <= Math.min(last, p + 3) && hit < 0; t++) if (same(n, tokens[t].n)) hit = t;
    if (hit >= 0) {
      out.push({ token: hit, heard: k });
      p = hit;
    }
  });
  return out;
}

/**
 * When each script word of a line was said, from timed heard words [{ w, s, e }] (timeline seconds).
 * Returns { times: [start seconds or null per token of the line], missed: [display words never heard] }.
 */
export function lineTimes(tokens, first, i, heard) {
  const a = first[i], b = i + 1 < first.length ? first[i + 1] : tokens.length;
  const mine = tokens.slice(a, b);
  const flat = heard.flatMap((h) => String(h.w).split(/[\s-–—/]+/).filter(Boolean).map((w) => ({ ...h, w })));
  const m = follow(mine, flat.map((h) => h.w), 0);
  const times = mine.map(() => null);
  for (const { token, heard: k } of m) times[token] = flat[k].s ?? null;
  const missed = [...new Set(mine.filter((_, k) => times[k] === null).map((t) => t.word))];
  return { times, missed };
}

/**
 * Pitch of a stretch of mono audio, every 20 ms, by autocorrelation between 70 and 400 Hz. Unvoiced or quiet frames are null.
 * Returns { hz: [Hz or null], step: seconds per value }.
 */
export function pitchTrack(x, rate, floorDb = -40) {
  const dec = Math.max(1, Math.round(rate / 12000));
  const r = rate / dec;
  const y = new Float32Array(Math.floor(x.length / dec));
  for (let i = 0; i < y.length; i++) y[i] = x[i * dec];
  const win = Math.round(r * 0.04), hop = Math.round(r * 0.02);
  const lo = Math.floor(r / 400), hi = Math.ceil(r / 70);
  const floor = 10 ** (floorDb / 20);
  const hz = [];
  for (let s = 0; s + win + hi < y.length; s += hop) {
    let e = 0;
    for (let j = s; j < s + win; j++) e += y[j] * y[j];
    if (Math.sqrt(e / win) < floor) { hz.push(null); continue; }
    let best = 0, lag = 0;
    for (let L = lo; L <= hi; L++) {
      let c = 0, e2 = 0;
      for (let j = s; j < s + win; j++) { c += y[j] * y[j + L]; e2 += y[j + L] * y[j + L]; }
      const v = c / Math.sqrt(e * e2 + 1e-12);
      if (v > best) { best = v; lag = L; }
    }
    hz.push(best > 0.5 ? r / lag : null);
  }
  return { hz, step: hop / r };
}

/** Pitch summary of a track: range in semitones (5th to 95th percentile) and the direction of the last 0.4 s of voice. */
export function pitchSummary({ hz, step }) {
  const v = hz.filter((h) => h);
  if (v.length < 5) return null;
  const st = v.map((h) => 12 * Math.log2(h / 100)).sort((a, b) => a - b);
  const q = (p) => st[Math.min(st.length - 1, Math.floor(p * st.length))];
  const range = q(0.95) - q(0.05);
  const idx = hz.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
  const lastI = idx[idx.length - 1];
  const tail = idx.filter((i) => i >= lastI - Math.round(0.4 / step)).map((i) => 12 * Math.log2(hz[i] / 100));
  const half = Math.max(1, Math.floor(tail.length / 2));
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const slope = avg(tail.slice(-half)) - avg(tail.slice(0, half));
  return { range: +range.toFixed(1), end: slope < -1 ? 'falls' : slope > 1 ? 'rises' : 'level' };
}
