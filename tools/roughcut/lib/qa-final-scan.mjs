// The final leak scan of the preview (yt cut qa --final), and which beats it may skip.
//
// A beat is skipped only when a finished scan read that very picture and found it clean, with everything that decides
// what is read unchanged: the leak words and patterns, the settings, the OCR and the scan's own code. What was read is
// kept in <output>/qa/<cut>-final-scan.json, as hashes only. Whatever cannot be shown to be the same is read again:
// a preview nothing vouches for, a beat with a leak, a frame the OCR could not read, a run that stopped half way.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { leakWords } from '../verify.mjs';
import { failedRead, ocrBinary } from './ocr.mjs';
import { fileSha, readPictures } from './picture-id.mjs';
import { FINAL_RULE, leakFrames, mergeRuns, scanLines, textPatterns } from './qa-leaks.mjs';
import * as px from './qa-pixels.mjs';
import { PREVIEW_CLOCK, checkStamp } from './stamp.mjs';

const VERSION = 1;
const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');

// the code that decides which frames are read, how, and what counts as a leak: an edit to any of it reads everything again
const CODE = [
  'qa-final-scan.mjs', 'qa-leaks.mjs', 'leak-words.mjs', 'ocr.mjs', '../ocr/ocr.swift', 'qa-pixels.mjs', 'picture-id.mjs', 'stamp.mjs', 'cut-hash.mjs',
  'timeline.mjs', '../preview.mjs', '../verify.mjs', '../../core/lib/foundation.mjs',
];

/** What the leak scan needs from the machine and the config: patterns (the user name, home folder and uid are read here, never stored), leak words, settings. */
export function leakScanSetup(config, root) {
  const { username, homedir } = os.userInfo();
  let leak = [];
  let unreadable = false;
  try {
    leak = px.parseLeakWords((leakWords(config, root) ?? []).join('\n'));
  } catch {
    // the pixel pass says the leak-words file is unreadable
    unreadable = true;
  }
  return { patterns: textPatterns(config, { username, home: homedir, uid: process.getuid?.() ?? null }), leak, unreadable, final: config.privacy?.finalScan ?? {} };
}

/** One hash over everything but the picture that decides what a scan reads and finds, or null when part of it cannot be read. */
export function scanKey(config, scan, th) {
  try {
    if (scan.unreadable) return null;
    const bin = ocrBinary({ cacheDir: config.paths.cacheDir });
    const ff = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
    if (ff.status !== 0) return null;
    return sha(JSON.stringify([
      VERSION,
      CODE.map((f) => fileSha(path.join(here, f))),
      scan.patterns.map((p) => [p.kind, p.re.source, p.re.flags]), scan.leak, scan.final, config.privacy?.ocrLanguages ?? [], th,
      bin, fileSha(bin), os.release(), String(ff.stdout).split('\n')[0],
    ]));
  } catch {
    return null;
  }
}

export const recordPath = (dir, cutBase) => path.join(dir, `${cutBase}-final-scan.json`);

function readRecord(file) {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8'));
    return r.version === VERSION && typeof r.key === 'string' && r.clean && typeof r.clean === 'object' ? r : null;
  } catch {
    return null;
  }
}

/** The preview's frame count from its header. */
function frameCount(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return r.status === 0 ? Number.parseInt(r.stdout, 10) : NaN;
}

/**
 * The preview's beats as the sidecar describes them, when it can be trusted: { beats: [{ key, frames, from, to }] } with the
 * stretch of each beat in seconds (half a frame early, so the stretches meet between frames), or { why }.
 */
function beatPictures(I) {
  if (checkStamp(I.previewFile, I.stamp, { fix: 'yt build', clock: PREVIEW_CLOCK })) return { why: 'the preview is not from the current cut list' };
  const p = readPictures(I.previewFile);
  if (!p) return { why: 'the preview has no picture record' };
  const total = p.beats.reduce((s, b) => s + b.frames, 0);
  if (p.beats.length !== I.beats.length || frameCount(I.previewFile) !== total) return { why: 'the picture record does not match the preview' };
  let at = 0;
  const beats = [];
  for (const [i, b] of p.beats.entries()) {
    if (Math.abs(I.beats[i].start * p.fps - at) > 0.1) return { why: 'the picture record does not match the cut list' };
    const end = at + b.frames;
    beats.push({
      frames: b.frames, from: i === 0 ? 0 : (at - 0.5) / p.fps, to: i === p.beats.length - 1 ? null : (end - 0.5) / p.fps,
      // titles of windows are looked for in footage only, so the beat's type is part of what a scan of it means
      key: b.picture ? sha(JSON.stringify([b.picture, b.frames, I.beats[i].type === 'footage'])) : null,
    });
    at = end;
  }
  return { beats };
}

