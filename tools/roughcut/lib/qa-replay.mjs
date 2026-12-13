// replayed-footage: the same source frames must not play in two beats (a replay reads as a repeated shot).
// Beats: { n, src, inSec, durSec, refrain }; durSec is source time, so a speed change never alters the range. A refrain beat repeats on purpose. The minimum overlap is qa.replay.minSec.
import { DEFAULT_QA } from './qa-config.mjs';
import { dhash, hamming, mad } from './qa-pixels.mjs';
import { fmtTimeline } from './timeline.mjs';

/** Compare actual pictures around each join, including a designed shot's independent plate. */
export function checkRepeatedPictures(rows, w, h, th = DEFAULT_QA.pixels) {
  const flags = [];
  const cfg = { ...th, labelStrip: 1 };
  const valid = f => f.gray?.length === w * h;
  const contrast = f => {
    let lo = 255, hi = 0;
    for (const v of f.gray) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return hi - lo >= 20;
  };
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (b.refrain) continue;
    const prepare = frames => frames.filter(f => valid(f) && contrast(f)).map(f => ({ ...f, hash: dhash(f.gray, w, h, cfg) }));
    const before = prepare(a.frames.filter(f => f.t >= a.end - 1));
    const after = prepare(b.frames.filter(f => f.t < b.start + 1));
    let match;
    for (const y of after) {
      for (const x of before) {
        const bits = hamming(x.hash, y.hash);
        if (bits > cfg.dupBits) continue;
        const difference = mad(x.gray, y.gray, w, h, cfg);
        if (difference <= cfg.dupMad) { match = { x, y, bits, difference }; break; }
      }
      if (match) break;
    }
    if (match) flags.push({ beat: b.n, rule: 'repeated-picture', severity: 'warn', t: match.y.t,
      evidence: `beat ${b.n} repeats a picture from beat ${a.n} at ${fmtTimeline(match.y.t)} (${match.bits} of 256 hash bits and ${match.difference.toFixed(1)} gray levels apart); choose another base moment or mark an intentional refrain` });
  }
  return flags;
}

/** Overlaps of source ranges per recording. Returns [{ a, b, src, from, to }], a before b. */
export function replayedRanges(beats, minSec = DEFAULT_QA.replay.minSec) {
  const by = new Map();
  for (const b of beats) {
    if (!b.src || b.inSec === undefined || b.inSec === null || !(b.durSec > 0)) continue;
    by.set(b.src, [...(by.get(b.src) ?? []), { n: b.n, from: b.inSec, to: b.inSec + b.durSec }]);
  }
  const out = [];
  for (const [src, list] of by) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const from = Math.max(list[i].from, list[j].from);
      const to = Math.min(list[i].to, list[j].to);
      if (to - from >= minSec) out.push({ a: list[i].n, b: list[j].n, src, from: +from.toFixed(2), to: +to.toFixed(2) });
    }
  }
  return out;
}

export function checkReplay(beats, th = DEFAULT_QA.replay) {
  const refrain = new Set(beats.filter((b) => b.refrain).map((b) => b.n));
  return replayedRanges(beats, th.minSec)
    .filter((r) => !refrain.has(r.b))
    .map((r) => ({ beat: r.b, rule: 'replayed-footage', severity: 'warn', evidence: `beat ${r.b} plays ${r.src} from ${r.from} to ${r.to} s, the same frames as beat ${r.a}: a replay reads as a repeated shot (mark the beat "refrain" if it is meant)` }));
}
