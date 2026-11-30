// same-moment-zoom: two beats in a row that show the same stretch of one recording through nearly the same window (one a little tighter) read as one
// shot played twice, only zoomed (owner on real-miami beats 2 and 3: "the same only zoomed in a little"). replayed-footage looks
// at source frames alone; this one also looks at where in the picture the window sits, so a different half of a split is fine.
// A window is { src, rect: [x, y, w, h] in the recording's pixels, from, to } in source seconds. Beats: { n, src, inSec, durSec, speed, frame }.
import { DEFAULT_QA } from './qa-config.mjs';
import { parseTime } from './timeline.mjs';

const num = (x) => { try { return parseTime(x, 'in'); } catch { return null; } };
const rectOk = (r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[2] > 0 && r[3] > 0;

/** The windows a beat shows: a crop is one, a stack is its two panels. Follow, or no frame, has none (it has no fixed window). */
export function windowsOf(b) {
  const f = b.frame;
  if (!f || typeof f !== 'object' || !(b.durSec > 0) || !b.src) return [];
  const span = b.durSec * (b.speed ?? 1);
  const own = (src, rect, from) => (rectOk(rect) && from !== null ? [{ src, rect, from, to: from + span }] : []);
  if (f.mode === 'crop') return own(b.src, f.crop, b.inSec);
  if (f.mode === 'stack') {
    const bottom = f.bottom ? own(f.bottom.src ?? b.src, f.bottom.crop, f.bottom.in === undefined ? b.inSec : num(f.bottom.in)) : [];
    return [...own(b.src, f.top?.crop, b.inSec), ...bottom];
  }
  return [];
}

const area = (r) => r[2] * r[3];
const overlap = (a, b) => {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
};

const total = (w) => w.reduce((s, x) => s + area(x.rect), 0);

/** How much smaller the tighter beat's windows are than the wider one's, 0 to 1 (1: the same size, a zoom of nothing). */
export function sizeRatio(a, b) {
  const [x, y] = [total(windowsOf(a)), total(windowsOf(b))];
  return x && y ? Math.min(x, y) / Math.max(x, y) : 1;
}

/**
 * The share of the smaller picture that the other one also shows: the area the windows have in common (same recording, the
 * stretches of it touching or within gapSec) over the smaller of the two beats' total window areas. 0 to 1.
 */
export function sharedShare(a, b, gapSec) {
  const wa = windowsOf(a);
  const wb = windowsOf(b);
  if (!wa.length || !wb.length) return 0;
  let shared = 0;
  for (const x of wa) for (const y of wb) {
    if (x.src !== y.src || y.from - x.to > gapSec || x.from - y.to > gapSec) continue;
    shared += overlap(x.rect, y.rect);
  }
  return Math.min(1, shared / Math.min(total(wa), total(wb)));
}

/** Flags on the later beat of each pair of neighbours; a beat marked refrain is let through. beats in cut order. */
export function checkSameMoment(beats, th = DEFAULT_QA.sameMoment) {
  const out = [];
  for (let i = 1; i < beats.length; i++) {
    const [a, b] = [beats[i - 1], beats[i]];
    if (b.refrain) continue;
    const share = sharedShare(a, b, th.gapSec);
    if (share < th.minShare) continue;
    // the same size of window is one take cut in two (or a plain replay, which replayed-footage names), not a zoom
    if (sizeRatio(a, b) > th.maxSizeRatio) continue;
    const src = windowsOf(b)[0].src;
    out.push({ beat: b.n, rule: 'same-moment-zoom', severity: 'warn', evidence: `beat ${b.n} shows the same part of ${src} as beat ${a.n}, ${Math.round(share * 100)}% of its picture, from the same moment, only framed a little differently: it reads as one shot played twice. Show another moment or another part of the frame, or waive it with the reason` });
  }
  return out;
}