// the normal pass's rule for a kind it also finds, so the final scan does not say the same thing twice on a beat
const NORMAL_RULE = { 'home path': ['privacy-account', 'privacy-path'], 'temp path': ['privacy-path', 'privacy-text'], 'leak word': ['privacy-leak'] };

/**
 * The final leak scan (--final): every frame the picture changes in, read once, for what must never reach the upload. Titles
 * of app windows are looked for in footage beats only. Flags are added to the run, existing are the flags it already has.
 * readText(items) is the gate's OCR. Returns { frames, sec, beatsRead, beatsReused, why } (why: the reason every beat was
 * read, or null), or null when there is no preview.
 */
export async function finalLeakScan(I, flag, existing, readText) {
  const { beats, config, previewFile } = I;
  if (!fs.existsSync(previewFile)) return null;
  const scan = leakScanSetup(config, I.root);
  const fin = scan.final;
  const t0 = Date.now();
  const stat = () => { const s = fs.statSync(previewFile); return `${s.size}:${s.mtimeMs}:${s.ino}`; };
  const before = stat();
  const pics = beatPictures(I);
  const key = scanKey(config, scan, I.th.pixels);
  const file = recordPath(I.dir, I.cutBase);
  const old = readRecord(file);
  const why = pics.why ?? (I.opts.fullScan ? 'a full scan was asked for' : scan.unreadable ? 'the leak-words file could not be read' : !key ? 'the scan settings could not be read' : !old ? 'no clean scan yet' : old.key !== key ? 'the leak words, the settings or the OCR changed' : null);
  const reused = why ? [] : pics.beats.map((p, i) => i).filter((i) => pics.beats[i].key && Object.hasOwn(old.clean, pics.beats[i].key));
  const skip = new Set(reused);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-leaks-'));
  try {
    const frames = [];
    if (pics.beats) {
      // each beat on its own, so its first frame is always read and the frames read do not depend on the beat before it
      pics.beats.forEach((p, i) => {
        if (!skip.has(i)) for (const f of leakFrames(previewFile, path.join(tmp, String(i)), fin.fps ?? 'all', p)) frames.push({ ...f, b: beats[i] });
      });
    } else {
      const beatAt = (t) => beats.find((b) => t >= b.start - 1e-6 && t < b.end - 1e-6) ?? beats[beats.length - 1];
      for (const f of leakFrames(previewFile, tmp, fin.fps ?? 'all')) frames.push({ ...f, b: beatAt(f.t) });
    }
    const lines = await readText(frames.map((f) => ({ file: f.file })));
    const perBeat = new Map();
    for (const f of frames) {
      const text = lines.get(f.file) ?? null;
      const failed = text === null || failedRead(text);
      const hits = failed ? [] : scanLines(px.pictureLines(text, I.th.pixels), { ...scan, titles: f.b.type === 'footage' });
      if (!perBeat.has(f.b)) perBeat.set(f.b, []);
      perBeat.get(f.b).push({ t: f.t, hits, failed });
    }
    const dirty = new Set();
    for (const [b, list] of perBeat) {
      const unread = list.filter((f) => f.failed);
      if (unread.length) flag(b, FINAL_RULE, 'error', `${unread.length} frame${unread.length === 1 ? '' : 's'} could not be read by the OCR, the first at ${unread[0].t.toFixed(2)} s into the preview (final scan of ${frames.length} frames)`, unread[0].t);
      if (unread.length || list.some((f) => f.hits.length)) dirty.add(b);
      for (const run of mergeRuns(list, fin.gapSec ?? 0.25)) {
        if (existing.some((e) => e.beat === b.n && (NORMAL_RULE[run.kind] ?? []).includes(e.rule))) continue;
        flag(b, run.rule, 'error', `${run.where}, ${run.frames} frame${run.frames === 1 ? '' : 's'} from ${run.from.toFixed(2)} to ${run.to.toFixed(2)} s into the preview (final scan of ${frames.length} frames)`, run.from);
      }
    }
    // the record: last, whole, and only when the preview is still the file that was read
    if (pics.beats && key && !I.opts.noState && stat() === before) {
      const clean = old?.key === key ? { ...old.clean } : {};
      const at = new Date().toISOString();
      const bad = [];
      pics.beats.forEach((p, i) => {
        if (!p.key || skip.has(i)) return;
        const b = beats[i];
        const isClean = perBeat.get(b)?.length > 0 && !dirty.has(b) && !existing.some((e) => e.beat === b.n && String(e.rule).startsWith('privacy'));
        if (isClean) clean[p.key] = { frames: p.frames, at };
        else bad.push(p.key);
      });
      for (const k of bad) delete clean[k];
      fs.mkdirSync(I.dir, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: VERSION, key, clean }) + '\n');
      fs.renameSync(`${file}.tmp`, file);
    }
    return { frames: frames.length, sec: +((Date.now() - t0) / 1000).toFixed(1), beatsRead: beats.length - reused.length, beatsReused: reused.length, why };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
