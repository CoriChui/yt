// Look rules for designed beats (a motion scene). The thresholds are in config qa.look and are provisional
// (like qa.stillPicture): they are start values until the channel's own data replaces them. Every rule is a warning.
//   dead-stretch        the picture stays near-still for longer than motion.deadSec (4 s): nothing drifts, builds or pulses
//   one-stagger         more than six siblings arrive at equal gaps (one stagger for a whole crowd)
//   linear-move         a whole-picture move at constant speed that is not a drift (an eased move speeds up and slows down)
//   reference-distance  sampled frames of a scene against its reference strip in skills/motion-craft/refs/
// Pure functions: the callers in qa.mjs read frames and props. Strips are cut by tools/roughcut/lib/ref-strip.mjs.

import { DEFAULT_QA } from './qa-config.mjs';
import { fitMove } from './qa-camera.mjs';
import { stillStretch } from './qa-extra.mjs';

const DEAD_SEC = 4;
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;

// ---- dead-stretch ----

/**
 * The longest near-still stretch of frames [k0, k1) of a gray clip g ({ buf, n, count, w, h, fps }), judged over windows of
 * deadSec seconds with at most qa.look.deadArea of the frame changing. Returns a flag { rule, severity, evidence, t } or null.
 * t is seconds into the clip. A drift that moves more than deadArea of the frame is motion, a drift that does not is still.
 */
export function deadStretch(g, k0, k1, { cfg = DEFAULT_QA, deadSec = DEAD_SEC } = {}) {
  const st = stillStretch(g, k0, k1, { cfg, sec: deadSec, area: cfg.look.deadArea });
  if (st.sec <= 0) return null;
  const sec = st.sec + 1 / g.fps;
  return { rule: 'dead-stretch', severity: 'warn', t: st.t, evidence: `the picture is near-still for ${sec.toFixed(1)} s from ${st.t.toFixed(1)} s into the clip (at most ${deadSec} s): something should drift, build or pulse` };
}

// ---- one-stagger ----

const TIME_KEYS = ['at', 'start', 'delay', 't'];
const STEP_KEYS = ['stagger', 'step', 'gap'];

/**
 * Sets of siblings in a shot's props that arrive one after another: arrays of more than `min - 1` entries where either each entry
 * has a numeric time (at, start, delay, t) or the parent object has one fixed step (stagger, step, gap).
 * Returns [{ path, starts }] with starts in seconds (a fixed step gives 0, step, 2 step, ...).
 */
export function staggerSets(props, { min = DEFAULT_QA.look.staggerMin } = {}) {
  const out = [];
  const walk = (v, p, parent) => {
    if (Array.isArray(v)) {
      if (v.length >= min) {
        const times = v.map((e) => (e && typeof e === 'object' ? TIME_KEYS.map((k) => e[k]).find((x) => typeof x === 'number') : undefined));
        if (times.every((x) => typeof x === 'number')) out.push({ path: p, starts: times });
        else {
          const step = parent ? STEP_KEYS.map((k) => parent[k]).find((x) => typeof x === 'number' && x > 0) : undefined;
          if (step) out.push({ path: p, starts: v.map((_, i) => i * step) });
        }
      }
      v.forEach((e, i) => walk(e, `${p}[${i}]`, null));
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, p ? `${p}.${k}` : k, v);
  };
  walk(props ?? {}, '', null);
  return out;
}

/** Equal gaps across `min` or more siblings. starts: seconds. Returns a flag or null. */
export function oneStagger(starts, { path = 'items', cfg = DEFAULT_QA } = {}) {
  const L = cfg.look;
  const s = [...starts].sort((a, b) => a - b);
  if (s.length < L.staggerMin) return null;
  const gaps = s.slice(1).map((v, i) => v - s[i]);
  if (Math.max(...gaps) - Math.min(...gaps) > L.staggerTol || Math.max(...gaps) <= 0) return null;
  return { rule: 'one-stagger', severity: 'warn', evidence: `${s.length} siblings in ${path} start ${gaps[0].toFixed(2)} s apart, all the same: one stagger for the whole crowd (vary the gaps, or follow the voice)` };
}

// ---- linear-move ----

/** One gray frame (w x h) shrunk by `f` with area averaging. */
function shrink(g, w, h, f) {
  const ow = Math.floor(w / f);
  const oh = Math.floor(h / f);
  const out = new Uint8Array(ow * oh);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let s = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += g[(y * f + j) * w + x * f + i];
    out[y * ow + x] = s / (f * f);
  }
  return { g: out, w: ow, h: oh };
}

/**
 * The whole-picture speed (share of the frame a second) between neighbouring sampled frames of a gray clip, or null where nothing
 * moves like a camera. Frames k0..k1, one every qa.look.fps seconds. { speeds: [number | null], fps }.
 */
