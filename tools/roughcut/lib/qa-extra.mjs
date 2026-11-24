// More checks for `yt cut qa`, none of which needs the planner: numbered sequences with a gap, jumps
// between unrelated footage, a hard content change in the middle of a beat, dropped frames, text under
// a spotlight box, and which beats changed since the last run. Pure functions of the cut list, the
// motion shot list, or small grayscale frames ({ buf, n: pixels per frame, count }) so tests can feed
// made-up data. The ffmpeg helper at the top reads the preview once.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

import { GLIDE_TARGET_IN, glideShows } from './focus.mjs';
import { ffmpeg } from './ffpool.mjs';
import { DEFAULT_FRAME, DEFAULT_QA } from './qa-config.mjs';

// ---- thresholds (each with why) ----

// Small gray frames of the whole preview are read at this rate and size: every frame of a 30 fps preview, small enough to hold in memory (398 s is about 170 MB).
// qa.inBeat.grayFps = 30
// qa.inBeat.grayW = 160
// qa.inBeat.grayH = 90
// A pixel counts as changed between two frames when its gray level moves by more than this (0..255); compression noise stays under it.
// qa.inBeat.changedLevel = 16
// Calm frames this short between two changes still belong to one burst (a flash goes there and back).
// qa.inBeat.flashGap = 3
// A hard in-beat jump: the picture before and after differs by at least this share of its pixels ...
// qa.inBeat.jumpShare = 0.15
// ... and happens within this many frames (a cut can run over 4 or 5 frames in the preview) ...
// qa.inBeat.jumpSpan = 6
// ... and it only counts when the picture is calm (no frame step above this share) for this many frames on each side, so scrolling text and a camera move are not jumps.
// qa.inBeat.calmShare = 0.03
// qa.inBeat.calmFrames = 6
// A jump this big (share of pixels) replaces the whole picture, and is an error; a smaller one is a warning.
// qa.inBeat.jumpErrorShare = 0.4
// A camera move later in the beat does not hide a change this big in a single frame (a pan changes a little each frame).
// qa.inBeat.jumpAbrupt = 0.3
// The glide from the earlier shot's camera finishes at 0.5 s; changes up to this long after the start are the camera still settling.
// qa.inBeat.settleAfter = 1.15
// Without a camera move the first frames of a beat can still be the cut itself.
// qa.inBeat.startSkip = 0.35
// The last frames of a beat are skipped too (the cut out).
// qa.inBeat.endSkip = 0.2
// A camera move in the plan explains a change this long before and after it.
// qa.inBeat.planMargin = 0.4
// A beat has motion for the dropped-frames check when at least this many frames change after the push-in settles (a still picture has none; that is "stuck", not stutter).
// qa.inBeat.motionMinChanges = 3
// A frame is a repeat when fewer than this many pixels changed (at the 480 x 270 the beats are re-read at).
// qa.inBeat.dupPx = 3
// The render repeats this much more of its frames than the source does (share of frames, 0..1): the render itself drops or doubles frames.
// qa.inBeat.dropExtra = 0.08
// Or most of the frames repeat (the recording is a slideshow): reported as coming from the source, since the render cannot add frames that are not there.
// qa.inBeat.dropSlideshow = 0.5
// A picture with at most this many lines of text is sparse footage (a game, a diagram) and not a terminal.
// qa.inBeat.sparseMaxLines = 6
// Footage beats whose source time jumps by more than this many seconds inside one recording are unrelated for the continuity list.
// qa.inBeat.continuityGapSec = 120
/** Ranges [[from, to]] sorted, with touching or overlapping ones joined (the same frames pass the select either way). */
export function mergeRanges(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * The select expression for these ranges: one between() per merged range, nested in brackets of at most 50 terms.
 * ffmpeg refuses a sum of more than 100 terms ("Cannot allocate memory", bug 7ab2); brackets reset the count.
 */
export function selectExpr(ranges, group = 50) {
  let terms = mergeRanges(ranges).map(([a, b]) => `between(t\\,${a.toFixed(3)}\\,${b.toFixed(3)})`);
  while (terms.length > group) {
    const next = [];
    for (let i = 0; i < terms.length; i += group) next.push(`(${terms.slice(i, i + group).join('+')})`);
    terms = next;
  }
  return terms.join('+');
}

/**
 * The preview in one decode: every frame as a small gray picture (returned), a jpg every 1 / jpgFps seconds
 * (written to dir as 00001.jpg ...), and the stretches where the picture is frozen or black (ffmpeg's own
 * detectors; `ranges`, [[from, to]] in seconds, limits the freeze test to those parts, which is the costly one).
 * Returns { buf, n, count, w, h, fps, files, freeze: [{start, end}], black: [{start, end}] }.
 */
export function readPreview(video, dir, { jpgFps = 4, ranges = null, freezeNoise = 0.001, freezeMin = 1.5, blackMin = 0.2, blackPix = 0.06, duration = null, cfg = DEFAULT_QA, fps = cfg.inBeat.grayFps, w = cfg.inBeat.grayW, h = cfg.inBeat.grayH } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const sel = ranges ? `select='${selectExpr(ranges)}',` : '';
  const graph = `[0:v]split=4[a][b][c][d];[a]fps=${jpgFps}[ja];[b]fps=${fps},scale=${w}:${h}:flags=area,format=gray[gb];[c]${sel}freezedetect=n=${freezeNoise}:d=${freezeMin}[cz];[d]blackdetect=d=${blackMin}:pix_th=${blackPix}[dz]`;
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-v', 'info', '-i', video, '-an', '-filter_complex', graph, '-map', '[ja]', '-q:v', '3', '-y', `${dir}/%05d.jpg`, '-map', '[gb]', '-f', 'rawvideo', '-', '-map', '[cz]', '-f', 'null', '-', '-map', '[dz]', '-f', 'null', '-'], { maxBuffer: 2 * 1024 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  const log = String(r.stderr);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${log.trim().split('\n').slice(-3).join('\n')}`);
  const n = w * h;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => `${dir}/${f}`);
  const freeze = [];
  let start = null;
  for (const line of log.split('\n')) {
    let m = /freeze_start: ([\d.]+)/.exec(line);
    if (m) start = Number(m[1]);
    m = /freeze_end: ([\d.]+)/.exec(line);
    if (m && start !== null) {
      freeze.push({ start, end: Number(m[1]) });
      start = null;
    }
  }
  // a freeze that runs to the end of the video has a start and no end
  if (start !== null && duration) freeze.push({ start, end: duration });
  const black = [...log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
  return { buf: r.stdout, n, count: Math.floor(r.stdout.length / n), w, h, fps, files, freeze, black };
}

/** Only the jpgs of readPreview (the same files, byte for byte: the same filter on the same frames), for a run that checks no beat. */
export function previewJpgs(video, dir, jpgFps = 4) {
  fs.mkdirSync(dir, { recursive: true });
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-v', 'error', '-i', video, '-an', '-vf', `fps=${jpgFps}`, '-q:v', '3', '-y', `${dir}/%05d.jpg`]);
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => `${dir}/${f}`);
}

