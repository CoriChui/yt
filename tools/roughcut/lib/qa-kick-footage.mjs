// Camera kicks read from the pixels of a designed shot (lib/qa-jerk.mjs has the rules and the made-up-data tests).
// The gate's gray frames are 160x90 and cannot show a zoom of 0.15% a frame, so a shot's own render (a motion piece's
// out/motion/*.draft.mp4, a focus render) is read again here at full detail, for designed shots only:
//   - the video is decoded at `kickW` px wide, gray, cut to the central `kickCrop` share, at `kickFps` frames a second;
//   - each frame is fitted to the one before for scale about the centre and shift (a coarse-to-fine search, no libraries);
//   - a frame pair that does not match even after the best fit is a hard cut, not a move: it is marked as a spike, which
//     detectKicks leaves out;
//   - the fits are cached per file content and settings (qa dir), so a rerun of an unchanged render costs nothing.
// Shifts are in pixels of the kickW-wide frame. At most `kickMaxSec` of one shot are read, about half a second of work
// for each second of shot.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { ffmpeg } from './ffpool.mjs';
import { detectKicks } from './qa-jerk.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

const T = (th) => ({ ...DEFAULT_QA.jerk, ...(th ?? {}) });

/** Mean absolute difference over the inner 80% of two equal gray buffers. */
const diff = (a, b, w, h) => {
  let s = 0;
  let n = 0;
  for (let y = Math.floor(h * 0.1); y < h * 0.9; y++) for (let x = Math.floor(w * 0.1); x < w * 0.9; x++) { s += Math.abs(a[y * w + x] - b[y * w + x]); n++; }
  return s / n;
};

// a warped by (s, dx, dy) about the centre into o, over the rows and columns y0..y1, x0..x1 (b(x) = a((x - d - c) / s + c))
const warpInto = (a, o, w, h, s, dx, dy, x0, x1, y0, y1) => {
  for (let y = y0; y < y1; y++) {
    const sy = (y - dy - h / 2) / s + h / 2;
    const yy = Math.max(0, Math.min(h - 2, Math.floor(sy)));
    const fy = Math.max(0, Math.min(1, sy - yy));
    for (let x = x0; x < x1; x++) {
      const sx = (x - dx - w / 2) / s + w / 2;
      const xx = Math.max(0, Math.min(w - 2, Math.floor(sx)));
      const fx = Math.max(0, Math.min(1, sx - xx));
      const i = yy * w + xx;
      o[y * w + x] = (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy;
    }
  }
};

const solve3 = (m, v) => {
  const d = (a) => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
  const D = d(m);
  if (Math.abs(D) < 1e-12) return null;
  const col = (k) => { const c = m.slice(); c[k] = v[0]; c[k + 3] = v[1]; c[k + 6] = v[2]; return d(c) / D; };
  return [col(0), col(1), col(2)];
};

/**
 * The scale (s, about the centre) and shift (dx, dy, px) that turn gray frame a into b, and what is left over (e) next to what no
 * move leaves (e0). A few Gauss-Newton rounds on the picture's own gradient: it sees a move of a fraction of a pixel, which a
 * grid search over a wide range cannot. A pair that is already the same picture (a hold) is not fitted.
 */
export function fitStep(a, b, w, h, { rounds = 5, still = 0.1 } = {}) {
  const e0 = diff(a, b, w, h);
  let p = { s: 1, dx: 0, dy: 0 };
  if (e0 < still) return { ...p, e: e0, e0 };
  const x0 = Math.floor(w * 0.1);
  const x1 = Math.floor(w * 0.9);
  const y0 = Math.floor(h * 0.1);
  const y1 = Math.floor(h * 0.9);
  const aw = new Float32Array(w * h);
  for (let it = 0; it < rounds; it++) {
    warpInto(a, aw, w, h, p.s, p.dx, p.dy, x0 - 1, x1 + 1, y0 - 1, y1 + 1);
    const m = new Float64Array(9);
    const v = new Float64Array(3);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const gx = (aw[i + 1] - aw[i - 1]) / 2;
      const gy = (aw[i + w] - aw[i - w]) / 2;
      const r = b[i] - aw[i];
      const j0 = gx * (x - w / 2) + gy * (y - h / 2);
      m[0] += j0 * j0; m[1] += j0 * gx; m[2] += j0 * gy;
      m[4] += gx * gx; m[5] += gx * gy; m[8] += gy * gy;
      v[0] -= j0 * r; v[1] -= gx * r; v[2] -= gy * r;
    }
    m[3] = m[1]; m[6] = m[2]; m[7] = m[5];
    const d = solve3(m, v);
    if (!d) break;
    p = { s: p.s * (1 + d[0]), dx: p.dx + d[1], dy: p.dy + d[2] };
    if (Math.abs(d[0]) < 1e-5 && Math.abs(d[1]) < 0.01 && Math.abs(d[2]) < 0.01) break;
  }
  warpInto(a, aw, w, h, p.s, p.dx, p.dy, x0, x1, y0, y1);
  return { ...p, e: diff(aw, b, w, h), e0 };
}

