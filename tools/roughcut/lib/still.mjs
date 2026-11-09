// The still-picture measure. The old rule counted changed pixels over the whole frame, so a small sprite
// moving on a dark, sparse frame (episode 1: real play changed only 1.5 to 3.6% of the frame per 3 s) or a
// text card on a slow push-in counted as "still". This one counts changed pixels over what is on screen:
// the pixels that differ from the frame's background. A frame with almost nothing on it is judged on a
// floor share (minContentShare), not on a divide by near zero. Calibrated on the labelled set in
// test/fixtures/still-set.mjs; `yt cut calibrate-still` reruns it on a video's own labelled clips.
import { spawnSync } from 'node:child_process';

/** The most common gray level of a frame: its background. */
export function backgroundLevel(frame) {
  const h = new Uint32Array(256);
  for (const v of frame) h[v]++;
  let m = 0;
  for (let i = 1; i < 256; i++) if (h[i] > h[m]) m = i;
  return m;
}

/** 1 where a pixel differs from the background by more than `level`, grown by one pixel so a moving edge stays inside. */
export function contentMask(frame, w, h, level = 24) {
  const bg = backgroundLevel(frame);
  const m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) if (Math.abs(frame[i] - bg) > level) m[i] = 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Calls back with the changed share of every window of `sec` seconds ending at frame k in [k0, k1).
 * g: { buf, n, count, w, h, fps } (small gray frames). measure 'frame': changed pixels / all pixels;
 * 'content': changed pixels / pixels on screen at the window's start or end (at least minContentShare of the frame).
 */
function eachWindow(g, k0, k1, { sec, level, measure, contentLevel = 24, minContentShare = 0.01 }, fn) {
  const wf = Math.ceil(sec * g.fps);
  const last = new Int32Array(g.n).fill(-1e9);
  const masks = new Map();
  const maskAt = (k) => {
    if (!masks.has(k)) masks.set(k, contentMask(g.buf.subarray(k * g.n, (k + 1) * g.n), g.w, g.h, contentLevel));
    masks.delete(k - wf - 1);
    return masks.get(k);
  };
  for (let k = Math.max(1, k0 + 1); k < Math.min(k1, g.count); k++) {
    const a = (k - 1) * g.n;
    const b = k * g.n;
    for (let i = 0; i < g.n; i++) if (Math.abs(g.buf[a + i] - g.buf[b + i]) > level) last[i] = k;
    if (k - k0 < wf) continue;
    let share;
    if (measure === 'content') {
      const m0 = maskAt(k - wf);
      const m1 = maskAt(k);
      let on = 0;
      let changed = 0;
      for (let i = 0; i < g.n; i++) {
        if (!m0[i] && !m1[i]) continue;
        on++;
        if (last[i] > k - wf) changed++;
      }
      share = changed / Math.max(on, minContentShare * g.n);
    } else {
      let c = 0;
      for (let i = 0; i < g.n; i++) if (last[i] > k - wf) c++;
      share = c / g.n;
    }
    fn(k, share, wf);
  }
}

/** The smallest changed share of any window: how still the stillest stretch of a clip is. */
export function minWindowShare(g, opts) {
  let min = 1;
  eachWindow(g, 0, g.count, opts, (_, share) => (min = Math.min(min, share)));
  return min;
}

/**
 * The longest still stretch in [k0, k1): { sec, t, share }, with the measure and limit from the QA config
 * (qa.stillPicture.measure, contentArea for 'content', area for 'frame'). Same shape as stillStretch.
 */
export function measureStill(g, k0, k1, cfg) {
  const sp = cfg.stillPicture;
  const content = (sp.measure ?? 'frame') === 'content';
  const area = content ? sp.contentArea : sp.area;
  const opts = { sec: sp.maxSec, level: cfg.inBeat.changedLevel, measure: content ? 'content' : 'frame', contentLevel: sp.contentLevel, minContentShare: sp.minContentShare };
  let best = { sec: 0, t: 0, share: 0 };
  let runFrom = null;
  let runShare = 0;
  let lastK = null;
  const close = (end) => {
    if (runFrom === null) return;
    const len = (end - runFrom) / g.fps;
    if (len > best.sec) best = { sec: len, t: runFrom / g.fps, share: runShare };
    runFrom = null;
    runShare = 0;
  };
  eachWindow(g, k0, k1, opts, (k, share, wf) => {
    lastK = k;
    if (share <= area) {
      if (runFrom === null) runFrom = k - wf;
      runShare = Math.max(runShare, share);
    } else close(k - 1);
  });
  if (lastK !== null) close(lastK);
  return best;
}

/**
 * rows: [{ name, label: 'still'|'moving', frame, content }] (each a clip's smallest window share). Returns
 * { frame: [lo, hi] | null, content: [lo, hi] | null }: a limit inside (lo, hi) calls every clip right; null
 * when the labels overlap and no limit does.
 */
export function calibrate(rows) {
  const range = (key) => {
    const still = rows.filter((r) => r.label === 'still').map((r) => r[key]);
    const moving = rows.filter((r) => r.label === 'moving').map((r) => r[key]);
    if (!still.length || !moving.length) return null;
    const lo = Math.max(...still);
    const hi = Math.min(...moving);
    return lo < hi ? [lo, hi] : null;
  };
  return { frame: range('frame'), content: range('content') };
}

/** Small gray frames of a clip (or a stretch of it), the same size and rate the QA gate reads. */
export function readGray(file, { grayFps = 30, grayW = 160, grayH = 90 } = {}, { from = null, to = null } = {}) {
  const n = grayW * grayH;
  const args = ['-v', 'error', ...(from !== null ? ['-ss', String(from)] : []), ...(to !== null ? ['-to', String(to)] : []), '-i', file,
    '-vf', `fps=${grayFps},scale=${grayW}:${grayH}:flags=area,format=gray`, '-f', 'rawvideo', '-'];
  const r = spawnSync('ffmpeg', args, { maxBuffer: 2 * 1024 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`could not read ${file}: ${String(r.stderr).trim().split('\n').pop()}`);
  return { buf: r.stdout, n, count: Math.floor(r.stdout.length / n), w: grayW, h: grayH, fps: grayFps };
}
