// backdrop-mismatch: every shot of a video sits on the one backdrop. The empty edge of each beat (the four corners of sampled frames) gives its
// edge colour; the video's own backdrop is the most common edge colour across its beats; a beat whose edge colour is further from it than
// `qa.backdrop.tolerance` is flagged. Full-bleed footage beats are skipped (their corners are footage, not backdrop). Pure functions of RGB
// frames, so tests feed them made-up pictures.
import { DEFAULT_QA } from './qa-config.mjs';
import { framesAt } from './qa-height.mjs';

const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const dist = (a, b) => Math.max(...a.map((v, j) => Math.abs(v - b[j])));

/** The mean colour of each of the four corner patches of an RGB frame (Uint8 w*h*3): [[r, g, b] x 4]. */
export function cornerColours(rgb, w, h, th = DEFAULT_QA.backdrop) {
  const pw = Math.max(1, Math.round(th.patch * w));
  const ph = Math.max(1, Math.round(th.patch * h));
  return [[0, 0], [w - pw, 0], [0, h - ph], [w - pw, h - ph]].map(([x0, y0]) => {
    const sum = [0, 0, 0];
    for (let y = y0; y < y0 + ph; y++) for (let x = x0; x < x0 + pw; x++) for (let j = 0; j < 3; j++) sum[j] += rgb[(y * w + x) * 3 + j];
    return sum.map((v) => v / (pw * ph));
  });
}

/** Mean absolute step between neighbouring pixels along the outer ring of a frame, in levels: smooth for a backdrop, rough for footage. */
function ringRoughness(rgb, w, h) {
  let sum = 0;
  let n = 0;
  const step = (i, k) => { for (let j = 0; j < 3; j++) { sum += Math.abs(rgb[i * 3 + j] - rgb[k * 3 + j]); n++; } };
  for (let x = 1; x < w; x++) { step(x, x - 1); step((h - 1) * w + x, (h - 1) * w + x - 1); }
  for (let y = 1; y < h; y++) { step(y * w, (y - 1) * w); step(y * w + w - 1, (y - 1) * w + w - 1); }
  return n ? sum / n : 0;
}

/**
 * The edge colour of one beat from its frames: { colour: [r, g, b], full }. The colour is the median of the corner colours over the frames; full is
 * true when the corners disagree (a picture, not a backdrop) or the border is rough (footage runs to the edge).
 */
export function beatEdge(frames, w, h, th = DEFAULT_QA.backdrop) {
  const got = frames.filter(Boolean);
  if (!got.length) return { colour: null, full: false };
  const corners = got.flatMap((f) => cornerColours(f, w, h, th));
  const colour = [0, 1, 2].map((j) => median(corners.map((c) => c[j])));
  const spread = Math.max(...corners.map((c) => dist(c, colour)));
  const rough = Math.max(...got.map((f) => ringRoughness(f, w, h)));
  return { colour, full: spread > th.fullSpread || rough > th.roughness };
}

/** The most common colour of a list: the one with the most colours within `tol` of it, averaged over that cluster. */
export function commonColour(colours, tol = DEFAULT_QA.backdrop.tolerance) {
  let best = null;
  for (const c of colours) {
    const near = colours.filter((d) => dist(c, d) <= tol);
    if (!best || near.length > best.length) best = near;
  }
  return best ? [0, 1, 2].map((j) => best.reduce((a, c) => a + c[j], 0) / best.length) : null;
}

/** rows: [{ beat, colour, full }]. One warn per beat whose edge colour is off the video's backdrop. Needs `minBeats` beats on an edge to have a backdrop at all. */
export function checkBackdropEdges(rows, th = DEFAULT_QA.backdrop) {
  const on = rows.filter((r) => r.colour && !r.full);
  if (on.length < th.minBeats) return [];
  const common = commonColour(on.map((r) => r.colour), th.tolerance);
  return on
    .filter((r) => dist(r.colour, common) > th.tolerance)
    .map((r) => ({
      beat: r.beat,
      rule: 'backdrop-mismatch',
      severity: 'warn',
      evidence: `the edge colour of this shot is rgb(${r.colour.map(Math.round).join(', ')}), the video's backdrop is rgb(${common.map(Math.round).join(', ')}): every shot sits on the one backdrop (look.motion.backdrop)`,
    }));
}

/** The edge rows of a preview: beats [{ n, start, end }] -> [{ beat, colour, full }]. */
export function previewEdges(video, beats, th = DEFAULT_QA.backdrop) {
  return beats.map((b) => ({ beat: b.n, ...beatEdge(framesAt(video, th.at.map((f) => b.start + f * (b.end - b.start)), th.w, th.h), th.w, th.h, th) }));
}

/** The backdrop-mismatch flags of a preview, ready for qa.mjs: [{ beat, rule, severity, evidence }]. config: the video's config (qa.backdrop). */
export function backdropFlags(video, beats, config = null) {
  const th = config?.qa?.backdrop ?? DEFAULT_QA.backdrop;
  return checkBackdropEdges(previewEdges(video, beats, th), th);
}
