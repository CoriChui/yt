// yt cut focus [cut.json] [--only 8,14] [--plan] [--still] [--final]
//
// For every footage beat with "fx" (see lib/focus.mjs): takes frames from the clip, finds the target
// line with on-device OCR, cuts the clip out of its recording, and renders it with the push-in,
// spotlight, blurs and covers (tools/motion, composition Focus). Output: <video output>/focus/
// <scene>-<hash>.mp4, which `yt cut timeline --focus` puts on the timeline instead of the raw clip.
// --plan stops after writing the shot list and printing what it found (no clips cut, no render);
// --still renders one frame per shot (2 s in, after the push-in) instead of the clips.
// Renders are drafts (half size, <name>.draft.mp4) unless --final (full size, <name>.mp4). A render is
// reused when its key (props + scene code + profile, see tools/motion/lib/cache.mjs) is unchanged.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expandHome } from '../core/lib/project.mjs';
import { pickRender } from '../motion/lib/cache.mjs';
import { backdropOf, edgeColor, shotBox } from '../motion/lib/backdrop.mjs';
import { main as renderShots } from '../motion/render.mjs';
import { lookFor } from '../motion/lib/shots.mjs';

import { readCut } from './lib/cut.mjs';
import { rifeSpeed, wantsRife } from './lib/retime.mjs';
import { cropFilter, cropStamp } from './lib/screen.mjs';
import { anchorOf, bandBox, cropProblems, fillFit, fitProblems, followPath, panCams, scaleOf, toClip, upscaleOf, viewBoxes, windowSize } from './lib/reframe.mjs';
import { coverRect, fillCam, fitRect, namesRetiredEngine, plan, readFx, rowGrid, snapCam } from './lib/focus.mjs';
import { readCaptions, wordStart } from './lib/qa-voice.mjs';
import { coverOf, inkSpan, paneOf, regionOf, snapToInk } from './lib/ink.mjs';
import { ocrBoxes, ocrVersion } from './lib/ocr.mjs';
import { beatWhere, parseTime, timelineStarts } from './lib/timeline.mjs';
import { leakWords as readLeakWords } from './verify.mjs';
import { FF_THREADS } from '../core/lib/ffthreads.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// seconds between OCR samples
const STEP = 0.5;
// Only part of the file name now. A change to the planning or to the scene code shows up in a render's
// key (its props and the scene's source), so this no longer needs a bump; it stays at 11 so the existing
// file names keep matching.
// (10: spotlights snapped to the ink, never splitting a word, one per target and per line, path dim, pill chips: the v2 look)
// (11: the push-in never cuts a line of the target's pane off; the app banner is covered, not blurred)
const VERSION = 11;
/** Where a video's focus renders live. */
export const focusDir = (config) => path.join(config.paths.output, 'focus');

/**
 * The render file for a beat of a cut. The name is the scene plus a hash of the clip and its fx, and not
 * the beat's number: a beat that changes never picks up another beat's render, and inserting or removing
 * a beat doesn't rename (and so re-render) every beat after it.
 */
export const focusFile = (dir, beat) => path.join(dir, `${nameOf(beat, beat.frame ? [beat.frame, 'hyperframes'] : ['hyperframes'])}.mp4`);

/**
 * The name of a beat's work files (its cut clip, sample frames, OCR and ink caches): the name an earlier render had before the
 * engine joined the hash, so the clip is cut and read once. fx.engine is left out, so naming the engine never renames them.
 */
export const workKey = (beat) => nameOf(beat, []);

// a render adds its engine to the hash; the work files keep the name they always had (Resolve may point at an older render)
function nameOf(beat, extra) {
  const { engine, ...fx } = beat.fx ?? {};
  const h = crypto.createHash('sha1').update(JSON.stringify([VERSION, beat.src, beat.inSec, beat.durSec, beat.speed ?? 1, beat.fx ? fx : beat.fx, ...extra])).digest('hex').slice(0, 8);
  return `${beat.scene || 'beat'}-${h}`;
}

/**
 * The stage a focus shot stands on: { engine, shot, backdrop, edge }. A shot takes the look it renders with
 * (look.motion with its hf overlay, the 06 stage), so its shot box and fades match its backdrop; shot is what the shot
 * entry carries ({ engine }).
 */
export function focusStage(config, fx) {
  const engine = 'hyperframes';
  const shot = { engine };
  const backdrop = backdropOf(lookFor(shot, 'Focus', config.look.motion).backdrop);
  return { engine, shot, backdrop, edge: edgeColor(backdrop) };
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd} not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n')}`);
  return r.stdout;
}