/** Per-frame series [{ t, s, dx, dy }] from gray frames; a pair that stays unlike after the fit (over cutErr) is a spike. */
export function fitSeries(frames, w, h, fps, th) {
  const C = T(th);
  const out = [];
  for (let i = 1; i < frames.length; i++) {
    const r = fitStep(frames[i - 1], frames[i], w, h);
    const cut = r.e > C.cutErr;
    out.push({ t: i / fps, s: cut ? 1 + C.cutScale * 2 : r.s, dx: cut ? C.cutPx * 2 : r.dx, dy: cut ? 0 : r.dy });
  }
  return out;
}

const hashOf = (file) => createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 16);

async function decode(file, start, len, th) {
  const C = T(th);
  const w = C.kickW;
  const h = Math.round((w * 9) / 16 / 2) * 2;
  const cw = Math.round((w * C.kickCrop) / 2) * 2;
  const ch = Math.round((h * C.kickCrop) / 2) * 2;
  const r = await ffmpeg(['-nostdin', '-v', 'error', '-ss', String(start), '-t', String(len), '-i', file, '-an', '-vf', `fps=${C.kickFps},scale=${w}:${h}:flags=area,crop=${cw}:${ch},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: cw * ch * (Math.ceil(len * C.kickFps) + 4) });
  if (r.status !== 0 || r.error) throw new Error(`ffmpeg could not read ${file}`);
  const n = Math.floor(r.stdout.length / (cw * ch));
  return { frames: Array.from({ length: n }, (_, i) => new Float32Array(r.stdout.subarray(i * cw * ch, (i + 1) * cw * ch))), cw, ch };
}

/**
 * items: [{ beat, file, start, len, at?, slides? }]: file plays `len` s from `start` into it; `at` is the timeline time of
 * its first frame; slides are [[from, to]] shot-local card slides. Returns flags { beat, rule, severity, evidence, t }.
 * cacheFile: where the per-content fits are kept (or null).
 */
export async function checkKickFootage(items, th, { cacheFile = null } = {}) {
  const C = T(th);
  let cache = {};
  if (cacheFile) try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { cache = {}; }
  const setKey = [C.kickW, C.kickFps, C.kickCrop, C.cutErr, C.cutScale, C.cutPx].join('/');
  let dirty = false;
  const flags = [];
  for (const it of items) {
    if (!it.file || !fs.existsSync(it.file)) continue;
    const len = Math.min(it.len, C.kickMaxSec);
    if (!(len > C.startSkipSec)) continue;
    const key = `${hashOf(it.file)}|${setKey}|${it.start}|${len}`;
    let series = cache[key];
    if (!series) {
      const { frames, cw, ch } = await decode(it.file, it.start, len, th);
      series = fitSeries(frames, cw, ch, C.kickFps, th).map((f) => ({ t: +f.t.toFixed(4), s: +f.s.toFixed(6), dx: +f.dx.toFixed(3), dy: +f.dy.toFixed(3) }));
      cache[key] = series;
      dirty = true;
    }
    for (const k of detectKicks(series, { slides: it.slides ?? [], fps: C.kickFps }, th)) flags.push({ beat: it.beat, rule: k.rule, severity: 'error', evidence: k.evidence, t: (it.at ?? 0) + k.t });
  }
  if (dirty && cacheFile) {
    const keys = Object.keys(cache);
    if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete cache[k];
    fs.mkdirSync(new URL('.', `file://${cacheFile}`).pathname, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(cache));
  }
  return flags;
}
