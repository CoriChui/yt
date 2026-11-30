// replayed-footage: the same source frames must not play in two beats (a replay reads as a repeated shot).
// Beats: { n, src, inSec, durSec, refrain }; durSec is source time, so a speed change never alters the range. A refrain beat repeats on purpose. The minimum overlap is qa.replay.minSec.
import { DEFAULT_QA } from './qa-config.mjs';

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
