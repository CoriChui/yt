// Dips and replays on a retention curve that is already on the timeline (lib/retention.mjs mapCurve).
// A dip: the curve falls more than dipPoints within windowSec, after the first 3% of the video (the start
// always falls). It is read on the curve's running low, so the way back down after a replay bump is not
// a dip: nobody left there. It sits where the steepest step of the fall starts. A replay: the curve rises
// more than dipPoints within windowSec (people went back to watch it again); it sits at the top of the rise.
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';

export const SKIP_START = 0.03;

const r1 = (x) => Math.round(x * 10) / 10;

/** Index spans [i, j] where value(j) - value(i) is past the threshold (sign: -1 falls, +1 rises), merged where they overlap. */
function spans(pts, values, { points, windowSec, sign }) {
  const found = [];
  for (let i = 0; i < pts.length; i++) {
    let best = null;
    for (let j = i + 1; j < pts.length && pts[j].sec <= pts[i].sec + windowSec + 1e-6; j++) {
      const change = sign * (values[j] - values[i]);
      if (change > points && (!best || change > best.change)) best = { j, change };
    }
    if (best) found.push([i, best.j]);
  }
  const merged = [];
  for (const [i, j] of found) {
    const last = merged.at(-1);
    if (last && i <= last[1]) last[1] = Math.max(last[1], j);
    else merged.push([i, j]);
  }
  return merged;
}

const after = (pts, durationSec) => pts.filter((p) => p.sec >= SKIP_START * durationSec - 1e-6);

/** [{ at, sec, from, to, points, beat }]: from and to bound the fall, at is the steepest step in it. */
export function findDips(points, { dipPoints, windowSec, durationSec }) {
  const pts = after(points, durationSec);
  let low = Infinity;
  const env = pts.map((p) => (low = Math.min(low, p.watch)));
  return spans(pts, env, { points: dipPoints, windowSec, sign: -1 }).map(([i, j]) => {
    let k = i;
    for (let x = i; x < j; x++) if (env[x] - env[x + 1] > env[k] - env[k + 1]) k = x;
    return { at: fmtTimeline(pts[k].sec), sec: pts[k].sec, from: fmtTimeline(pts[i].sec), to: fmtTimeline(pts[j].sec), points: r1(env[i] - env[j]), beat: pts[k].beat };
  });
}

/** [{ at, sec, from, to, points, beat }]: from and to bound the rise, at is its top. */
export function findReplays(points, { dipPoints, windowSec, durationSec }) {
  const pts = after(points, durationSec);
  const w = pts.map((p) => p.watch);
  return spans(pts, w, { points: dipPoints, windowSec, sign: 1 }).map(([i, j]) => {
    let k = i;
    for (let x = i; x <= j; x++) if (w[x] > w[k]) k = x;
    return { at: fmtTimeline(pts[k].sec), sec: pts[k].sec, from: fmtTimeline(pts[i].sec), to: fmtTimeline(pts[j].sec), points: r1(w[k] - w[i]), beat: pts[k].beat };
  });
}