/** The current render keys of the shots in <dir>/shots.json ({name: {draft, final}}), or null if unknown. */
const keysMemo = new Map();
export function currentKeys(dir) {
  if (keysMemo.has(dir)) return keysMemo.get(dir);
  keysMemo.set(dir, null);
  const all = path.join(dir, 'shots-all.json');
  const list = fs.existsSync(all) ? all : path.join(dir, 'shots.json');
  if (!fs.existsSync(list)) return null;
  const r = spawnSync('node', [path.join(here, '..', 'motion', 'render.mjs'), list, '--keys'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) {
    try {
      keysMemo.set(dir, JSON.parse(r.stdout.trim().split('\n').pop()));
    } catch {
      /* unknown keys: any existing render counts */
    }
  }
  return keysMemo.get(dir);
}

/**
 * The render of a focus beat the timeline should use: a current final, else a current draft. Returns
 * { file, profile, stale } or null. A render with no key (made before keys existed) is used only when
 * nothing current exists, and comes back with stale: true.
 */
export function pickFocus(dir, beat) {
  const file = focusFile(dir, beat);
  const all = currentKeys(dir);
  const pick = pickRender(file, all ? (all[path.basename(file, '.mp4')] ?? null) : null);
  if (pick) return pick;
  // no render yet: a render made before the engine joined the file name stands in, never as current, so the beat
  // keeps its covers and blurs and shows up in "run yt cut focus"
  const old = pickRender(path.join(dir, `${workKey(beat)}.mp4`), null);
  return old ? { ...old, stale: true } : null;
}

/** What a beat's work clip was cut from: the recording's path, size and modification time and the cut, so a
 * recording replaced under the same name is cut (and read) again. */
export function clipStamp(src, inSec, durSec) {
  let sig = 'missing';
  try {
    const s = fs.statSync(src);
    sig = `${s.size}|${Math.round(s.mtimeMs)}`;
  } catch { /* the cut step reports the missing file */ }
  return `${src}|${sig}|${inSec}|${durSec}`;
}

/** A frame as grayscale bytes, one per pixel (ffmpeg decodes it). */
function readGray(file, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: w * h + 1024 });
  if (r.status !== 0 || r.stdout.length !== w * h) throw new Error(`could not read ${file} as ${w}x${h} gray`);
  return r.stdout;
}

/**
 * For each pair of samples where the target jumped (a scroll: more than half a line), the output time
 * of the first frame where the picture under the old target position changed, as `switchAt` on the
 * later sample. Frames are read at 60 fps, a quarter size, between the two samples.
 */
function markScrolls(samples, clip, fit, w, h, speed) {
  for (let k = 1; k < samples.length; k++) {
    const [a, b] = [samples[k - 1], samples[k]];
    if (!(a.target && b.target && a.seen && b.seen) || Math.abs(a.target.y - b.target.y) < 0.5 * a.target.h) continue;
    const from = a.t * speed;
    const to = b.t * speed;
    const qw = Math.floor(w / 4);
    const qh = Math.floor(h / 4);
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', from.toFixed(3), '-t', (to - from).toFixed(3), '-i', clip, '-vf', `scale=${qw}:${qh},fps=60`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 });
    if (r.status !== 0) continue;
    const frames = Math.floor(r.stdout.length / (qw * qh));
    // the band of the old target line, in quarter-size source pixels
    const y0 = Math.max(0, Math.floor(((a.target.y - fit.y) / fit.h) * qh));
    const y1 = Math.min(qh, Math.ceil(((a.target.y + a.target.h - fit.y) / fit.h) * qh) + 1);
    const x0 = Math.max(0, Math.floor(((a.target.x - fit.x) / fit.w) * qw));
    const x1 = Math.min(qw, Math.ceil(((a.target.x + a.target.w - fit.x) / fit.w) * qw));
    if (y1 <= y0 || x1 <= x0) continue;
    const diff = (f) => {
      let d = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d += Math.abs(r.stdout[f * qw * qh + y * qw + x] - r.stdout[(f - 1) * qw * qh + y * qw + x]);
      return d / ((y1 - y0) * (x1 - x0));
    };
    for (let f = 1; f < frames; f++)
      if (diff(f) > 12) {
        b.switchAt = +((from + f / 60) / speed).toFixed(4);
        break;
      }
  }
}

/** The most common colour in a box (0..1 of the picture), as #rrggbb: the background a covered line is painted with. */
function commonColor(rgb, w, h, box) {
  const x0 = Math.max(0, Math.floor(box[0] * w));
  const x1 = Math.min(w, Math.ceil((box[0] + box[2]) * w));
  const y0 = Math.max(0, Math.floor(box[1] * h));
  const y1 = Math.min(h, Math.ceil((box[1] + box[3]) * h));
  const counts = new Map();
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * w + x) * 3;
    const c = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let bg = 0;
  let best = -1;
  for (const [c, n] of counts) if (n > best) [bg, best] = [c, n];
  return `#${bg.toString(16).padStart(6, '0')}`;
}

