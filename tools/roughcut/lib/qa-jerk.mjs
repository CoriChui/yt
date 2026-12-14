// Jerks in footage, read from the cut list and, for camera kicks, from a per-frame fit of the picture.
// Owner, 2026-12-14, on ai-vs-ai-rts (night/2026-12-12-ext): "the camera pushed in and bounced back for no reason",
// "the shot itself is continuous gameplay but it jerks, an unnecessary hardcut that bounces the shot back 1 sec",
// "occasional shot change that flicker for a sec, feels like fillers". Rules (qa.jerk, provisional), all errors,
// waivable with a reason like the others (family "recording" or "camera-kick"):
//   recording-rewind     a beat starts earlier in its recording than the beat before it ended (the shot jumps back)
//   recording-skip       a beat starts a little after the previous one ended, same recording (under skipSec: a stutter)
//   recording-flash      a short footage beat (under flashSec) between two beats of one recording (A-B-A)
//   recording-cut-edge   a beat window starts within edgeSec after a camera cut inside its source (a few frames of
//                        another view flash first). Needs the source's cut times (cut.sourceCuts, see sourceCutsOf)
//   camera-kick          a smooth run of frames in a designed shot where the footage window scales or shifts too fast
//   camera-bounce        the zoom velocity flips sign inside such a run: pushed in and bounced back
// A recording is the media file a key points to (two keys on one file are one recording). An excerpt key
// (cut.excerpts: { KEY: { of: "R1C", at: 12.3 } }) is a clip cut out of another key's file, starting `at` s into it.
import path from 'node:path';

import { DEFAULT_QA } from './qa-config.mjs';
import { fmtTimeline } from './timeline.mjs';

const T = (th) => ({ ...DEFAULT_QA.jerk, ...(th ?? {}) });

/** Where a media key's picture comes from: { rec, off } (rec: the file path, off: seconds into it that the key's second 0 sits at). */
export function recordingOf(key, media = {}, excerpts = {}) {
  const seen = new Set();
  let k = key;
  let off = 0;
  while (excerpts?.[k] && !seen.has(k)) {
    seen.add(k);
    off += Number(excerpts[k].at) || 0;
    k = excerpts[k].of;
  }
  const file = media?.[k];
  return { rec: file ? path.resolve(file) : `key:${k}`, off };
}

/**
 * beats in cut order: [{ n, kind, src, inSec, durSec, refrain, start (timeline s), flashOk }]. durSec is source time.
 * Returns [{ beat, rule, severity, evidence, t }].
 */
export function checkRecordingJoins(beats, { media = {}, excerpts = {}, sourceCuts = {} } = {}, th) {
  const C = T(th);
  const out = [];
  const info = beats.map((b) => {
    if (b.kind !== 'clip' || !b.src || !Number.isFinite(b.inSec) || !(b.durSec > 0)) return null;
    const r = recordingOf(b.src, media, excerpts);
    return { b, rec: r.rec, from: r.off + b.inSec, to: r.off + b.inSec + b.durSec, len: b.durSec / (b.speed || 1) };
  });
  const at = (b) => (Number.isFinite(b.start) ? ` (${fmtTimeline(b.start)})` : '');
  for (let i = 1; i < info.length; i++) {
    const a = info[i - 1];
    const x = info[i];
    if (!a || !x || x.b.refrain || a.rec !== x.rec) continue;
    const gap = x.from - a.to;
    if (gap < -C.tolSec) out.push({ beat: x.b.n, rule: 'recording-rewind', severity: 'error', t: x.b.start,
      evidence: `beat ${x.b.n}${at(x.b)} starts at ${x.from.toFixed(2)} s of the recording, ${(-gap).toFixed(2)} s before beat ${a.b.n} ended (${a.to.toFixed(2)} s): continuous footage jumps back and plays again. Start it where beat ${a.b.n} ends (or later, with a cause), or waive it with the reason` });
    else if (gap > C.tolSec && gap < C.skipSec) out.push({ beat: x.b.n, rule: 'recording-skip', severity: 'error', t: x.b.start,
      evidence: `beat ${x.b.n}${at(x.b)} skips ${gap.toFixed(2)} s of the recording after beat ${a.b.n} (limit ${C.skipSec} s): a hard cut inside one continuous shot reads as a stutter. Start it at ${a.to.toFixed(2)} s, or skip at least ${C.skipSec} s, or waive it with the reason` });
  }
  for (let i = 1; i < info.length - 1; i++) {
    const [a, m, z] = [info[i - 1], info[i], info[i + 1]];
    if (!a || !m || !z || m.b.flashOk || m.b.refrain || a.rec !== z.rec || m.rec === a.rec) continue;
    if (m.len < C.flashSec) out.push({ beat: m.b.n, rule: 'recording-flash', severity: 'error', t: m.b.start,
      evidence: `beat ${m.b.n}${at(m.b)} is ${m.len.toFixed(2)} s of another picture between beats ${a.b.n} and ${z.b.n}, which are one recording: it flashes like a filler (limit ${C.flashSec} s). Drop it, hold it longer, or waive it with the reason` });
  }
  for (const x of info) {
    if (!x || x.b.refrain) continue;
    const cuts = sourceCuts?.[x.rec] ?? sourceCuts?.[x.b.src] ?? [];
    const near = cuts.find((c) => x.from - c >= 0 && x.from - c < C.edgeSec);
    if (near !== undefined) out.push({ beat: x.b.n, rule: 'recording-cut-edge', severity: 'error', t: x.b.start,
      evidence: `beat ${x.b.n}${at(x.b)} starts ${(x.from - near).toFixed(2)} s after a camera cut in its source (cut at ${near.toFixed(2)} s, limit ${C.edgeSec} s): a few frames of the other view flash first. Start it at ${(near + C.edgeSec).toFixed(2)} s or later` });
  }
  return out;
}

