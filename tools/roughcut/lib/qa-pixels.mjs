// Pixel checks for `yt cut qa`: what can be read off the rendered preview. Helpers that call ffmpeg
// (frames, freeze and black detection) sit at the top; the checks below them are pure functions of
// OCR lines ({ text, box: [x, y, w, h] in 0..1 }) or of small grayscale frames, so tests can feed
// them made-up data.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { ffmpeg } from './ffpool.mjs';
import { DEFAULT_QA } from './qa-config.mjs';
import { leakHits } from './leak-words.mjs';

// ---- thresholds (each with why) ----
// The values live in config/defaults.json under qa.pixels; each comment below names its key and default.
// Every function that needs one takes `th` (the qa.pixels object) as its last argument.

// Frames per second the preview is sampled at: fast enough to see a half-second flicker twice.
// qa.pixels.qaFps = 4
// Samples this close to a beat's cut may still show the neighbouring beat (frame rounding), so skip them.
// qa.pixels.cutSkipStart = 0.2
// qa.pixels.cutSkipEnd = 0.1
// The preview burns the beat label into the bottom strip; text there is ours, not the picture's.
// qa.pixels.labelStrip = 0.93
// OCR text touching the frame edge: a glyph box this close to the edge (fraction of the frame) is cut or about to be.
// qa.pixels.edgeFrac = 0.004
// ...for this many samples in a row (one sample can be a line scrolling through).
// qa.pixels.edgeRun = 2
// A pane runs to the frame edge when its box ends this close to it (fraction of the frame).
// qa.pixels.paneEdge = 0.01
// How many target-line heights above and below the target a cut-off line still counts (the lines read together with it).
// qa.pixels.bandLines = 3
// Lines with fewer letters and digits than this at the edge are OCR noise (a stray "E" or "it.").
// qa.pixels.edgeMinChars = 3
// A beat whose picture does not change for this fraction of its length is stuck.
// qa.pixels.stuckFrac = 0.9
// ...but only if it runs at least this long (a short hold is a beat, not a stall).
// qa.pixels.stuckMinSec = 2.5
// freezedetect: pixel noise below this (ratio, about -60 dB) counts as the same picture.
// qa.pixels.freezeNoise = 0.001
// freezedetect: shortest freeze it reports, seconds.
// qa.pixels.freezeMin = 1.5
// Words that mean "the screen is waiting for something"; a frozen picture with these is a stall, not a held result (qa.pixels.busyWords, joined into one regex).
// Share of non-background pixels below which a frame is nearly empty.
// qa.pixels.orphanInk = 0.006
// ...and the picture also shows no more than this many lines of text.
// qa.pixels.orphanLines = 4
// ...for at least this share of the beat's samples.
// qa.pixels.orphanShare = 0.6
// A pixel counts as ink when it differs from the frame's median gray by more than this (0..255).
// qa.pixels.inkContrast = 40
// Near-duplicate beats: dHash bits that may differ (of 256) ...
// qa.pixels.dupBits = 14
// ...and the mean absolute gray difference (0..255) of the small frames.
// qa.pixels.dupMad = 5
// Beats shorter than this are not compared (a flash of a card repeats on purpose).
// qa.pixels.dupMinSec = 1.5
// blackdetect: shortest black stretch it reports, and the darkness it calls black.
// qa.pixels.blackMin = 0.2
// qa.pixels.blackPix = 0.06
// Longest black run inside a beat that is let through, seconds.
// qa.pixels.blackAllow = 0.2
// Floating terminal panes show these in their frame (qa.pixels.paneMarkers, regex sources).
// ---- ffmpeg ----

function ff(args, opts = {}) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', ...args], { encoding: opts.binary ? 'buffer' : 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0 && !opts.allowFail) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  return r;
}

