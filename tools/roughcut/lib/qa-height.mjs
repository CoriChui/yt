// frame-height: how much of the frame's height a shot uses. Every shot sits on the one backdrop (tools/motion/lib/backdrop.mjs) and fills the
// frame height except a 4 percent margin above and below: content spans at least `qa.height.minShare` (0.85) of the height, 0.92 is the target.
// Burned-in captions are only in the final render and reserve nothing here.
// The measure works on a plain RGB frame: the content is every pixel that differs from the backdrop's own gradient, so it needs no OCR and no
// knowledge of the scene. Pure functions of a frame (ffmpeg sits at the bottom), so tests feed them made-up pictures.
import { spawnSync } from 'node:child_process';

import { backdropOf } from '../../motion/lib/backdrop.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

/** The preview burns the beat label into its bottom left corner (rows from this share of the height down, columns up to LABEL_X): not content. */
export const LABEL_Y = 0.953;
export const LABEL_X = 0.55;

/** The backdrop's colour at every pixel of a w x h frame (the shared vignette: an ellipse 46.9% x 75% at 50% / cy, the config falloff). */
export function backdropModel(w, h, backdrop = backdropOf()) {
  const { centreRgb: c, edgeRgb: e, vignette, cy } = backdrop;
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.sqrt((((x + 0.5) / w - 0.5) / 0.469) ** 2 + (((y + 0.5) / h - cy) / 0.75) ** 2);
      const k = Math.min(d, 1) ** vignette;
      for (let j = 0; j < 3; j++) out[(y * w + x) * 3 + j] = c[j] + (e[j] - c[j]) * k;
    }
  }
  return out;
}

/**
 * The content's box on an RGB frame (Uint8 w*h*3), as fractions of the frame: { x0, y0, x1, y1, w, h, full }, or null when nothing differs from the backdrop.
 * full: the content touches all four edges (a full-bleed picture), which passes whatever its share. opts.label masks the preview's burned-in label.
 */
export function contentBox(rgb, w, h, { model = backdropModel(w, h), label = false, diff = DEFAULT_QA.height.contentDiff, line = DEFAULT_QA.height.contentLine } = {}) {
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  const rowN = new Uint32Array(h);
  const colN = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (label && y >= LABEL_Y * h && x < LABEL_X * w) continue;
      rowN[y]++;
      colN[x]++;
      const i = (y * w + x) * 3;
      if (Math.max(Math.abs(rgb[i] - model[i]), Math.abs(rgb[i + 1] - model[i + 1]), Math.abs(rgb[i + 2] - model[i + 2])) > diff) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  const hasRow = (y) => rowN[y] > 0 && rows[y] / rowN[y] >= line;
  const hasCol = (x) => colN[x] > 0 && cols[x] / colN[x] >= line;
  let y0 = 0;
  while (y0 < h && !hasRow(y0)) y0++;
  if (y0 === h) return null;
  let y1 = h;
  while (y1 > y0 && !hasRow(y1 - 1)) y1--;
  let x0 = 0;
  while (x0 < w && !hasCol(x0)) x0++;
  let x1 = w;
  while (x1 > x0 && !hasCol(x1 - 1)) x1--;
  const full = y0 === 0 && x0 === 0 && y1 === h && x1 === w;
  return { x0: x0 / w, y0: y0 / h, x1: x1 / w, y1: y1 / h, w: (x1 - x0) / w, h: (y1 - y0) / h, full };
}

/** The union of several boxes (the content over a shot's frames). */
export function unionBox(boxes) {
  const b = boxes.filter(Boolean);
  if (!b.length) return null;
  const x0 = Math.min(...b.map((v) => v.x0));
  const y0 = Math.min(...b.map((v) => v.y0));
  const x1 = Math.max(...b.map((v) => v.x1));
  const y1 = Math.max(...b.map((v) => v.y1));
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, full: b.some((v) => v.full) };
}

/**
 * The height check for one beat: its frames' boxes (one per sampled frame). The beat passes when its content is full-bleed, or the largest span it reaches
 * is at least `min` of the frame height. Returns { pass, share, box, full } (share: the largest height share over the frames).
 */
export function heightVerdict(boxes, min = DEFAULT_QA.height.minShare) {
  const b = boxes.filter(Boolean);
  if (!b.length) return { pass: true, share: 0, box: null, empty: true };
  const best = b.reduce((a, v) => (v.h > a.h ? v : a), b[0]);
  const full = b.some((v) => v.full);
  return { pass: full || best.h >= min, share: best.h, box: best, full };
}

/** rows: [{ n, pass, share, box }] from previewHeights. One warn per beat that fails. */
export function checkHeights(rows, th = DEFAULT_QA.height) {
  return rows
    .filter((r) => !r.pass)
    .map((r) => ({
      beat: r.n,
      rule: 'frame-height',
      severity: 'warn',
      evidence: `the content spans ${Math.round(r.share * 100)}% of the frame height (at least ${Math.round(th.minShare * 100)}%; ${r.box ? `${Math.round(r.box.w * 100)}% of the width` : 'nothing found'}): the shot leaves free space; fill the height or waive it with a reason`,
    }));
}

/** Frames of a video at the given times as RGB buffers of w x h (one ffmpeg call per frame). */
export function framesAt(video, times, w = 480, h = 270) {
  return times.map((t) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    return r.status === 0 && r.stdout.length === w * h * 3 ? new Uint8Array(r.stdout) : null;
  });
}

/** The height share of each beat of a preview: beats [{ n, start, end }], three frames each (a scene builds up, so its last frames are its fullest). Returns [{ n, pass, share, box, full }]. */
export function previewHeights(video, beats, { backdrop = backdropOf(), th = DEFAULT_QA.height } = {}) {
  const { w, h } = th;
  const model = backdropModel(w, h, backdrop);
  return beats.map((b) => {
    const frames = framesAt(video, th.at.map((f) => b.start + f * (b.end - b.start)), w, h);
    const boxes = frames.map((f) => (f ? contentBox(f, w, h, { model, label: true, diff: th.contentDiff, line: th.contentLine }) : null));
    return { n: b.n, ...heightVerdict(boxes, th.minShare) };
  });
}

/** The frame-height flags of a preview, ready for qa.mjs: [{ beat, rule, severity, evidence }]. config: the video's config (look.motion.backdrop, qa.height). */
export function heightFlags(video, beats, config = null) {
  return checkHeights(previewHeights(video, beats, { backdrop: backdropOf(config?.look?.motion?.backdrop), th: config?.qa?.height ?? DEFAULT_QA.height }), config?.qa?.height ?? DEFAULT_QA.height);
}