/** The small gray picture nearest to time t (seconds), as a Uint8Array view. */
export const grayAt = (g, t) => g.buf.subarray(Math.min(g.count - 1, Math.max(0, Math.round(t * g.fps))) * g.n, (Math.min(g.count - 1, Math.max(0, Math.round(t * g.fps))) + 1) * g.n);

/** Share of pixels that changed by more than `level` between frames a and b. */
export function changedShare(g, a, b, level = DEFAULT_QA.inBeat.changedLevel) {
  let c = 0;
  const oa = a * g.n;
  const ob = b * g.n;
  for (let i = 0; i < g.n; i++) if (Math.abs(g.buf[oa + i] - g.buf[ob + i]) > level) c++;
  return c / g.n;
}

/**
 * Hard content changes inside frames [k0, k1): a short burst of change (at most qa.inBeat.jumpSpan frames) with calm
 * on both sides. `explained` is [{from, to}] in seconds (camera moves, spotlight changes) to skip.
 * Returns [{ k, t (seconds in the stream), share (the biggest change, 0..1), kind: 'jump' | 'flash', frames }]:
 * a jump leaves a different picture (net change at least qa.inBeat.jumpShare), a flash comes back to the same one.
 */
export function jumps(g, k0, k1, { explained = [], fps = g.fps, cfg = DEFAULT_QA, level = cfg.inBeat.changedLevel } = {}) {
  const lo = Math.max(1, k0 - cfg.inBeat.calmFrames - 1);
  const hi = Math.min(g.count, k1 + cfg.inBeat.jumpSpan + cfg.inBeat.calmFrames + 1);
  const step = [];
  for (let k = lo; k < hi; k++) step[k] = changedShare(g, k - 1, k, level);
  const busy = (k) => (step[k] ?? 1) > cfg.inBeat.calmShare;
  const out = [];
  let k = Math.max(k0, lo + cfg.inBeat.calmFrames);
  while (k < k1) {
    if (!busy(k)) {
      k++;
      continue;
    }
    let e = k;
    for (;;) {
      while (e < hi && busy(e)) e++;
      // a flash is two changes (on, off) a few calm frames apart: one burst
      let next = -1;
      for (let q = e; q < Math.min(hi, e + cfg.inBeat.flashGap); q++) if (busy(q)) next = q;
      if (next < 0) break;
      e = next;
    }
    const len = e - k;
    let calmBefore = true;
    for (let q = k - cfg.inBeat.calmFrames; q < k; q++) if (busy(q)) calmBefore = false;
    let calmAfter = e + cfg.inBeat.calmFrames <= hi;
    for (let q = e; q < Math.min(hi, e + cfg.inBeat.calmFrames); q++) if (busy(q)) calmAfter = false;
    const t = k / fps;
    let peak = 0;
    for (let q = k; q < e; q++) peak = Math.max(peak, step[q]);
    // the push-in explains any change; a later camera move explains only a gradual one (a cut is abrupt: one frame changes qa.inBeat.jumpAbrupt of the picture)
    const hidden = explained.some((x) => t >= x.from && t <= x.to && !(x.soft && peak >= cfg.inBeat.jumpAbrupt));
    if (len <= cfg.inBeat.jumpSpan && calmBefore && calmAfter && !hidden) {
      const net = changedShare(g, k - 1, e - 1, level);
      if (Math.max(peak, net) >= cfg.inBeat.jumpShare) out.push({ k, t, share: Math.max(peak, net), kind: net >= cfg.inBeat.jumpShare ? 'jump' : 'flash', frames: len });
    }
    k = e;
  }
  return out;
}