/** Duration of a media file, seconds (container). */
export function durationOf(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}`);
  return Number(r.stdout.trim());
}

/** Frames of the video at `fps`, as jpgs 00001.jpg ... in dir. Returns the sorted paths. */
export function extractFrames(video, dir, fps = DEFAULT_QA.pixels.qaFps) {
  fs.mkdirSync(dir, { recursive: true });
  ff(['-v', 'error', '-i', video, '-an', '-vf', `fps=${fps}`, '-q:v', '3', '-y', path.join(dir, '%05d.jpg')]);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(dir, f));
}

/** The same frames as small grayscale pictures: { w, h, frames: [Uint8Array] }. */
export function smallFrames(video, fps = DEFAULT_QA.pixels.qaFps, w = 160, h = 90) {
  const r = ff(['-v', 'error', '-i', video, '-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { binary: true });
  const buf = r.stdout;
  const frames = [];
  for (let o = 0; o + w * h <= buf.length; o += w * h) frames.push(new Uint8Array(buf.subarray(o, o + w * h)));
  return { w, h, frames };
}

/** [{start, end}] seconds where the picture stays the same, from freezedetect's log. */
export function parseFreeze(log) {
  const out = [];
  let start = null;
  for (const line of log.split('\n')) {
    let m = /freeze_start: ([\d.]+)/.exec(line);
    if (m) start = Number(m[1]);
    m = /freeze_end: ([\d.]+)/.exec(line);
    if (m && start !== null) {
      out.push({ start, end: Number(m[1]) });
      start = null;
    }
  }
  return out;
}

/** [{start, end}] seconds of black, from blackdetect's log. */
export function parseBlack(log) {
  return [...log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
}

export function detectFreeze(video, duration = null, th = DEFAULT_QA.pixels) {
  const r = ff(['-v', 'info', '-i', video, '-map', '0:v:0', '-vf', `freezedetect=n=${th.freezeNoise}:d=${th.freezeMin}`, '-f', 'null', '-'], { allowFail: true });
  const ivs = parseFreeze(String(r.stderr));
  // a freeze that runs to the end has a start and no end in the log
  const tail = /freeze_start: ([\d.]+)(?![\s\S]*freeze_end)/.exec(String(r.stderr));
  if (tail && duration && !ivs.some((v) => v.start === Number(tail[1]))) ivs.push({ start: Number(tail[1]), end: duration });
  return ivs;
}

export function detectBlack(video, th = DEFAULT_QA.pixels) {
  const r = ff(['-v', 'info', '-i', video, '-map', '0:v:0', '-vf', `blackdetect=d=${th.blackMin}:pix_th=${th.blackPix}`, '-f', 'null', '-'], { allowFail: true });
  return parseBlack(String(r.stderr));
}

export const ssimArgs = (a, b, { w, h } = { w: 960, h: 540 }) => ['-v', 'info', '-i', a, '-i', b, '-lavfi', `[0:v]scale=${w}:${h},format=gray[x];[1:v]scale=${w}:${h},format=gray[y];[x][y]ssim`, '-f', 'null', '-'];
const ssimOf = (r) => {
  const m = /All:([\d.]+)/.exec(String(r.stderr));
  return m ? Number(m[1]) : 0;
};

/** SSIM between two images, both scaled to size (960x540 by default; a 9:16 cut passes its own), 0..1. */
export function ssim(a, b, size = { w: 960, h: 540 }) {
  return ssimOf(ff(ssimArgs(a, b, size), { allowFail: true }));
}

/** ssim through the shared ffmpeg pool (lib/ffpool.mjs). */
export async function ssimPooled(a, b, size = { w: 960, h: 540 }) {
  return ssimOf(await ffmpeg(['-nostdin', '-hide_banner', ...ssimArgs(a, b, size)]));
}

const cropArgs = (src, dest, x, y, w, h, zoom) => ['-v', 'error', '-i', src, '-vf', `crop=iw*${w.toFixed(5)}:ih*${h.toFixed(5)}:iw*${x.toFixed(5)}:ih*${y.toFixed(5)},scale=iw*${zoom}:ih*${zoom}:flags=lanczos`, '-frames:v', '1', '-y', dest];

/** Cuts a box (fractions of the picture) out of an image and enlarges it, to a png. */
export function cropImage(src, dest, x, y, w, h, zoom = 3) {
  ff(cropArgs(src, dest, x, y, w, h, zoom));
}

/** cropImage through the shared ffmpeg pool (lib/ffpool.mjs). */
export async function cropImagePooled(src, dest, x, y, w, h, zoom = 3) {
  const r = await ffmpeg(['-nostdin', '-hide_banner', ...cropArgs(src, dest, x, y, w, h, zoom)]);
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
}

/** A copy of an image with a white border of `pad` pixels on every side, through the shared ffmpeg pool. */
export async function padImagePooled(src, dest, pad) {
  const r = await ffmpeg(['-nostdin', '-hide_banner', '-v', 'error', '-i', src, '-vf', `pad=iw+${2 * pad}:ih+${2 * pad}:${pad}:${pad}:color=white`, '-frames:v', '1', '-y', dest]);
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
}

/**
 * Reads the text of crops (read(files) -> Map file -> lines). A crop that reads as empty is read once more on a
 * padded copy (makeCopy(file) -> file): the OCR can miss text that touches the crop's edge, and a small change in
 * the encoded picture can flip that. A crop that stays empty is still empty. Text that was found is never replaced.
 */
export async function readWithRetry(read, files, makeCopy) {
  const first = await read(files);
  const empty = files.filter((f) => !(first.get(f) ?? []).some((l) => String(l.text ?? '').trim()));
  if (!empty.length) return first;
  const copies = await Promise.all(empty.map(makeCopy));
  const again = await read(copies);
  const out = new Map(first);
  empty.forEach((f, i) => {
    const lines = again.get(copies[i]) ?? [];
    if (lines.some((l) => String(l.text ?? '').trim())) out.set(f, lines);
  });
  return out;
}

/** A small jpg of a frame, as a data URI (for the report). */
export function thumbDataUri(file, width = 480) {
  const r = ff(['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'], { binary: true });
  return `data:image/jpeg;base64,${Buffer.from(r.stdout).toString('base64')}`;
}

// ---- small-frame measures ----

/** Share of pixels that differ from the frame's median gray, ignoring the label strip at the bottom. */
export function inkFraction(gray, w, h, th = DEFAULT_QA.pixels) {
  const rows = Math.floor(h * th.labelStrip);
  const n = w * rows;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[gray[i]]++;
  let acc = 0;
  let med = 0;
  for (; med < 256; med++) {
    acc += hist[med];
    if (acc * 2 >= n) break;
  }
  let ink = 0;
  for (let i = 0; i < n; i++) if (Math.abs(gray[i] - med) > th.inkContrast) ink++;
  return ink / n;
}

/** A 256-bit difference hash: 16 rows of 16 "is this cell brighter than the next one" bits, label strip left out. */
export function dhash(gray, w, h, th = DEFAULT_QA.pixels) {
  const rows = Math.floor(h * th.labelStrip);
  const cw = 17;
  const ch = 16;
  const cells = new Float64Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      const x0 = Math.floor((cx * w) / cw);
      const x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * w) / cw));
      const y0 = Math.floor((cy * rows) / ch);
      const y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * rows) / ch));
      let s = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += gray[y * w + x];
      cells[cy * cw + cx] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  const bits = [];
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw - 1; cx++) bits.push(cells[cy * cw + cx] > cells[cy * cw + cx + 1] ? 1 : 0);
  return bits;
}

export const hamming = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);

/** Mean absolute difference of two gray frames, label strip left out. */
export function mad(a, b, w, h, th = DEFAULT_QA.pixels) {
  const n = w * Math.floor(h * th.labelStrip);
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]);
  return s / n;
}

// ---- text checks ----

const alnum = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const inStrip = (l, th) => l.box && l.box[1] >= th.labelStrip;

/** Lines without the burned-in label strip. */
export const pictureLines = (lines, th = DEFAULT_QA.pixels) => lines.filter((l) => !inStrip(l, th));

/** Is the middle of a box inside a rect {x0, y0, x1, y1} (all 0..1)? */
export const inRect = (box, r) => !!box && box[0] + box[2] / 2 >= r.x0 && box[0] + box[2] / 2 <= r.x1 && box[1] + box[3] / 2 >= r.y0 && box[1] + box[3] / 2 <= r.y1;

/**
 * Text cut at the frame edge. samples: [{ t, lines, check, band? }]; only samples with check: true count
 * (a recording's own edge is not ours to fix). With band (the rows around the target line on screen,
 * 0..1) only lines inside it, and only their left and right ends, count: a pane running off the top
 * or bottom of a push-in, or another pane at the side, is the zoom doing its job. Returns
 * [{ t, evidence }], one per run.
 */
export function edgeCut(samples, th = DEFAULT_QA.pixels) {
  const hits = samples.map((s) =>
    !s.check
      ? null
      : pictureLines(s.lines, th).flatMap((l) => {
          if (s.band && !inRect(l.box, s.band)) return [];
          if (!l.box || l.text.replace(/[^A-Za-z0-9]/g, '').length < th.edgeMinChars) return [];
          const [x, y, w, h] = l.box;
          const sides = [];
          // with a band, an end only counts where the target's own pane runs to that edge (a line cut at the frame edge in another pane is the zoom's doing)
          if (x <= th.edgeFrac && (!s.band || s.band.x0 <= th.paneEdge)) sides.push('left');
          if (x + w >= 1 - th.edgeFrac && (!s.band || s.band.x1 >= 1 - th.paneEdge)) sides.push('right');
          if (!s.band && y <= th.edgeFrac) sides.push('top');
          if (!s.band && y + h >= 1 - th.edgeFrac) sides.push('bottom');
          return sides.length ? [{ text: l.text, sides }] : [];
        }),
  );
  const out = [];
  let i = 0;
  while (i < hits.length) {
    if (!hits[i]?.length) {
      i++;
      continue;
    }
    let j = i;
    while (j < hits.length && hits[j]?.length) j++;
    if (j - i >= th.edgeRun) {
      const h = hits[i][0];
      out.push({ t: samples[i].t, evidence: `text touches the ${h.sides.join(' and ')} edge for ${j - i} samples from ${samples[i].t.toFixed(1)} s: "${h.text.slice(0, 60)}"` });
    }
    i = j;
  }
  return out;
}

/**
 * The band around the target line, moved to where the target line really is in a rendered frame. band is the
 * plan's guess ({ x0, y0, x1, y1 }); lines are the frame's OCR lines. Returns null when no line of the frame
 * holds the target (it cannot be checked), else the same band shifted up or down to the line.
 */
export function bandFromRender(band, lines, targets, th = DEFAULT_QA.pixels) {
  if (!band || !targets.length) return band;
  const mid = (band.y0 + band.y1) / 2;
  const found = pictureLines(lines, th).filter((l) => l.box && targets.some((t) => alnum(l.text).includes(alnum(t))));
  if (!found.length) return null;
  const centre = (l) => l.box[1] + l.box[3] / 2;
  const line = found.reduce((best, l) => (Math.abs(centre(l) - mid) < Math.abs(centre(best) - mid) ? l : best));
  const d = centre(line) - mid;
  return { ...band, y0: band.y0 + d, y1: band.y1 + d };
}

/** Floating-pane markers on screen. Returns [{ t, evidence }], one per run of samples. */
export function floatingPane(samples, th = DEFAULT_QA.pixels) {
  const markers = th.paneMarkers.map((p) => new RegExp(p, 'i'));
  const hit = samples.map((s) => {
    for (const l of pictureLines(s.lines, th)) if (markers.some((re) => re.test(l.text))) return l.text;
    return null;
  });
  const out = [];
  let i = 0;
  while (i < hit.length) {
    if (!hit[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < hit.length && hit[j]) j++;
    out.push({ t: samples[i].t, evidence: `a floating pane is on screen from ${samples[i].t.toFixed(1)} s to ${samples[j - 1].t.toFixed(1)} s ("${hit[i].slice(0, 50)}")` });
    i = j;
  }
  return out;
}

/** Lowercased text of the picture with digits and punctuation dropped, one entry per line, sorted. */
const textKey = (lines, th) =>
  pictureLines(lines, th)
    .map((l) => l.text.toLowerCase().replace(/[^a-z]+/g, ''))
    .filter((s) => s.length > 2)
    .sort()
    .join('|');

/** Is the text identical in every sample (digits ignored)? Needs 4 samples to say yes. busy: the matching word if any. */
export function stuckText(samples, th = DEFAULT_QA.pixels) {
  const busyRe = new RegExp(`\\b(${th.busyWords.join('|')})\\b|\\.{3}|…`, 'i');
  if (samples.length < 4) return { unchanged: false, busy: null };
  const keys = samples.map((s) => textKey(s.lines, th));
  const unchanged = keys.every((k) => k === keys[0]);
  let busy = null;
  for (const s of samples) {
    for (const l of pictureLines(s.lines, th)) {
      const m = busyRe.exec(l.text);
      if (m) busy = busy ?? m[0];
    }
  }
  return { unchanged, busy };
}

/** Share of [start, end] covered by the intervals. */
export function coverage(intervals, start, end) {
  let c = 0;
  for (const v of intervals) c += Math.max(0, Math.min(v.end, end) - Math.max(v.start, start));
  return end > start ? c / (end - start) : 0;
}

/** Is a beat an orphan: nearly empty frames with few lines? inks: ink fractions per sample, lineCounts: lines per sample. */
export function isOrphan(inks, lineCounts, th = DEFAULT_QA.pixels) {
  if (!inks.length) return false;
  const bad = inks.filter((v, i) => v < th.orphanInk && (lineCounts[i] ?? 0) <= th.orphanLines).length;
  return bad / inks.length >= th.orphanShare;
}

// ---- privacy ----

/**
 * Text that should not be on screen. opts: { username, leak: string[], patterns: regex sources }. Returns [{ what, text }], unique per
 * (what, text). Leak words match as lib/leak-words.mjs says: whole words with case, accents and punctuation
 * folded; a word in a script without spaces between words (Japanese, Chinese) anywhere in the line.
 */
export function privacy(lines, { username = '', leak = [], patterns = [], th = DEFAULT_QA.pixels } = {}) {
  const private_ = patterns.map((p) => new RegExp(p, 'i'));
  const found = new Map();
  const add = (what, text) => found.set(`${what}|${text}`, { what, text });
  for (const l of pictureLines(lines, th)) {
    const t = l.text;
    if (username.length >= 4 && t.toLowerCase().includes(username.toLowerCase())) add('account name', t.slice(0, 80));
    // a name split across a wrapped path shows as a piece of it on the next line
    if (username.length > 8) {
      const low = t.toLowerCase();
      for (const piece of [username.slice(0, 7), username.slice(-4)]) if (low.includes(piece.toLowerCase())) add('account name (part)', t.slice(0, 80));
    }
    // local paths that are private on any machine
    let local = false;
    for (const re of [/\/Users\/[^\s/"']+/, /\/private\/tmp\b/, /\/var\/folders\b/, /\/Volumes\/[^\s/]+/]) {
      const m = re.exec(t);
      if (m) {
        add('local path', m[0]);
        local = true;
      }
    }
    // the video's own patterns (privacy.patterns plus the always-blurred list of lib/focus.mjs); a line a local path already named is not named twice
    if (!local) {
      for (const re of private_) {
        const m = re.exec(t);
        if (m) add('private text', m[0]);
      }
    }
    for (const w of leakHits(t, leak)) add('leak word', w);
  }
  return [...found.values()];
}

// Words from a leak-words file, read the same way the sweep reads them (lib/leak-words.mjs).
export { parseLeakWords } from './leak-words.mjs';