/**
 * series: one entry per frame of a designed shot, [{ t, s, dx, dy }]: the scale (frame to frame, 1 = none) and shift in
 * pixels of the footage window against the frame before. Returns [{ rule, t, evidence }] in shot-local time.
 * Frames in the first startSkipSec, frames in `slides` ([[from, to]], a card slide) and hard cuts (a frame whose step is
 * over cutScale or cutPx, a single-frame spike) are left out, and a cut ends a run.
 */
export function detectKicks(series, { slides = [], fps = 30 } = {}, th) {
  const C = T(th);
  const out = [];
  const inSlide = (t) => slides.some(([a, b]) => t >= a && t <= b);
  let run = [];
  const flush = () => {
    if (run.length >= C.minFrames) {
      const vel = run.map((f) => f.s - 1).filter((v) => Math.abs(v) > C.maxScale * 0.2);
      const flip = vel.some((v, i) => i > 0 && Math.sign(v) !== Math.sign(vel[i - 1]));
      const t0 = run[0].t;
      const t1 = run[run.length - 1].t;
      const peakS = Math.max(...run.map((f) => Math.abs(f.s - 1)));
      const peakPx = Math.max(...run.map((f) => Math.hypot(f.dx, f.dy)));
      out.push({ rule: flip ? 'camera-bounce' : 'camera-kick', t: t0,
        evidence: `the picture of this shot ${flip ? 'pushes and bounces back' : 'kicks'} between ${t0.toFixed(2)} and ${t1.toFixed(2)} s into it (${run.length} frames, up to ${(peakS * 100).toFixed(2)}% zoom and ${peakPx.toFixed(2)} px a frame, limits ${C.maxScale * 100}% and ${C.maxShiftPx} px). A camera move needs one smooth ease, or none. Remove the move, or waive it with the reason` });
    }
    run = [];
  };
  for (const f of series) {
    const step = Math.abs(f.s - 1);
    const px = Math.hypot(f.dx, f.dy);
    const spike = step > C.cutScale || px > C.cutPx;
    if (spike) { flush(); continue; }
    if (f.t < C.startSkipSec || inSlide(f.t) || !(step > C.maxScale || px > C.maxShiftPx)) { flush(); continue; }
    run.push(f);
  }
  flush();
  return out;
}

const warp = (g, w, h, s, dx, dy) => {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = (x - dx - w / 2) / s + w / 2;
    const sy = (y - dy - h / 2) / s + h / 2;
    const x0 = Math.max(0, Math.min(w - 2, Math.floor(sx)));
    const y0 = Math.max(0, Math.min(h - 2, Math.floor(sy)));
    const fx = Math.max(0, Math.min(1, sx - x0));
    const fy = Math.max(0, Math.min(1, sy - y0));
    o[y * w + x] = (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x0 + 1] * fx) * (1 - fy) + (g[(y0 + 1) * w + x0] * (1 - fx) + g[(y0 + 1) * w + x0 + 1] * fx) * fy;
  }
  return o;
};
const err = (a, b, w, h) => {
  let s = 0;
  let n = 0;
  for (let y = Math.floor(h * 0.1); y < h * 0.9; y++) for (let x = Math.floor(w * 0.1); x < w * 0.9; x++) { s += Math.abs(a[y * w + x] - b[y * w + x]); n++; }
  return s / n;
};

/** The scale and shift (pixels) that turn gray frame a into b: a coarse-to-fine search around no move. For frames read large enough to see sub-pixel moves. */
export function affineStep(a, b, w, h, { maxScale = 0.01, maxPx = 4 } = {}) {
  let best = { s: 1, dx: 0, dy: 0, e: err(a, b, w, h) };
  for (let range = [maxScale, maxPx], i = 0; i < 4; i++, range = [range[0] / 3, range[1] / 3]) {
    const c = { ...best };
    for (const ds of [-1, 0, 1]) for (const ex of [-1, 0, 1]) for (const ey of [-1, 0, 1]) {
      const s = c.s + ds * range[0];
      const dx = c.dx + ex * range[1];
      const dy = c.dy + ey * range[1];
      const e = err(warp(a, w, h, s, dx, dy), b, w, h);
      if (e < best.e) best = { s, dx, dy, e };
    }
  }
  return { s: best.s, dx: best.dx, dy: best.dy };
}

/** Per-frame series from gray frames (array of Uint8Array w x h at fps), starting at shot-local time t0. */
export function kickSeries(frames, w, h, fps, t0 = 0) {
  const out = [];
  for (let i = 1; i < frames.length; i++) out.push({ t: t0 + i / fps, ...affineStep(frames[i - 1], frames[i], w, h) });
  return out;
}