/** The times (seconds into a shot) a plan explains a picture change: the glide into a shot that follows the same recording, later camera moves and, with a spotlight, the target coming into view or leaving it. */
export function explainedByPlan(samples, { spot = false, glide = false, cfg = DEFAULT_QA } = {}) {
  const out = [];
  // a shot opens already framed; only a glide from the shot before (glide: true) is a camera move at the start
  out.push({ from: 0, to: glide && samples.some((s) => s.cam) ? cfg.inBeat.settleAfter : cfg.inBeat.startSkip });
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const camMoved = !!a.cam !== !!b.cam || (a.cam && b.cam && (Math.abs(a.cam.s - b.cam.s) > 0.005 || Math.abs(a.cam.tx - b.cam.tx) > 2 || Math.abs(a.cam.ty - b.cam.ty) > 2));
    // with a spotlight, the target text coming into view or leaving it lights or darkens the whole picture (the scene fades the spotlight with `seen`)
    if (spot && !!a.seen !== !!b.seen) out.push({ from: b.t - 0.3, to: b.t + 0.3 });
    // the content moving (the target changing, a cover following it) is not an explanation: that is what a jump is
    if (camMoved) out.push({ from: a.t - cfg.inBeat.planMargin / 2, to: b.t + cfg.inBeat.planMargin, soft: true });
  }
  return out;
}

/**
 * Repeated frames from frame `from` on. g: gray frames of one clip ({ buf, n, count }). A frame repeats when
 * fewer than `px` pixels changed (by more than `level`) since the frame before.
 * Returns { frames, changes, repeats, share (repeats over frames) }.
 */