// ---- results of the pixel work on the sample frames, cached with them ----
// The key is the sample frames' own stamp (clip, step), the OCR version and this code (ink.mjs and this file), so any change to what
// is read or how it is measured starts the cache afresh. Values go through JSON with -0, NaN and the infinities kept, so a cached
// result is the value the code computed.
const INK_CODE = crypto.createHash('sha256').update(fs.readFileSync(path.join(here, 'lib', 'ink.mjs'))).update(fs.readFileSync(fileURLToPath(import.meta.url))).digest('hex').slice(0, 12);
const encode = (v) => JSON.stringify(v, (_, x) => (typeof x === 'number' && (!Number.isFinite(x) || Object.is(x, -0)) ? { $num: Object.is(x, -0) ? '-0' : String(x) } : x));
const decode = (s) => JSON.parse(s, (_, x) => (x && typeof x === 'object' && typeof x.$num === 'string' && Object.keys(x).length === 1 ? (x.$num === '-0' ? -0 : Number(x.$num)) : x));

/** memo(name, args, compute): compute() once per (name, args) and key; save() writes the entries this run used. */
export function inkCache(file, key) {
  let data = {};
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j.key === key) data = j.data;
  } catch {
    /* no cache yet */
  }
  const used = new Set();
  let dirty = false;
  return {
    memo(name, args, compute) {
      const k = `${name}:${encode(args)}`;
      used.add(k);
      if (!(k in data)) {
        data[k] = encode({ v: compute() });
        dirty = true;
      }
      return decode(data[k]).v;
    },
    save() {
      if (!dirty && used.size === Object.keys(data).length) return;
      fs.writeFileSync(file, JSON.stringify({ key, data: Object.fromEntries([...used].map((k) => [k, data[k]])) }));
      dirty = false;
    },
  };
}

/** A frame as RGB bytes, three per pixel. */
function readRgb(file, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: w * h * 3 + 1024 });
  if (r.status !== 0 || r.stdout.length !== w * h * 3) throw new Error(`could not read ${file} as ${w}x${h} rgb`);
  return r.stdout;
}

function size(file) {
  const j = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', file]));
  return { w: j.streams[0].width, h: j.streams[0].height };
}

/**
 * The reframe of one view of a portrait beat (lib/reframe.mjs): which window of the clip fills the view, and the Focus props
 * that draw it. Step one plans on the clip at its own size to find the target in clip pixels; step two lays the clip out so the
 * first window fills the view (fillFit) and plans again in frame pixels, with no push-in; every sample's camera then only pans
 * (panCams), so covers, blurs and spotlights stay on their text. Returns { fit, samples, plan, reframe }; reframe is
 * { mode, windows: [{ t, x, y, w, h, move }], upscale, found, sharp } in recording pixels. Throws a plain sentence for a crop
 * that cannot fill the view.
 * beatFrame: { mode: 'follow', zoom? } or { mode: 'crop', crop }; view 'full', 'top' or 'bottom' and box (frame pixels) for a
 * stack panel; screenCrop: the source's screens crop, which the clip was already cut to.
 */