export function moveSpeeds(g, k0, k1, { cfg = DEFAULT_QA } = {}) {
  const L = cfg.look;
  const every = Math.max(1, Math.round(g.fps / L.fps));
  const fps = g.fps / every;
  const frames = [];
  for (let k = Math.max(0, k0); k < Math.min(k1, g.count); k += every) frames.push(shrink(g.buf.subarray(k * g.n, (k + 1) * g.n), g.w, g.h, L.fitShrink));
  const speeds = [];
  for (let i = 1; i < frames.length; i++) {
    const m = fitMove(frames[i - 1].g, frames[i].g, frames[i].w, frames[i].h);
    if (m.base < L.minDiff || m.gain > L.maxGain) speeds.push(null);
    else speeds.push((Math.hypot(m.dx, m.dy) + Math.abs(m.scale - 1)) * fps);
  }
  return { speeds, fps };
}

/**
 * Runs of at least qa.look.linearMinSteps steps that move faster than qa.look.linearMinSpeed (a drift is far below it) at a
 * speed that varies by no more than qa.look.linearCv of its mean. Returns flags [{ rule, severity, t, evidence }] (t: seconds from the clip start).
 */
export function linearMoves({ speeds, fps }, { cfg = DEFAULT_QA, t0 = 0 } = {}) {
  const L = cfg.look;
  const flags = [];
  let run = [];
  const close = (end) => {
    if (run.length >= L.linearMinSteps) {
      const mean = run.reduce((a, b) => a + b, 0) / run.length;
      const sd = Math.sqrt(run.reduce((a, b) => a + (b - mean) ** 2, 0) / run.length);
      if (sd / mean <= L.linearCv) {
        const t = t0 + (end - run.length) / fps;
        flags.push({ rule: 'linear-move', severity: 'warn', t, evidence: `the picture moves at a constant ${pct(mean, 0)} of the frame a second for ${(run.length / fps).toFixed(1)} s from ${t.toFixed(1)} s (speed varies ${pct(sd / mean, 0)}): ease it, or make it a line draw or a drift` });
      }
    }
    run = [];
  };
  speeds.forEach((v, i) => {
    if (v !== null && v >= L.linearMinSpeed) run.push(v);
    else close(i);
  });
  close(speeds.length);
  return flags;
}

// ---- reference-distance ----

/** Block means of a gray frame (w x h) on a bw x bh grid, as 0..1. */
export function blocks(g, w, h, bw, bh) {
  const out = new Float64Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const x0 = Math.floor((bx * w) / bw);
    const x1 = Math.max(x0 + 1, Math.floor(((bx + 1) * w) / bw));
    const y0 = Math.floor((by * h) / bh);
    const y1 = Math.max(y0 + 1, Math.floor(((by + 1) * h) / bh));
    let s = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += g[y * w + x];
    out[by * bw + bx] = s / ((x1 - x0) * (y1 - y0) * 255);
  }
  return out;
}

/** Mean absolute difference of two block-mean maps, 0..1. */
export const blockDistance = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

/**
 * Sampled frames against a strip. strip: { frames: [{ at: 0..1, gray: Uint8Array }], w, h }; samples: [{ at: 0..1, gray, w, h }]
 * (frames of the scene at the same shares of its length). The distance of a sample is to the nearest strip frame in time
 * (the strip is a look, not a timing). Returns { distance (mean over samples), worst: { at, distance } }.
 */
export function stripDistance(strip, samples, { cfg = DEFAULT_QA } = {}) {
  const L = cfg.look;
  const refs = strip.frames.map((f) => ({ at: f.at, b: blocks(f.gray, strip.w, strip.h, L.refBlocks[0], L.refBlocks[1]) }));
  let sum = 0;
  let worst = { at: 0, distance: -1 };
  for (const s of samples) {
    const b = blocks(s.gray, s.w, s.h, L.refBlocks[0], L.refBlocks[1]);
    const near = refs.reduce((best, r) => (Math.abs(r.at - s.at) < Math.abs(best.at - s.at) ? r : best), refs[0]);
    const d = blockDistance(near.b, b);
    sum += d;
    if (d > worst.distance) worst = { at: s.at, distance: d };
  }
  return { distance: samples.length ? sum / samples.length : 0, worst };
}

/** The reference-distance flag, or null. d: from stripDistance. */
export function referenceFlag(d, scene, { cfg = DEFAULT_QA } = {}) {
  const max = cfg.look.refMaxDistance;
  if (d.distance <= max) return null;
  return { rule: 'reference-distance', severity: 'warn', evidence: `the ${scene} scene is ${pct(d.distance, 0)} away from its reference strip in brightness layout (at most ${pct(max, 0)}), furthest at ${pct(d.worst.at, 0)} of the scene` };
}