export function repeatStats(g, from = 1, { cfg = DEFAULT_QA, px = cfg.inBeat.dupPx, level = cfg.inBeat.changedLevel } = {}) {
  let changes = 0;
  let repeats = 0;
  for (let k = Math.max(1, from); k < g.count; k++) {
    let c = 0;
    const a = (k - 1) * g.n;
    const b = k * g.n;
    for (let i = 0; i < g.n && c < px; i++) if (Math.abs(g.buf[a + i] - g.buf[b + i]) > level) c++;
    if (c >= px) changes++;
    else repeats++;
  }
  const frames = changes + repeats;
  return { frames, changes, repeats, share: frames ? repeats / frames : 0 };
}

/** Is there any pixel change at all between the first frame and any later one? (the "stuck" test for sparse footage) */
export function anyChange(g, { cfg = DEFAULT_QA, px = 2, level = cfg.inBeat.changedLevel } = {}) {
  for (let k = 1; k < g.count; k++) {
    let c = 0;
    const a = (k - 1) * g.n;
    const b = k * g.n;
    for (let i = 0; i < g.n && c < px; i++) if (Math.abs(g.buf[a + i] - g.buf[b + i]) > level) c++;
    if (c >= px) return true;
  }
  return false;
}

const clipGrayArgs = (file, start, dur, fps, w, h) => ['-nostdin', '-hide_banner', '-v', 'error', '-ss', String(start), '-t', String(dur), '-i', file, '-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'];
const grayOf = (r, w, h, fps) => {
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  const n = w * h;
  return { buf: r.stdout, n, count: Math.floor(r.stdout.length / n), w, h, fps };
};

/** A clip's gray frames at `w` x `h` (a segment of a file, the segment's own timeline). */
export function clipGray(file, start, dur, fps, w = 480, h = 270) {
  return grayOf(spawnSync('ffmpeg', clipGrayArgs(file, start, dur, fps, w, h), { maxBuffer: 1024 * 1024 * 1024 }), w, h, fps);
}

/** clipGray through the shared ffmpeg pool (lib/ffpool.mjs): the same frames, read when a slot is free. */
export async function clipGrayPooled(file, start, dur, fps, w = 480, h = 270) {
  return grayOf(await ffmpeg(clipGrayArgs(file, start, dur, fps, w, h), { maxBuffer: 1024 * 1024 * 1024 }), w, h, fps);
}

// ---- choppy source ----

// A sparse footage beat whose source recording gets a new picture less often than this many a second is choppy at the
// source (2026-11-03/04: OBS's window capture degraded to one picture every 2 to 3 s). The viewer sees a slideshow.
// qa.source.minPicturesPerSec = 1
// Beats shorter than this (seconds on screen) are too short to count pictures in.
// qa.source.choppyMinSec = 2
/**
 * Distinct pictures a second in a gray clip: how many times a frame differs from the one before it (as
 * repeatStats counts them), divided by the clip's length in seconds. { changes, seconds, perSec }.
 */
export function picturesPerSec(g, seconds, cfg = DEFAULT_QA) {
  const { changes } = repeatStats(g, 1, { cfg });
  return { changes, seconds, perSec: seconds > 0 ? changes / seconds : 0 };
}

/**
 * The source-choppy verdict for a beat: null when fine, else an evidence string. A beat with no change at all
 * is the `stuck` rule's business, so it is left out here.
 */
export function choppyEvidence({ changes, seconds, perSec }, cfg = DEFAULT_QA) {
  if (seconds < cfg.source.choppyMinSec || changes === 0 || perSec >= cfg.source.minPicturesPerSec) return null;
  return `the source recording gives ${perSec.toFixed(2)} distinct pictures a second (${changes} in ${seconds.toFixed(1)} s, at least ${cfg.source.minPicturesPerSec} expected): it plays as a slideshow`;
}

// ---- still pictures ----

