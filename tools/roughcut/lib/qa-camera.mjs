// Two checks on designed beats (motion graphics): the whole picture must not move like a camera, and no content
// text may sit where the captions land. Both are warnings. Thresholds: qa.camera and qa.captionZone.
//   camera-move      the best scale and shift that turns the frame at qa.camera.fromAt of the beat into the one at toAt
//                    is a real improvement on no move, and larger than qa.camera.maxMove (scaled by the span)
//   caption-overlap  OCR lines whose bottom is below qa.captionZone.top of the frame (the burned-in label strip is not content)

import { DEFAULT_MOTION, DEFAULT_QA } from './qa-config.mjs';
import { ffmpeg } from './ffpool.mjs';

export const GRAY_W = 240;
export const GRAY_H = 135;

/** Bilinear sample of a gray image at (x, y), or -1 outside. */
function at(g, w, h, x, y) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return -1;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  return (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx) * (1 - fy) + (g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx) * fy;
}

/** Mean absolute difference between b and a moved by scale s about the centre and shifted by (dx, dy) pixels. */
function diff(a, b, w, h, s, dx, dy) {
  let sum = 0;
  let n = 0;
  const cx = w / 2;
  const cy = h / 2;
  for (let y = Math.floor(h * 0.08); y < h * 0.92; y += 1) {
    for (let x = Math.floor(w * 0.08); x < w * 0.92; x += 1) {
      const v = at(a, w, h, (x - dx - cx) / s + cx, (y - dy - cy) / s + cy);
      if (v < 0) continue;
      sum += Math.abs(v - b[y * w + x]);
      n++;
    }
  }
  return n ? sum / n : 1e9;
}

/**
 * How the content of frame b sits against frame a: the best scale and shift (dx, dy as shares of the frame) that turn a into b,
 * and gain (best difference over the difference with no move; low means a move explains the change). Gray frames of w x h bytes.
 */
export function fitMove(a, b, w = GRAY_W, h = GRAY_H) {
  const base = diff(a, b, w, h, 1, 0, 0);
  let best = { s: 1, dx: 0, dy: 0, d: base };
  for (let s = 0.94; s <= 1.0601; s += 0.01) {
    for (let dx = -10; dx <= 10; dx += 2) {
      for (let dy = -6; dy <= 6; dy += 2) {
        const d = diff(a, b, w, h, s, dx, dy);
        if (d < best.d) best = { s, dx, dy, d };
      }
    }
  }
  const r = { ...best };
  for (let s = r.s - 0.01; s <= r.s + 0.0101; s += 0.0025) for (let dx = r.dx - 2; dx <= r.dx + 2; dx += 0.5) for (let dy = r.dy - 2; dy <= r.dy + 2; dy += 0.5) {
    const d = diff(a, b, w, h, s, dx, dy);
    if (d < best.d) best = { s, dx, dy, d };
  }
  return { scale: best.s, dx: best.dx / w, dy: best.dy / h, gain: base > 0 ? best.d / base : 1, base };
}

/** Does the shot declare a camera move between ideas (transition type camera, with a cause)? Such a beat may move; the transition budget counts it. */
export const declaresCamera = (shot) => {
  const tr = shot?.transition;
  return !!tr && typeof tr === 'object' && tr.type === 'camera' && String(tr.cause ?? '').trim() !== '';
};

/**
 * The scale a beat may gain from the kit's own slow drift (tools/motion/hf/_shared): `rate` a second (config motion.drift, or motion.peakDrift on a
 * story peak) over the `sec` seconds the two frames are apart (the beat's length times span). The drift is the kit's, capped by config, so it is not a camera move.
 */
export const driftAllowance = (drift, sec, span = 1) => Math.max(0, drift?.rate ?? 0) * Math.max(0, sec ?? 0) * Math.max(0, span);

/**
 * Does the move exceed the budget? span: the share of the beat the two frames are apart. `drift` is the scale the kit's drift may add (driftAllowance);
 * it widens the scale budget only, a shift is never the kit's drift. Returns the problem text or null.
 */
export function cameraProblem(m, span = 1, th = DEFAULT_QA.camera, drift = 0) {
  const budget = th.maxMove * Math.max(0.2, span);
  if (m.base < th.minDiff || m.gain > th.maxGain) return null; // nothing differs, or no move explains the difference
  const sc = Math.abs(m.scale - 1);
  const sh = Math.max(Math.abs(m.dx), Math.abs(m.dy));
  if (sc >= budget + drift) return `the whole picture scales by ${(sc * 100).toFixed(1)}% over the beat (at most ${(th.maxMove * 100).toFixed(1)}%): a camera move`;
  if (sh >= budget) return `the whole picture moves by ${(sh * 100).toFixed(1)}% of the frame over the beat (at most ${(th.maxMove * 100).toFixed(1)}%): a camera move`;
  return null;
}

/** A picture file (a jpg of the preview) as GRAY_W x GRAY_H gray bytes, or null. */
export async function grayOfFile(file) {
  const r = await ffmpeg(['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${GRAY_W}:${GRAY_H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: GRAY_W * GRAY_H + 1024 });
  return r.status === 0 && r.stdout.length === GRAY_W * GRAY_H ? new Uint8Array(r.stdout) : null;
}

/** rows: [{ beat, move, span, sec? }]; sec is the beat's length, which gives the kit's drift its allowance (drift: { rate } from config motion.drift). */
export function checkCamera(rows, th = DEFAULT_QA.camera, drift = DEFAULT_MOTION.drift !== undefined ? { rate: DEFAULT_MOTION.drift } : null) {
  const flags = [];
  for (const r of rows) {
    const p = cameraProblem(r.move, r.span, th, r.sec ? driftAllowance(drift, r.sec, r.span) : 0);
    if (p) flags.push({ beat: r.beat, rule: 'camera-move', severity: 'warn', evidence: p });
  }
  return flags;
}

/** OCR lines { text, box: [x, y, w, h] } (0..1, top left) that reach into the caption zone. The label strip at the bottom is not content. */
export function linesInCaptionZone(lines, th = DEFAULT_QA.captionZone, labelStrip = DEFAULT_QA.pixels.labelStrip) {
  return lines.filter((l) => l.box && l.text.replace(/[^a-z0-9]/gi, '').length >= th.minChars && l.box[1] + l.box[3] > th.top && l.box[1] < Math.min(labelStrip, th.bottom ?? 1));
}

/** rows: [{ beat, at, lines }] in time order. One flag per beat, the first. at is seconds into the preview (flag time). */
export function checkCaptionZone(rows, th = DEFAULT_QA.captionZone) {
  const seen = new Set();
  const flags = [];
  for (const r of rows) {
    if (seen.has(r.beat)) continue;
    seen.add(r.beat);
    const l = r.lines[0];
    flags.push({ beat: r.beat, rule: 'caption-overlap', severity: 'warn', t: r.at, evidence: `content text "${l.text.slice(0, 40)}" reaches the caption zone (${(th.bottom ?? 1) < 1 ? `${Math.round(th.top * 100)}% to ${Math.round(th.bottom * 100)}%` : `below ${Math.round(th.top * 100)}%`} of the frame) at ${r.at.toFixed(1)} s: the captions would cover it` });
  }
  return flags;
}
