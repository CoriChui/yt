// frozen-tail: a footage beat whose window runs past the last frame where its source picture still moves. The source clip
// stops changing (the game paused, the camera froze, the recording ended) and the beat keeps playing the held last frame.
// Owner, 2026-12-15 (C443, C436, C447): "shot freeze here" at 9:40.8, source motion ends 2.97 s into a 3.8 s beat.
// frozen-frame (lib/qa-frozen.mjs) reads the preview and misses a tail under its warn length; this one reads the source
// before any preview exists. Pure verdict here; the ffmpeg scan (mpdecimate) is movingEnd(), cached by movingReader().
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DEFAULT_QA } from './qa-config.mjs';
import { recordingOf } from './qa-jerk.mjs';
import { fmtTimeline } from './timeline.mjs';

/** The last time (seconds into the window from..to of file) at which the picture still changes, or null when it cannot be read. */
export function movingEnd(file, from, to, th = DEFAULT_QA.movingTail) {
  if (!file || !fs.existsSync(file) || !(to > from)) return null;
  const vf = `scale=${th.w}:-2,mpdecimate=hi=${th.hi}:lo=${th.lo}:frac=${th.frac},showinfo`;
  const args = ['-hide_banner', '-v', 'info', '-ss', String(Math.max(0, from)), '-t', String(to - from), '-i', file, '-an', '-vf', vf, '-threads', '8', '-f', 'null', '-'];
  const r = process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }) : spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  return lastKeptTime(r.stderr);
}

/** The pts_time of the last frame in ffmpeg showinfo output (after mpdecimate only the changed frames are left), or null. */
export function lastKeptTime(stderr) {
  let last = null;
  for (const m of String(stderr ?? '').matchAll(/Parsed_showinfo[^\n]*pts_time:\s*([\d.]+)/g)) last = Number(m[1]);
  return last;
}

/**
 * beats: [{ n, kind, footage, src, inSec, durSec (source time), speed, start, held, quiet, hold, refrain }]
 * moving: (beat) => seconds of the window (source time, from its in point) at which the picture last changed, or null (unknown).
 * Returns [{ beat, rule: 'frozen-tail', severity, evidence, t }]. A draft build warns, a final one errors.
 * A beat with `held`, `quiet` or `hold` (a planned still) and a beat marked refrain are let through.
 */
export function checkFrozenTail(beats, moving, { final = false, fps = 30 } = {}, th = DEFAULT_QA.movingTail) {
  const T = { ...DEFAULT_QA.movingTail, ...(th ?? {}) };
  const out = [];
  for (const b of beats) {
    if (b.kind !== 'clip' || b.footage === false || !b.src || b.refrain || b.held || b.quiet || b.hold) continue;
    if (!Number.isFinite(b.inSec) || !(b.durSec > 0)) continue;
    const m = moving(b);
    if (m === null || m === undefined || !Number.isFinite(m)) continue;
    const speed = b.speed || 1;
    const alive = Math.min(b.durSec, m + 1 / fps) / speed;
    const play = b.durSec / speed;
    const tail = play - alive;
    if (tail <= T.maxHeldSec + 1e-9) continue;
    const at = Number.isFinite(b.start) ? ` (${fmtTimeline(b.start)})` : '';
    out.push({ beat: b.n, rule: 'frozen-tail', severity: final ? 'error' : 'warn', t: Number.isFinite(b.start) ? b.start + alive : undefined,
      evidence: `beat ${b.n}${at} runs ${play.toFixed(2)} s but its source stops moving ${alive.toFixed(2)} s in: the last ${tail.toFixed(2)} s is a held frame (limit ${T.maxHeldSec} s). Trim the beat to ${alive.toFixed(1)} s, start the window earlier, tag it held or quiet if the hold is planned, or waive it with the reason` });
  }
  return out;
}

/** A cached scan for qa.mjs: read(beat) over a beat's source window. cacheFile: json keyed by recording, size, mtime and window; read.save() writes it. */
export function movingReader({ media = {}, excerpts = {}, cacheFile, th = DEFAULT_QA.movingTail, scan = movingEnd }) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { cache = {}; }
  let dirty = false;
  const read = (b) => {
    const r = recordingOf(b.src, media, excerpts);
    if (!fs.existsSync(r.rec)) return null;
    const from = +(r.off + b.inSec).toFixed(3);
    const to = +(from + b.durSec).toFixed(3);
    const st = fs.statSync(r.rec);
    const key = `${r.rec}|${st.size}|${Math.round(st.mtimeMs)}|${from}|${to}|${th.w}|${th.hi}|${th.lo}|${th.frac}`;
    if (!(key in cache)) { cache[key] = scan(r.rec, from, to, th); dirty = true; }
    return cache[key];
  };
  read.save = () => { if (dirty && cacheFile) fs.writeFileSync(cacheFile, JSON.stringify(cache)); };
  return read;
}