// Provisional thresholds (2026-11-07), qa.stillPicture in config; the still-picture rule is recalibrated on a labelled set in phase 5.
// A beat that shows the artifact or a person may not hold one picture longer than this (seconds).
// qa.stillPicture.maxSec = 3
// An explain or card beat longer than this that does not change gets a warning (seconds).
// qa.stillPicture.cardMaxSec = 6
// A picture counts as still while all the pixels that change over the window together stay below this share of the
// frame. A small figure blinking in place or a slow screen recording touches about this much; real motion (scrolling,
// a scene change, shapes crossing the screen) touches more. On the first cut they were tuned on, 2% missed a blinking
// figure, 4% caught it, a long wall card and a slow recording.
// qa.stillPicture.area = 0.04
// A silent `peak: reveal` beat up to this long may hold its picture (the held result is the point).
// qa.stillPicture.revealHoldMaxSec = 4
/**
 * The longest stretch in frames [k0, k1) of a gray clip g over which the picture stays still: for every window of
 * `sec` seconds, the pixels that changed (by more than `level`) between neighbouring frames add up to at most
 * `area` of the frame. Returns { sec (length of the longest still stretch, 0 when none), t (its start, seconds in the
 * clip), share (the share of the frame the changes touched in its busiest window) }.
 */
export function stillStretch(g, k0, k1, { cfg = DEFAULT_QA, sec = cfg.stillPicture.maxSec, area = cfg.stillPicture.area, level = cfg.inBeat.changedLevel } = {}) {
  const wf = Math.ceil(sec * g.fps);
  const last = new Int32Array(g.n).fill(-1e9);
  let best = { sec: 0, t: 0, share: 0 };
  let runFrom = null;
  let runShare = 0;
  const close = (end) => {
    if (runFrom === null) return;
    const len = (end - runFrom) / g.fps;
    if (len > best.sec) best = { sec: len, t: runFrom / g.fps, share: runShare };
    runFrom = null;
    runShare = 0;
  };
  for (let k = Math.max(1, k0 + 1); k < Math.min(k1, g.count); k++) {
    const a = (k - 1) * g.n;
    const b = k * g.n;
    for (let i = 0; i < g.n; i++) if (Math.abs(g.buf[a + i] - g.buf[b + i]) > level) last[i] = k;
    if (k - k0 < wf) continue;
    let c = 0;
    for (let i = 0; i < g.n; i++) if (last[i] > k - wf) c++;
    const share = c / g.n;
    if (share <= area) {
      if (runFrom === null) runFrom = k - wf;
      runShare = Math.max(runShare, share);
    } else close(k - 1);
  }
  close(Math.min(k1, g.count) - 1);
  return best;
}

/**
 * The still-picture verdict for a beat, or null. beat: { len, shows, peak, voice, held }, still: stillStretch of the
 * rendered beat, heldShown: is the held label on screen. Returns { severity, evidence }.
 */
export function stillVerdict(beat, still, heldShown, cfg = DEFAULT_QA) {
  const len = still.sec.toFixed(1);
  if (beat.shows === 'artifact' || beat.shows === 'person') {
    if (still.sec <= cfg.stillPicture.maxSec) return null;
    if (beat.held) return heldShown ? null : { severity: 'error', evidence: `the picture is still for ${len} s; the beat says it holds "${beat.held}" but that text is not on screen` };
    // a short silent reveal that holds its picture on purpose
    if (beat.peak === 'reveal' && !String(beat.voice ?? '').trim() && beat.len <= cfg.stillPicture.revealHoldMaxSec) return null;
    return { severity: 'error', evidence: `the picture is still for ${len} s from ${still.t.toFixed(1)} s in (at most ${(still.share * 100).toFixed(1)}% of it changes; more than ${cfg.stillPicture.maxSec} s is a held picture); show motion, cut it shorter, or give it a "held" label if it is a result` };
  }
  if ((beat.shows === 'explain' || beat.shows === 'card') && still.sec > cfg.stillPicture.cardMaxSec) return { severity: 'warn', evidence: `a long still card: nothing changes for ${len} s; add motion or cut it` };
  return null;
}

const alnumOnly = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Is the `held` label text on screen in any sample (OCR lines { text })? A beat with no label never is. */
export function heldOnScreen(held, samples) {
  const want = alnumOnly(held ?? '');
  if (!want) return false;
  return samples.some((s) => s.lines.some((l) => alnumOnly(l.text).includes(want)));
}

// ---- spotlight text ----

