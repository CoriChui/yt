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
import { cropFilter, cropStamp } from './lib/screen.mjs';
import { fillCam, fitRect, namesRetiredEngine, plan, readFx, rowGrid, snapCam } from './lib/focus.mjs';
import { readCaptions, wordStart } from './lib/qa-voice.mjs';
import { coverOf, inkSpan, paneOf, regionOf, snapToInk } from './lib/ink.mjs';
import { ocrBoxes, ocrVersion } from './lib/ocr.mjs';
import { beatWhere, timelineStarts } from './lib/timeline.mjs';
import { leakWords as readLeakWords } from './verify.mjs';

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
export const focusFile = (dir, beat) => path.join(dir, `${nameOf(beat, ['hyperframes'])}.mp4`);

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

  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip' || !b.fx) return;
    // with --only, the beat before a selected one is planned too (its last camera is where this one starts), but not rendered
    const emit = !only || only.includes(i + 1);
    if (!emit && !only.includes(i + 2)) return;
    const fx = readFx(b.fx, b.verify, { blurWords: config.privacy?.blurWords ?? [] });
    const src = cut.media[b.src];
    // the work files (clip, frames, caches) go by the engine-free key; the render by its own name
    const key = workKey(b);
    const name = path.basename(focusFile(FOCUS_DIR, b), '.mp4');
    // the clip itself, cut out of the recording (sound kept); the samples come from it, so they sit
    // on exactly the timeline the render plays
    const clip = path.join(work, `${key}.mp4`);
    // a screen source is cut to its picture (no window margin or title bar), so the shot is the picture alone on the backdrop
    const screen = cut.screens?.[b.src] ?? null;
    const cstamp = clipStamp(src, b.inSec, b.durSec) + cropStamp(screen?.crop);
    if (!fs.existsSync(clip) || (fs.existsSync(`${clip}.src`) ? fs.readFileSync(`${clip}.src`, 'utf8') : '') !== cstamp) {
      run('ffmpeg', ['-v', 'error', '-ss', String(b.inSec), '-i', src, '-t', String(b.durSec), ...(screen?.crop ? ['-vf', cropFilter(screen.crop)] : []), '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-y', clip]);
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
    jobs.push({ b, i, fx, src, key, name, imgs, emit, screen });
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
  for (const { b, i, fx, src, key, name, imgs, emit, screen } of jobs) {
    const speed = b.speed ?? 1;
    const ink = inkCache(path.join(work, `${key}.ink.json`), `${fs.readFileSync(path.join(work, `${key}.src`), 'utf8')}|${ocrVersion()}|${INK_CODE}`);
    inks.push(ink);
    const { w, h } = ink.memo('size', [], () => size(imgs[0]));
    // a footage window (fx.stage) sits on the one backdrop at the shot height (the backdrop of the look the shot renders
    // with: the 06 stage on HyperFrames); other footage fills the frame
    const stg = focusStage(config, fx);
    const bd = stg.backdrop;
    const fit = fx.stage || screen ? shotBox(bd, W, H, w, h) : fitRect(w, h, W, H);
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
    const p = plan(fx, samples, fit, W, H, { privateWords: [os.userInfo().username, ...leakWords], patterns: config.privacy?.patterns ?? [], account: os.userInfo().username, refine, cover, span, pane, region, prevCam: prevCamOf(cut, i, lastCam) });
    lastCam.set(i, [...p.samples].reverse().find((x) => x.cam)?.cam ?? null);
    if (!emit) continue;
    const clip = path.join(work, `${key}.mp4`);
    // a terminal scrolls in one frame, but the samples are half a second apart: find the frame where
    // the text under the target changed, so the highlight (and the camera) move with the text there
    // the crop sits on the terminal's row grid, shows only rows of text (an empty lower part is cropped away and the
    // rows scale up) and is centred sideways; the top and bottom fade out, so a half line never shows as a cut
    let fade = null;
    {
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
    markScrolls(p.samples, clip, fit, w, h, speed);
    // a scroll no frame could pin down: the highlight holds its old place until the sample that shows the new text (it never slides early under text that has not moved)
    p.samples.forEach((smp, k) => {
      const prev = p.samples[k - 1];
      if (prev?.target && smp.target && prev.seen && smp.seen && smp.switchAt === undefined && Math.abs(smp.target.y - prev.target.y) >= 0.5 * prev.target.h) smp.switchAt = smp.t;
    });
    const props = { fit, rate: speed, seconds: b.durSec / speed, ...(fx.drift ? { drift: fx.drift } : {}), samples: p.samples, spot: fx.isolate ?? undefined, ...(p.camFrom ? { camFrom: p.camFrom, camAt: p.camAt, camDur: p.camDur, ...(fx.isolate ? { spotAt: cut.beats[i - 1]?.fx?.isolate ? -0.4 /* lit from the first frame: the shot before ended dimmed, a bright start would flash */ : +(p.camAt + p.camDur * 0.6).toFixed(2) } : {}) } : {}) };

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
    if (b.mute) props.mute = true;
    if (fx.stage || screen) props.stage = true;
    if (screen?.sharp) props.sharp = true;
    if (fx.topBand) props.topBand = fx.topBand;
    if (fade && !fx.stage && !screen) props.fade = fade;
    if (fx.pop) props.pop = { ...fx.pop, image: `file:${fx.pop.image}` };
    shots.push({ name, composition: 'Focus', ...stg.shot, props });
    const t0 = p.samples.find((x) => x.target)?.target;
    const blurred = Math.max(0, ...p.samples.map((x) => x.blur.length));
    const covered = Math.max(0, ...p.samples.map((x) => x.hide.length));
    report.push(
      `  ${name}  ${beatWhere(cut, i, starts)}\n    ` +
        (fx.targets.length ? (p.found && t0 ? `target ${p.found}/${p.of} at ${t0.x.toFixed(0)},${t0.y.toFixed(0)} ${t0.w.toFixed(0)}x${t0.h.toFixed(0)}` : 'TARGET NOT FOUND') : 'no target') +
        `${p.samples.find((x) => x.cam) ? `, push-in x${p.samples.find((x) => x.cam).cam.s.toFixed(2)}` : ''}${fx.isolate ? `, spotlight ${fx.isolate}` : ''}` +
        `${covered ? `, ${covered} covered` : ''}${blurred ? `, up to ${blurred} blurred` : ''}`,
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
