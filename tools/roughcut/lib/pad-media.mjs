// A clip 1 or 2 frames shorter than its beat: the FCPXML would ask for media past the end of the file (Resolve shows
// black) and yt cut timeline used to stop, often after the slow colour-copy work. Within PAD_MAX_FRAMES at the timeline
// rate the build plays a padded copy instead (last frame held, audio padded with silence, same size and pixel format,
// x264), made once under <output>/padded and never over the source. More than that still fails, and fails early.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { assetFrames, frames } from './fcpxml.mjs';

export const PAD_MAX_FRAMES = 2;

const hex8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

/**
 * What each clip beat asks of its file, in whole timeline frames, the way buildFcpxml counts it (start and duration floored,
 * the asset rounded). Returns { need: { key: frames }, over: [{ key, beat, frames, label }] } for the beats that run past.
 */
export function frameOverruns(cut, probes) {
  const need = {};
  const over = [];
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip') return;
    const p = probes[b.src];
    if (!p || !(p.durationSec > 0)) return;
    const want = frames(b.inSec ?? 0, cut.fps) + Math.max(1, frames(b.durSec, cut.fps));
    const extra = want - assetFrames(p.durationSec, cut.fps);
    if (extra > 0) {
      over.push({ key: b.src, beat: i, frames: extra, label: b.label ?? '' });
      need[b.src] = Math.max(need[b.src] ?? 0, want);
    }
  });
  return { need, over };
}

/** A padded copy of `file` that lasts `want` timeline frames at `fps`; made once, named after the source and the length. */
export function padMedia(file, { want, fps, dir }) {
  const st = fs.statSync(file);
  const ext = path.extname(file) || '.mp4';
  const out = path.join(dir, `${path.basename(file, path.extname(file))}-pad${want}f-${hex8(`${path.resolve(file)}|${st.size}|${st.mtimeMs}|${want}|${fps}`)}${ext}`);
  if (fs.existsSync(out)) return out;
  const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,pix_fmt,r_frame_rate', '-of', 'json', file], { encoding: 'utf8' });
  if (pr.status !== 0) throw new Error(`ffprobe failed on ${file}: ${(pr.stderr || '').trim()}`);
  const streams = JSON.parse(pr.stdout).streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video');
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const sec = want / fps;
  fs.mkdirSync(dir, { recursive: true });
  const part = path.join(dir, `.part-${process.pid}-${path.basename(out)}`);
  const args = ['-v', 'error', '-y', '-threads', '8', '-i', file,
    '-vf', 'tpad=stop_mode=clone:stop_duration=1', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12',
    ...(v?.pix_fmt ? ['-pix_fmt', v.pix_fmt] : []),
    ...(hasAudio ? ['-af', `apad=whole_dur=${sec.toFixed(6)}`, '-c:a', 'aac', '-b:a', '256k'] : ['-an']),
    '-t', sec.toFixed(6), '-f', ext === '.mov' ? 'mov' : 'mp4', part];
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (r.status !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error(`ffmpeg could not pad ${file}: ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join('\n')}`);
  }
  fs.renameSync(part, out);
  return out;
}

/**
 * Pads every file that falls 1 to PAD_MAX_FRAMES frames short (swapping it in cut.media and probes under the same key) and
 * leaves alone a file further past than that (the caller's overruns() check names it). Returns { cut, probes, notes }.
 * probe: (file) => probe result. pad: (file, opts) => padded file (injectable for tests).
 */
export function padShortClips(cut, probes, { dir, probe, pad = padMedia }) {
  const { need, over } = frameOverruns(cut, probes);
  if (!over.length) return { cut, probes, notes: [] };
  // a clip further past than that is left alone: overruns() in lib/cut.mjs names its beat on the timeline and stops the build
  const near = over.filter((o) => o.frames <= PAD_MAX_FRAMES);
  if (!near.length) return { cut, probes, notes: [] };
  const media = { ...cut.media };
  const nextProbes = { ...probes };
  const notes = [];
  for (const [key, want] of Object.entries(need)) {
    if (over.some((o) => o.key === key && o.frames > PAD_MAX_FRAMES)) continue;
    const short = near.filter((o) => o.key === key).reduce((m, o) => Math.max(m, o.frames), 0);
    media[key] = pad(cut.media[key], { want, fps: cut.fps, dir });
    nextProbes[key] = probe(media[key]);
    notes.push(`padded ${path.basename(cut.media[key])} by ${short} frame${short === 1 ? '' : 's'} (last frame held) so its beat does not run past the file: ${path.basename(media[key])}`);
  }
  return { cut: { ...cut, media }, probes: nextProbes, notes };
}