// How many different lit box positions per beat are read (a spotlight that moves on is read at each stop).
// qa.spotText.maxBoxes = 4
// The box is cut out of the frame and enlarged this many times before the text is read (a line of 20 px is hard to read).
// qa.spotText.zoom = 3
// An empty read (no text found in the box) is reported too: a box around nothing is as wrong as one around the wrong words.
// qa.spotText.flagEmpty = true
// ---- cut list and shot list ----

/**
 * Numbered sequences with a gap. chapters: [{ n: beat number, num: "04" }] in timeline order (one per
 * chapter card). Returns flags [{ beat, rule: 'structure', severity: 'error', evidence }].
 */
export function checkSequence(chapters) {
  const out = [];
  const nums = chapters.map((c) => ({ ...c, v: parseInt(c.num, 10) })).filter((c) => Number.isFinite(c.v));
  const seen = new Map();
  for (const c of nums) {
    if (seen.has(c.v)) out.push({ beat: c.n, rule: 'structure', severity: 'error', evidence: `chapter card ${String(c.v).padStart(2, '0')} appears twice (beats ${seen.get(c.v)} and ${c.n})` });
    else seen.set(c.v, c.n);
  }
  for (let i = 1; i < nums.length; i++) {
    const a = nums[i - 1];
    const b = nums[i];
    if (b.v < a.v) out.push({ beat: b.n, rule: 'structure', severity: 'error', evidence: `chapter card ${String(b.v).padStart(2, '0')} comes after ${String(a.v).padStart(2, '0')} (beat ${a.n}): out of order` });
  }
  const have = new Set(nums.map((c) => c.v));
  if (nums.length) {
    const lo = Math.min(...have);
    const hi = Math.max(...have);
    for (let v = lo + 1; v < hi; v++) {
      if (have.has(v)) continue;
      const after = nums.find((c) => c.v > v);
      out.push({ beat: after.n, rule: 'structure', severity: 'error', evidence: `no chapter card for ${String(v).padStart(2, '0')} (cards: ${[...have].sort((x, y) => x - y).map((x) => String(x).padStart(2, '0')).join(', ')})` });
    }
  }
  return out;
}

/** The chapter cards of a cut: beats whose motion shot has a numeric "num" prop. shotFor: Map of beat number to its shot. */
export function chapterCards(beats, shotFor, defaults = {}) {
  const out = [];
  for (const b of beats) {
    const s = shotFor.get(b.n);
    if (!s) continue;
    const num = { ...(defaults[s.composition] ?? {}), ...s.props }.num;
    if (num !== undefined && /^\d+$/.test(String(num))) out.push({ n: b.n, num: String(num) });
  }
  return out;
}

/**
 * Adjacent footage beats that jump between unrelated recordings or times, with no graphic between: a list
 * for a person to read. beats: layout beats ({ n, type, src, b: { inSec, durSec } }). Returns warnings.
 */
export function continuity(beats, cfg = DEFAULT_QA) {
  const out = [];
  for (let i = 1; i < beats.length; i++) {
    const a = beats[i - 1];
    const b = beats[i];
    if (a.type !== 'footage' || b.type !== 'footage' || b.refrain) continue;
    if (a.src !== b.src) out.push({ beat: b.n, rule: 'continuity', severity: 'warn', evidence: `cuts from recording ${a.src} (beat ${a.n}: ${a.label}) straight to recording ${b.src} with no graphic between` });
    else {
      const gap = b.b.inSec - (a.b.inSec + a.b.durSec);
      if (Math.abs(gap) > cfg.inBeat.continuityGapSec) out.push({ beat: b.n, rule: 'continuity', severity: 'warn', evidence: `jumps ${Math.round(Math.abs(gap) / 60)} min ${gap > 0 ? 'ahead' : 'back'} in recording ${b.src} from beat ${a.n} with no graphic between` });
    }
  }
  return out;
}

/**
 * Footage beats in a row from one recording that are both pushed in: every shot opens already framed, so the second
 * one would cut from one framing to another. When the earlier shot's last camera already shows the second shot's
 * target, the second should glide from it (`camFrom` in its plan); when it doesn't, a glide would pan across the
 * wrong part of the screen, so a cut is right and nothing is flagged. beats: layout beats ({ n, type, src, label });
 * plans: Map of beat number to the shot's props ({ samples, camFrom? }). Returns warnings.
 */