export function reframePlan({ fx, samples, src, frame, beatFrame, shorts, planFn = plan, planOpts = {}, screenCrop = null, sharp = false, view = 'full', box = null }) {
  const vb = box ?? { x: 0, y: 0, w: frame.width, h: frame.height };
  const opts = { ...planOpts, prevCam: null };
  const flat = { ...fx, zoom: false };
  let path_;
  let k;
  if (beatFrame.mode === 'fit') {
    // the clip was cut to the window (focus() does it), so the whole clip is the window: it fills the band, centred in the frame
    const band = bandBox(beatFrame.crop, frame);
    const bad = fitProblems([0, 0, src.w, src.h], src, frame);
    if (bad.length) throw new Error(bad.join('; '));
    const r = { x: 0, y: 0, w: src.w, h: src.h };
    path_ = samples.map((s) => ({ t: s.t, win: r, move: false, found: true }));
    k = scaleOf(r, band);
    const fit = fillFit(src, r, band);
    const p = planFn(flat, samples, fit, frame.width, frame.height, opts);
    p.samples.forEach((smp) => { smp.cam = { s: 1, tx: 0, ty: 0 }; });
    const off = { x: beatFrame.crop[0], y: beatFrame.crop[1] };
    return { fit, samples: p.samples, plan: p, reframe: { mode: 'fit', windows: [{ t: 0, x: off.x, y: off.y, w: r.w, h: r.h, move: false }], upscale: k, found: true, sharp: Boolean(sharp), band } };
  }
  if (beatFrame.mode === 'crop') {
    const r = toClip({ x: beatFrame.crop[0], y: beatFrame.crop[1], w: beatFrame.crop[2], h: beatFrame.crop[3] }, screenCrop);
    const bad = cropProblems([r.x, r.y, r.w, r.h], src, vb).map((m) => (screenCrop ? m.replace(/^crop \[[^\]]*\]/, `crop [${beatFrame.crop.join(', ')}]`).replace(/\(\d+x\d+\)$/, `(${src.w}x${src.h} after the screens crop)`) : m));
    if (bad.length) throw new Error(bad.join('; '));
    path_ = samples.map((s) => ({ t: s.t, win: r, move: false, found: true }));
    k = scaleOf(r, vb);
  } else {
    const first = planFn(flat, samples, { x: 0, y: 0, w: src.w, h: src.h }, src.w, src.h, opts);
    const targets = first.samples.map((s) => (s.seen ? s.target : null));
    const hs = targets.filter(Boolean).map((t) => t.h).sort((a, b) => a - b);
    const textPx = hs.length ? hs[Math.floor(hs.length / 2)] : null;
    const r = shorts.reframe;
    const size = windowSize(src, vb, { textPx, minTextPx: r.minTextPx, upscaleWarn: r.upscaleWarn, zoom: beatFrame.zoom ?? null });
    path_ = followPath(samples.map((s, i) => ({ t: s.t, target: targets[i] })), src, size, { anchor: anchorOf(view, vb, shorts.safeBox), deadZone: r.deadZone });
    k = size.k;
  }
  const fit = fillFit(src, path_[0].win, vb);
  const p = planFn(flat, samples, fit, frame.width, frame.height, opts);
  const cams = panCams(path_, k);
  p.samples.forEach((smp, i) => { smp.cam = cams[i]; });
  const off = screenCrop ? { x: screenCrop[0], y: screenCrop[1] } : { x: 0, y: 0 };
  const windows = path_.filter((x, i) => i === 0 || x.move).map((x) => ({ t: x.t, x: x.win.x + off.x, y: x.win.y + off.y, w: x.win.w, h: x.win.h, move: x.move }));
  return { fit, samples: p.samples, plan: p, reframe: { mode: beatFrame.mode, windows, upscale: upscaleOf(path_[0].win, vb), found: path_.some((x) => x.found), sharp: Boolean(sharp) } };
}

/** A stack panel ({ crop } or { follow: { zoom } }) as the frame reframePlan takes. */
export const panelFrame = (panel) => (panel.crop ? { mode: 'crop', crop: panel.crop } : { mode: 'follow', ...(panel.follow?.zoom ? { zoom: panel.follow.zoom } : {}) });

/**
 * The bottom panel of a stack beat as a beat of its own: its own recording from its own in, for the beat's length and speed,
 * following its own target. Its work files get their own name (the scene with "-bottom").
 */
export function stackBottomBeat(b) {
  const f = b.frame.bottom;
  return {
    kind: 'clip', scene: `${b.scene || 'beat'}-bottom`, label: b.label, src: f.src, inSec: parseTime(f.in, 'in'), durSec: b.durSec,
    ...(b.speed ? { speed: b.speed } : {}), mute: true, fx: f.follow?.target ? { target: f.follow.target } : {}, stackPanel: f,
  };
}

/** The report line of a reframe: `window follow 1215x2160, 2 moves (3.5 s, 6.0 s), x0.89` or `window crop 1216x2160 at 400,0, x0.89`. */
export function reframeLine(r) {
  const w0 = r.windows[0];
  const size = `${Math.round(w0.w)}x${Math.round(w0.h)}`;
  const moves = r.windows.filter((w) => w.move);
  const what = r.mode === 'crop'
    ? `window crop ${size} at ${Math.round(w0.x)},${Math.round(w0.y)}`
    : `window follow ${size}, ${moves.length} move${moves.length === 1 ? '' : 's'}${moves.length ? ` (${moves.map((w) => `${w.t.toFixed(1)} s`).join(', ')})` : ''}`;
  return `${what}, x${r.upscale.toFixed(2)}${r.found ? '' : ', TARGET NOT FOUND'}`;
}

/** ffmpeg args that draw each window (clip pixels) on a frame: the first 6 px wide, later ones 3 px, in the accent colour. */
export function windowStillArgs(frameJpg, windows, out) {
  const boxes = windows.map((w, i) => `drawbox=x=${Math.round(w.x)}:y=${Math.round(w.y)}:w=${Math.round(w.w)}:h=${Math.round(w.h)}:color=0x3ad6ff:t=${i ? 3 : 6}`).join(',');
  return ['-v', 'error', '-y', '-threads', String(FF_THREADS), '-i', frameJpg, '-vf', boxes, '-frames:v', '1', out];
}

/**
 * The camera the beat before beat i (0-based) ended on, when that beat is a footage beat from the same recording
 * and ended pushed in; else null (the first beat of a run opens as it always did).
 */
export function prevCamOf(cut, i, lastCam) {
  const a = cut.beats[i - 1];
  const b = cut.beats[i];
  if (!a || a.kind !== 'clip' || !a.fx || a.src !== b.src) return null;
  return lastCam.get(i - 1) ?? null;
}

