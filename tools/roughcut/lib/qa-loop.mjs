// picture-loops-back: inside one beat the picture jumps back to a frame it showed more than qa.loopBack.minGapSec earlier (a clip shorter
// than its slot, played again from its start: a hero reappearing, a screen repeating). Found where the picture jumps (the step from the
// last frame is big) and the new frame is the same as an earlier frame of the beat, though the picture had moved away from it in between.
// slow-mo-held-frames: a beat marked slowmo (or at a speed under 1) must not hold or duplicate frames: slow-mo is a recording played at
// speed 1, never frames repeated (owner rule). Found as the share of frames identical to the one before, while the picture moves otherwise.
// Both read the gray frames of the QA pass (xt.readPreview): g = { buf, n, count, w, h, fps }.
import { changedShare } from './qa-extra.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

/** The small signature of a gray frame: the mean of each block of a 16 by 9 grid. */
function signature(g, k) {
  const sig = new Float32Array(16 * 9);
  const cw = g.w / 16;
  const ch = g.h / 9;
  const o = k * g.n;
  for (let by = 0; by < 9; by++) for (let bx = 0; bx < 16; bx++) {
    let s = 0;
    let c = 0;
    for (let y = Math.floor(by * ch); y < Math.floor((by + 1) * ch); y++) for (let x = Math.floor(bx * cw); x < Math.floor((bx + 1) * cw); x++) { s += g.buf[o + y * g.w + x]; c++; }
    sig[by * 16 + bx] = c ? s / c : 0;
  }
  return sig;
}
const sigDist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/** Returns [{ k, back, gapFrames }]: frame k equals earlier frame `back`, and the picture jumped to it. Jumps in [k0, k1); the match may be any frame from kFirst (the beat's first frame). */
export function loopReturns(g, k0, k1, cfg = DEFAULT_QA.loopBack, kFirst = k0) {
  const gap = Math.ceil(cfg.minGapSec * g.fps);
  const lo = Math.max(1, k0);
  const hi = Math.min(g.count, k1);
  const sigs = new Map();
  const sigOf = (k) => { if (!sigs.has(k)) sigs.set(k, signature(g, k)); return sigs.get(k); };
  const out = [];
  let lastK = -1e9;
  for (let k = lo; k < hi; k++) {
    if (changedShare(g, k - 1, k) < cfg.jumpShare) continue;
    // one jump is one return, however many frames of it are busy
    if (k - lastK <= cfg.settleFrames) continue;
    const mine = sigOf(k);
    let best = null;
    for (let j = Math.max(0, kFirst); j <= k - gap; j++) {
      if (sigDist(sigOf(j), mine) > cfg.sigLevel) continue;
      if (changedShare(g, j, k) > cfg.sameShare) continue;
      // the picture left j and did not just sit still: some frame between is clearly different
      let away = 0;
      for (let q = j + 1; q < k; q += 2) away = Math.max(away, changedShare(g, j, q));
      if (away < cfg.awayShare) continue;
      best = { k, back: j, gapFrames: k - j };
      break;
    }
    if (best) { out.push(best); lastK = k; }
  }
  return out;
}

export function checkLoop(g, { start, end, n, refrain = false }, cfg = DEFAULT_QA.loopBack) {
  if (refrain) return [];
  const k0 = Math.ceil((start + cfg.skipStart) * g.fps);
  const k1 = Math.floor((end - cfg.skipEnd) * g.fps);
  return loopReturns(g, k0, k1, cfg, Math.ceil(start * g.fps)).map((r) => ({
    beat: n, rule: 'picture-loops-back', severity: 'error', t: r.k / g.fps,
    evidence: `at ${(r.k / g.fps - start).toFixed(1)} s into the beat the picture jumps back to how it looked at ${(r.back / g.fps - start).toFixed(1)} s: a clip shorter than its slot was played again. Start the clip earlier in the recording (or use a longer part) instead of looping; mark the beat "refrain" if the return is meant`,
  }));
}

/**
 * Held frames in a beat: { share, runs } where share is the part of frames [k0, k1) identical to the one before, and runs the
 * count of stretches of 1 to 3 such frames. A picture that is still all through (share near 1) is the still-picture rule's, not this.
 */
export function heldFrames(g, k0, k1, cfg = DEFAULT_QA.slowHold) {
  const lo = Math.max(1, k0);
  const hi = Math.min(g.count, k1);
  let dup = 0;
  let moving = 0;
  let runs = 0;
  let first = -1;
  let inRun = false;
  for (let k = lo; k < hi; k++) {
    const same = changedShare(g, k - 1, k, cfg.level) <= cfg.dupShare;
    if (same) { dup++; if (!inRun) { runs++; if (first < 0) first = k; } inRun = true; } else { moving++; inRun = false; }
  }
  const total = hi - lo;
  return { share: total > 0 ? dup / total : 0, moving, total, runs, first };
}

export function checkSlowHold(g, { start, end, n, slowmo = false, speed = 1 }, cfg = DEFAULT_QA.slowHold) {
  if (!slowmo && !(speed < 1)) return [];
  const k0 = Math.ceil((start + cfg.skipStart) * g.fps);
  const k1 = Math.floor((end - cfg.skipEnd) * g.fps);
  const h = heldFrames(g, k0, k1, cfg);
  // mostly still all through is a held picture, named by still-picture; here the picture moves and some frames repeat
  if (h.total < cfg.minFrames || h.moving < h.total * cfg.minMovingShare || h.share < cfg.minShare) return [];
  const t = h.first >= 0 ? h.first / g.fps : start;
  return [{ beat: n, rule: 'slow-mo-held-frames', severity: 'error', t, evidence: `this slow-mo beat repeats frames: ${Math.round(h.share * 100)}% of its frames are the same as the one before, in ${h.runs} short holds, the first at ${t.toFixed(2)} s on the timeline. Slow-mo is the recording played at speed 1 (record the game slowed down), never frames held or duplicated. Rebuild (yt build makes a RIFE clip for a speed under 1 unless the beat has "rife": false) or run yt rife fill on the source` }];
}

/**
 * Footage at speed 1 or more with more repeated frames than its source frame rate explains (a 30 fps source on a 60 fps timeline
 * repeats half; anything above that is a stutter). Warn only, while the picture moves.
 */
export function checkRepeatedFrames(g, { start, end, n, speed = 1, slowmo = false, srcFps = 0 }, cfg = DEFAULT_QA.repeatFrames) {
  if (slowmo || speed < 1 || !(srcFps > 0)) return [];
  const k0 = Math.ceil((start + cfg.skipStart) * g.fps);
  const k1 = Math.floor((end - cfg.skipEnd) * g.fps);
  const h = heldFrames(g, k0, k1, cfg);
  if (h.total < cfg.minFrames || h.moving < h.total * cfg.minMovingShare) return [];
  const expected = Math.max(0, 1 - srcFps / g.fps);
  if (h.share - expected < cfg.margin) return [];
  const t = h.first >= 0 ? h.first / g.fps : start;
  return [{ beat: n, rule: 'footage-repeated-frames', severity: 'warn', t, evidence: `this footage repeats frames: ${Math.round(h.share * 100)}% of its frames are the same as the one before (a ${srcFps} fps source explains ${Math.round(expected * 100)}%), the first at ${t.toFixed(2)} s on the timeline. Run yt rife fill on the source, or rebuild with RIFE on` }];
}