export function cameraPump(beats, plans, { frame = DEFAULT_FRAME } = {}) {
  const out = [];
  const pushed = (n) => plans.get(n)?.samples?.some((s) => s.cam);
  const lastCam = (n) => [...plans.get(n).samples].reverse().find((s) => s.cam)?.cam ?? null;
  const firstTarget = (n) => plans.get(n).samples.find((s) => s.cam)?.target ?? null;
  for (let i = 1; i < beats.length; i++) {
    const a = beats[i - 1];
    const b = beats[i];
    if (a.type !== 'footage' || b.type !== 'footage' || a.src !== b.src) continue;
    if (pushed(a.n) && pushed(b.n) && !plans.get(b.n).camFrom && glideShows(lastCam(a.n), firstTarget(b.n), frame.width, frame.height) >= GLIDE_TARGET_IN) {
      out.push({ beat: b.n, rule: 'camera-pump', severity: 'warn', evidence: `opens with a hard cut to a new framing right after beat ${a.n} (${a.label}), same recording: it should glide from beat ${a.n}'s camera (no camFrom in its plan)` });
    }
  }
  return out;
}

const alnum = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');

// A box counts as holding a target when at least this share of the target's words are in the text read from it (the read can run the lines in another order and misread a letter).
// qa.spotText.wordsFrac = 0.7
/**
 * Does the text read inside a spotlight box belong to a target? Most of one target's words are in it
 * (in any order), or it is part of one (a target that wraps over two boxes: most of the words read are the target's).
 */
export function spotTextOk(read, targets, cfg = DEFAULT_QA) {
  if (!targets.length) return true;
  const flat = alnum(read);
  const words = (x) => String(x).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const rw = words(read);
  return targets.some((t) => {
    const tw = words(t);
    if (!tw.length) return true;
    const have = tw.filter((w) => flat.includes(w)).length;
    if (have >= cfg.spotText.wordsFrac * tw.length) return true;
    const tflat = alnum(t);
    return rw.length > 0 && rw.filter((w) => w.length >= 2 && tflat.includes(w)).length >= cfg.spotText.wordsFrac * rw.length && rw.some((w) => w.length >= 2);
  });
}

/**
 * Where a lit spotlight box is on the picture, 0..1 of the frame, for a plan sample whose camera has
 * finished moving. Pads as the scene does (the Focus scene: min(18, 0.3 h) sideways, min(18, 0.18 h) up and down).
 */
export function spotRects(sample, { width = DEFAULT_FRAME.width, height = DEFAULT_FRAME.height } = {}) {
  const boxes = sample.spots ?? (sample.target ? [sample.target] : []);
  const c = sample.cam ?? { s: 1, tx: 0, ty: 0 };
  return boxes.map((r) => {
    const px = Math.min(18, r.h * 0.3);
    const py = Math.min(18, r.h * 0.18);
    return { x0: ((r.x - px) * c.s + c.tx) / width, y0: ((r.y - py) * c.s + c.ty) / height, x1: ((r.x + r.w + px) * c.s + c.tx) / width, y1: ((r.y + r.h + py) * c.s + c.ty) / height };
  });
}

// ---- incremental runs ----

/** A render's key: the contents of "<file>.key" when there is one, else its size and change time. */
export function renderKey(file) {
  try {
    const k = fs.readFileSync(`${file}.key`, 'utf8').trim();
    if (k) return `key:${k}`;
  } catch {
    /* no key file */
  }
  try {
    const st = fs.statSync(file);
    return `file:${st.size}:${Math.round(st.mtimeMs)}`;
  } catch {
    return 'missing';
  }
}

/** Beat numbers whose key differs from the last run's ({ [n]: { label, key } }). A beat the last run did not know is changed. */
export function changedBeats(keys, last) {
  const out = [];
  for (const [n, k] of Object.entries(keys)) {
    const p = last?.[n];
    if (!p || p.key !== k.key || p.label !== k.label) out.push(Number(n));
  }
  return out;
}