export async function focus({ root, config, file: listFile, raw }, { only = null, plan: plan_ = false, still = false, stillAt = '2', final = false } = {}) {
  const subsFile = path.resolve(root, expandHome(config.captions.srt ?? 'captions.srt'));
  const subsCaps = fs.existsSync(subsFile) ? readCaptions(fs.readFileSync(subsFile, 'utf8')) : null;
  const cut = readCut(raw, { config });
  const W = cut.width;
  const H = cut.height;
  const starts = timelineStarts(cut);
  const FOCUS_DIR = focusDir(config);
  // the words that must never show (privacy.leakWordsFile, kept outside the repo); a line with one of
  // them is covered like a private path
  const leakWords = readLeakWords(config, root) ?? [];
  const languages = config.privacy?.ocrLanguages ?? [];
  const work = path.join(FOCUS_DIR, 'src');
  fs.mkdirSync(work, { recursive: true });
  const shots = [];
  const report = [];
  const frames = [];
  const jobs = [];

  // an fx that still says "remotion" is drawn by HyperFrames: one note for the whole list, naming the beats
  const retired = cut.beats.map((b, i) => (b.kind === 'clip' && namesRetiredEngine(b.fx) ? i + 1 : null)).filter((n) => n !== null);
  if (retired.length) console.error(`note: beat${retired.length > 1 ? 's' : ''} ${retired.join(', ')} say fx.engine "remotion". Remotion is gone, so HyperFrames draws ${retired.length > 1 ? 'them' : 'it'}; delete the engine line. An approval made on the old render is stale.`);

  // two beats with the same clip and fx would share one render file: refuse rather than mix them up
  const owner = new Map();
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip' || !b.fx) return;
    const n = path.basename(focusFile(FOCUS_DIR, b), '.mp4');
    if (owner.has(n)) throw new Error(`${beatWhere(cut, owner.get(n), starts)} and ${beatWhere(cut, i, starts)} have the same clip and fx; change one of them (their renders would share ${n})`);
    owner.set(n, i);
  });

  const prepare = (b, i, emit, role = null) => {
    const fx = readFx(b.fx, b.verify);
    const src = cut.media[b.src];
    // the work files (clip, frames, caches) go by the engine-free key; the render by its own name
    const key = workKey(b);
    const name = path.basename(focusFile(FOCUS_DIR, b), '.mp4');
    // the clip itself, cut out of the recording (sound kept); the samples come from it, so they sit
    // on exactly the timeline the render plays
    const clip = path.join(work, `${key}.mp4`);
    // a screen source is cut to its picture (no window margin or title bar), so the shot is the picture alone on the backdrop
    const screen = cut.screens?.[b.src] ?? null;
    // a fit frame (a band wider than 9:16) is cut to its window here, so the shot's picture is the window alone
    const fitCrop = b.frame?.mode === 'fit' && !role ? toClip({ x: b.frame.crop[0], y: b.frame.crop[1], w: b.frame.crop[2], h: b.frame.crop[3] }, screen?.crop ?? null) : null;
    const fitArr = fitCrop ? [fitCrop.x, fitCrop.y, fitCrop.w, fitCrop.h] : null;
    const cstamp = clipStamp(src, b.inSec, b.durSec) + cropStamp(screen?.crop) + (fitArr ? `|fit${fitArr.join(',')}` : '');
    const cutVf = [cropFilter(screen?.crop), cropFilter(fitArr)].filter(Boolean).join(',');
    if (!fs.existsSync(clip) || (fs.existsSync(`${clip}.src`) ? fs.readFileSync(`${clip}.src`, 'utf8') : '') !== cstamp) {
      run('ffmpeg', ['-v', 'error', '-ss', String(b.inSec), '-i', src, '-t', String(b.durSec), ...(cutVf ? ['-vf', cutVf] : []), '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-y', clip]);
      fs.writeFileSync(`${clip}.src`, cstamp);
    }
    // OCR samples: a frame every STEP seconds of the clip, each taken with an exact seek
    const dir = path.join(work, key);
    const stamp = `${cstamp}|${STEP}|seek`;
    if ((fs.existsSync(`${dir}.src`) ? fs.readFileSync(`${dir}.src`, 'utf8') : '') !== stamp) {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      for (let k = 0; k * STEP < b.durSec - 0.05; k++) {
        run('ffmpeg', ['-v', 'error', '-ss', (k * STEP).toFixed(3), '-i', clip, '-frames:v', '1', '-q:v', '2', '-y', path.join(dir, `${String(k + 1).padStart(4, '0')}.jpg`)]);
      }
      fs.writeFileSync(`${dir}.src`, stamp);
    }
    const imgs = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(dir, f));
    frames.push(...imgs);
    jobs.push({ b, i, fx, src, key, name, imgs, emit, screen, role });
  };
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip' || !b.fx) return;
    // with --only, the beat before a selected one is planned too (its last camera is where this one starts), but not rendered
    const emit = !only || only.includes(i + 1);
    if (!emit && !only.includes(i + 2)) return;
    // a stack's bottom panel is its own recording: cut, sampled and read like a beat, planned before the top, never a shot itself
    const bottom = H > W && b.frame?.mode === 'stack' ? stackBottomBeat(b) : null;
    if (bottom) prepare(bottom, i, emit, 'bottom');
    prepare(b, i, emit, bottom ? 'top' : null);
  });

  // text found in the sample frames, cached next to each beat's frame folder: the frames only change with the
  // clip (their .src stamp), so the text only needs reading again when the clip or the OCR program changes
  const boxes = new Map();
  const todo = [];
  for (const j of jobs) {
    const cacheFile = path.join(work, `${j.key}.ocr.json`);
    const ckey = `${fs.readFileSync(path.join(work, `${j.key}.src`), 'utf8')}|${ocrVersion()}|${languages.join(',')}`;
    const cached = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : null;
    if (cached?.key === ckey) for (const img of j.imgs) boxes.set(img, cached.lines[path.basename(img)] ?? []);
    else todo.push({ j, cacheFile, ckey });
  }
  const read = await ocrBoxes(todo.flatMap((t) => t.j.imgs), { languages, cacheDir: config.paths.cacheDir });
  for (const { j, cacheFile, ckey } of todo) {
    const lines = {};
    for (const img of j.imgs) {
      boxes.set(img, read.get(img) ?? []);
      lines[path.basename(img)] = read.get(img) ?? [];
    }
    fs.writeFileSync(cacheFile, JSON.stringify({ key: ckey, lines }));
  }
  // the last camera of each planned beat, by beat index: the next beat of the same recording starts from it
  const lastCam = new Map();
  const inks = [];
  // the planned bottom panel of each stack beat, by beat index (Stack props)
  const bottoms = new Map();
  for (const { b, i, fx, src, key, name, imgs, emit, screen, role } of jobs) {
    const speed = b.speed ?? 1;
    const ink = inkCache(path.join(work, `${key}.ink.json`), `${fs.readFileSync(path.join(work, `${key}.src`), 'utf8')}|${ocrVersion()}|${INK_CODE}`);
    inks.push(ink);
    const { w, h } = ink.memo('size', [], () => size(imgs[0]));
    // a footage window (fx.stage) sits on the one backdrop at the shot height (the backdrop of the look the shot renders
    // with: the 06 stage on HyperFrames); other footage fills the frame
    const stg = focusStage(config, fx);
    const bd = stg.backdrop;
    // look.footage.fit "fill" (video.json) covers the 16:9 frame with raw footage instead (the top and bottom are cropped)
    const fill = config.look.footage?.fit === 'fill' && !role;
    const fit = fill ? coverRect(w, h, W, H) : fx.stage || screen ? shotBox(bd, W, H, w, h) : fitRect(w, h, W, H);
    // sample k shows source time k*STEP; in the shot that's k*STEP/speed seconds
    const samples = imgs.map((img, k) => ({ t: (k * STEP) / speed, lines: boxes.get(img) ?? [] }));
    // each found box is snapped to the ink on its own frame, so a spotlight never splits a word
    const grays = new Map();
    const grayOf = (k) => {
      if (!grays.has(k)) grays.set(k, readGray(imgs[k], w, h));
      return grays.get(k);
    };
    const refine = (k, box) => ink.memo('refine', [k, box], () => snapToInk(grayOf(k), w, h, box));
    const cover = (k, box) => ink.memo('cover', [k, box], () => coverOf(readRgb(imgs[k], w, h), w, h, box));
    const span = (k, box) => ink.memo('span', [k, box], () => inkSpan(grayOf(k), w, h, box));
    const pane = (k, box) => ink.memo('pane', [k, box], () => paneOf(grayOf(k), w, h, box));
    const region = (k, box) => ink.memo('region', [k, box], () => regionOf(grayOf(k), w, h, box));
    const planOpts = { privateWords: [os.userInfo().username, ...leakWords], patterns: config.privacy?.patterns ?? [], account: os.userInfo().username, refine, cover, span, pane, region, prevCam: prevCamOf(cut, i, lastCam) };
    // a portrait beat with a frame: the window that fills the 9:16 frame, drawn as pans at full size (reframePlan)
    let rf = null;
    const views = role ? viewBoxes({ width: W, height: H }, 'stack', config.shorts.look) : null;
    if ((b.frame || b.stackPanel) && H > W) {
      const panel = role === 'bottom' ? b.stackPanel : role === 'top' ? b.frame.top : null;
      try {
        rf = reframePlan({
          fx: panel?.follow?.target ? readFx({ ...b.fx, target: panel.follow.target }, b.verify) : fx,
          samples, src: { w, h }, frame: { width: W, height: H }, beatFrame: panel ? panelFrame(panel) : b.frame, shorts: config.shorts, planOpts,
          screenCrop: screen?.crop ?? null, sharp: Boolean(screen?.sharp), ...(role ? { view: role, box: views[role] } : {}),
        });
      } catch (e) {
        throw new Error(`${beatWhere(cut, i, starts)}${role ? ` (the stack's ${role} panel)` : ''}: ${e.message}`);
      }
    }
    if (role === 'bottom') {
      if (emit) bottoms.set(i, { video: `file:${path.join(work, `${key}.mp4`)}`, fit: rf.fit, rate: speed, seconds: b.durSec / speed, samples: rf.samples, mute: true, reframe: rf.reframe, ...(screen?.sharp ? { sharp: true } : {}) });
      continue;
    }
    const p = rf ? rf.plan : plan(fx, samples, fit, W, H, planOpts);
    lastCam.set(i, rf ? null : ([...p.samples].reverse().find((x) => x.cam)?.cam ?? null));
    if (!emit) continue;
    const clip = path.join(work, `${key}.mp4`);
    // a terminal scrolls in one frame, but the samples are half a second apart: find the frame where
    // the text under the target changed, so the highlight (and the camera) move with the text there
    // the crop sits on the terminal's row grid, shows only rows of text (an empty lower part is cropped away and the
    // rows scale up) and is centred sideways; the top and bottom fade out, so a half line never shows as a cut
    let fade = null;
    if (!rf) {
      const lineRects = (img) => (boxes.get(img) ?? []).filter((l) => l.box).map((l) => ({ x: fit.x + l.box[0] * fit.w, y: fit.y + l.box[1] * fit.h, w: l.box[2] * fit.w, h: l.box[3] * fit.h }));
      const all = imgs.flatMap(lineRects);
      const grid = rowGrid(all);
      if (grid) {
        const xRange = all.length ? [Math.min(...all.map((l) => l.x)), Math.max(...all.map((l) => l.x + l.w))] : null;
        p.samples.forEach((smp, k) => {
          if (smp.cam) smp.cam = fillCam(smp.cam, grid, lineRects(imgs[k]), W, H, smp.target, xRange);
        });
        if (p.camFrom) p.camFrom = snapCam(p.camFrom, grid, W, H, null);
        const sMean = p.samples.filter((x) => x.cam).reduce((a, x, _, arr) => a + x.cam.s / arr.length, 0) || 1;
        fade = { h: Math.round(1.5 * grid.pitch * sMean), color: stg.edge };
      }
    }
    const vfit = rf ? rf.fit : fit;
    markScrolls(p.samples, clip, vfit, w, h, speed);
    // a scroll no frame could pin down: the highlight holds its old place until the sample that shows the new text (it never slides early under text that has not moved)
    p.samples.forEach((smp, k) => {
      const prev = p.samples[k - 1];
      if (prev?.target && smp.target && prev.seen && smp.seen && smp.switchAt === undefined && Math.abs(smp.target.y - prev.target.y) >= 0.5 * prev.target.h) smp.switchAt = smp.t;
    });
    const props = { fit: vfit, rate: speed, seconds: b.durSec / speed, ...(fx.drift && !rf ? { drift: fx.drift } : {}), samples: p.samples, spot: fx.isolate ?? undefined, ...(p.camFrom ? { camFrom: p.camFrom, camAt: p.camAt, camDur: p.camDur, ...(fx.isolate ? { spotAt: cut.beats[i - 1]?.fx?.isolate ? -0.4 /* lit from the first frame: the shot before ended dimmed, a bright start would flash */ : +(p.camAt + p.camDur * 0.6).toFixed(2) } : {}) } : {}) };

    // the highlight's style, and when its words start (from the caption pacing of the last build)
    if (fx.isolate && fx.kind) {
      props.kind = fx.kind;
      const from = starts[i].start;
      const say = raw.beats[i]?.about || fx.targets.join(' ');
      const at = subsCaps ? wordStart(subsCaps, from, from + b.durSec / speed, say) : null;
      // the underline starts only after the last scroll in the beat: text that scrolls under it would leave it in the wrong place
      let lastScroll = 0;
      p.samples.forEach((smp, k) => {
        const prev = p.samples[k - 1];
        if (!prev?.target || !smp.target || !prev.seen || !smp.seen) return;
        // a scroll later than 60% of the beat cannot be waited for (the highlight must finish by 70%): the underline follows the text through it
        const when = smp.switchAt ?? smp.t;
        if (Math.abs(smp.target.y - prev.target.y) >= 0.5 * prev.target.h && when <= 0.6 * (b.durSec / speed)) lastScroll = Math.max(lastScroll, when);
      });
      const kindAt = Math.max(at ?? 0, lastScroll > 0 ? lastScroll + 0.1 : 0);
      if (at !== null || lastScroll > 0) props.kindAt = +kindAt.toFixed(2);
    }
    // fx.lit: the spotlight's fade (0.4 s in the Focus scene) is over before the first frame
    if (fx.lit && fx.isolate) props.spotAt = -0.4;
    props.video = `file:${clip}`;
    // a slowed beat plays a RIFE clip of its cut (model frames in between, yt rife) at its own rate; rate stays the
    // source's for the samples and tracks, videoRate is how fast the file plays
    if (wantsRife(b, config.rife)) {
      const smooth = rifeSpeed({ src: clip, inSec: 0, durSec: b.durSec, speed, dir: path.join(work, 'rife'), settings: config.rife, what: `beat ${i + 1}${b.label ? ` "${b.label}"` : ''}` });
      if (smooth) Object.assign(props, { video: `file:${smooth}`, videoRate: 1 });
    }
    if (b.mute) props.mute = true;
    if ((fx.stage || screen) && !rf && !fill) props.stage = true;
    if (screen?.sharp) props.sharp = true;
    if (fx.topBand && !rf) props.topBand = fx.topBand;
    if (fade && !fx.stage && !screen) props.fade = fade;
    if (rf) props.reframe = rf.reframe;
    // --still: the window drawn on the beat's first sample frame, to check the crop by eye
    if (rf && still) {
      const r = rf.reframe;
      const off = screen?.crop ? { x: screen.crop[0], y: screen.crop[1] } : { x: 0, y: 0 };
      run('ffmpeg', windowStillArgs(imgs[0], r.windows.map((x) => ({ ...x, x: x.x - off.x, y: x.y - off.y })), path.join(FOCUS_DIR, `${name}@window.png`)));
    }
    if (fx.pop) props.pop = { ...fx.pop, image: `file:${fx.pop.image}` };
    if (role === 'top') shots.push({ name, composition: 'Stack', ...stg.shot, props: { top: props, bottom: bottoms.get(i), rule: views.rule, seconds: props.seconds } });
    else shots.push({ name, composition: 'Focus', ...stg.shot, props });
    const t0 = p.samples.find((x) => x.target)?.target;
    const blurred = Math.max(0, ...p.samples.map((x) => x.blur.length));
    const covered = Math.max(0, ...p.samples.map((x) => x.hide.length));
    report.push(
      `  ${name}  ${beatWhere(cut, i, starts)}\n    ` +
        (fx.targets.length ? (p.found && t0 ? `target ${p.found}/${p.of} at ${t0.x.toFixed(0)},${t0.y.toFixed(0)} ${t0.w.toFixed(0)}x${t0.h.toFixed(0)}` : 'TARGET NOT FOUND') : 'no target') +
        `${!rf && p.samples.find((x) => x.cam) ? `, push-in x${p.samples.find((x) => x.cam).cam.s.toFixed(2)}` : ''}${fx.isolate ? `, spotlight ${fx.isolate}` : ''}` +
        `${covered ? `, ${covered} covered` : ''}${blurred ? `, up to ${blurred} blurred` : ''}` +
        (rf ? `\n    ${role === 'top' ? 'top ' : ''}${reframeLine(rf.reframe)}` : '') +
        (role === 'top' ? `\n    bottom ${reframeLine(bottoms.get(i).reframe)}` : ''),
    );
  }

  for (const ink of inks) ink.save();

  const list = path.join(FOCUS_DIR, 'shots.json');
  // the list carries the video and the cut list, so the renderer uses this video's look and frame
  fs.writeFileSync(list, JSON.stringify({ out: FOCUS_DIR, cut: listFile, video: root, shots }, null, 2));
  // every beat's latest plan, across runs: a run with --only must not make the other beats' renders
  // look unknown (the timeline picks renders by these keys). A beat's entry is replaced by number.
  const allFile = path.join(FOCUS_DIR, 'shots-all.json');
  const before = fs.existsSync(allFile) ? JSON.parse(fs.readFileSync(allFile, 'utf8')).shots : [];
  // keep earlier plans only for beats still in the cut (by name, which is the beat's content, not its number)
  const fresh = new Set(shots.map((x) => x.name));
  const merged = [...before.filter((x) => owner.has(x.name) && !fresh.has(x.name)), ...shots].sort((a, b) => a.name.localeCompare(b.name));
  fs.writeFileSync(allFile, JSON.stringify({ out: FOCUS_DIR, cut: listFile, video: root, shots: merged }, null, 2));
  keysMemo.delete(FOCUS_DIR);
  console.log(`yt cut focus: ${shots.length} shot(s), list ${list}`);
  console.log(report.join('\n'));
  if (plan_) return shots.length;
  // renders whose key hasn't changed are kept by render.mjs
  await renderShots([list, ...(still ? ['--still', '--at', String(stillAt)] : []), ...(final ? ['--final'] : [])]);
  return shots.length;
}
