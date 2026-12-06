// full-frame-flash: a short burst (qa.flash.maxFrames frames or fewer) where the whole frame jumps in brightness or turns toward one
// colour, and comes back (a red hit flash on game footage, a white pop). Found by the mean colour of a tiny frame against the
// beat's own running median, so a hard cut or a slow fade is never a burst: those stay changed for longer than a burst lasts.
// A beat marked "flashOk" shows designed flashes on purpose and is let through; a waiver on the rule does the same.
import { spawnSync } from 'node:child_process';

import { DEFAULT_QA } from './qa-config.mjs';

/** Mean R, G, B (0..255) of every frame of the video at `fps`, read from a tiny picture. Returns { fps, means: [[r, g, b], ...] }. */
export function colourMeans(video, { fps = DEFAULT_QA.flash.fps, w = DEFAULT_QA.flash.w, h = DEFAULT_QA.flash.h } = {}) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-v', 'error', '-threads', '8', '-i', video, '-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  const n = w * h;
  const count = Math.floor(r.stdout.length / (n * 3));
  const means = [];
  for (let k = 0; k < count; k++) {
    const s = [0, 0, 0];
    const o = k * n * 3;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) s[c] += r.stdout[o + i * 3 + c];
    means.push(s.map((x) => x / n));
  }
  return { fps, means };
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/**
 * Bursts in means[k0..k1): runs of 1 to maxFrames frames where some colour channel (or the brightness) is at least minDelta (a share of 255)
 * away from the median of the frames around it, with the frames on both sides back within it. Returns
 * [{ k, frames, delta, kind: 'bright' | 'dark' | 'hue', channel }]. A burst cut off by an end of the range is not one.
 */
export function flashBursts(means, k0, k1, cfg = DEFAULT_QA.flash) {
  const lo = Math.max(0, k0);
  const hi = Math.min(means.length, k1);
  const half = Math.floor(cfg.window / 2);
  const dev = [];
  for (let k = lo; k < hi; k++) {
    const from = Math.max(lo, k - half);
    const to = Math.min(hi, k + half + 1);
    const med = [0, 1, 2].map((c) => median(means.slice(from, to).map((m) => m[c])));
    const d = [0, 1, 2].map((c) => (means[k][c] - med[c]) / 255);
    const y = (0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]);
    dev.push({ d, y });
  }
  const hot = (e) => Math.max(Math.abs(e.y), ...e.d.map(Math.abs)) >= cfg.minDelta;
  const out = [];
  let i = 0;
  while (i < dev.length) {
    if (!hot(dev[i])) { i++; continue; }
    let e = i;
    while (e < dev.length && hot(dev[e])) e++;
    const len = e - i;
    if (i > 0 && e < dev.length && len <= cfg.maxFrames) {
      let top = dev[i];
      for (let q = i; q < e; q++) if (Math.max(Math.abs(dev[q].y), ...dev[q].d.map(Math.abs)) > Math.max(Math.abs(top.y), ...top.d.map(Math.abs))) top = dev[q];
      const chan = top.d.map(Math.abs).indexOf(Math.max(...top.d.map(Math.abs)));
      const sameWay = top.d.every((x) => Math.sign(x) === Math.sign(top.y) && Math.abs(x) >= Math.abs(top.y) * 0.5);
      const kind = sameWay ? (top.y > 0 ? 'bright' : 'dark') : 'hue';
      out.push({ k: lo + i, frames: len, delta: +Math.max(Math.abs(top.y), ...top.d.map(Math.abs)).toFixed(2), kind, channel: ['red', 'green', 'blue'][chan] });
    }
    i = e;
  }
  return out;
}

/**
 * The flags for one beat. means: from colourMeans; start and end are the beat's seconds on the preview. Several bursts in a beat are an error
 * (a flash that comes round again is a hit effect, not a one-off); a single one is a warning. A beat marked flashOk gets none.
 */
export function checkFlash(means, { fps, start, end, n, flashOk = false }, cfg = DEFAULT_QA.flash) {
  if (flashOk) return [];
  const k0 = Math.ceil((start + cfg.skipStart) * fps);
  const k1 = Math.floor((end - cfg.skipEnd) * fps);
  const hits = flashBursts(means, k0, k1, cfg);
  if (!hits.length) return [];
  const sev = hits.length > 1 ? 'error' : 'warn';
  const what = (h) => `${h.frames} frame${h.frames > 1 ? 's' : ''} at ${(h.k / fps - start).toFixed(1)} s into the beat (${h.kind === 'hue' ? `the whole frame turns ${h.channel}ish` : `the whole frame goes ${h.kind === 'bright' ? 'brighter' : 'darker'}`}, ${Math.round(h.delta * 100)}% of the range)`;
  const list = hits.slice(0, 4).map(what).join('; ');
  return [{ beat: n, rule: 'full-frame-flash', severity: sev, t: hits[0].k / fps, evidence: `${hits.length > 1 ? `the whole picture flashes ${hits.length} times` : 'the whole picture flashes once'}: ${list}${hits.length > 4 ? '; more after' : ''}. Cut the flash from the footage, or mark the beat "flashOk" if it is designed` }];
}
