// Temporary captions for the timeline: the voiceover script (an .srt, config captions.srt) drawn onto a transparent video as long as the timeline, so it sits on its own
// track above the picture and lines up to the frame. Resolve's subtitle import can't be placed
// from a script (it lands after the last clip), so the captions travel as a picture instead.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { capThreads } from '../../core/lib/ffthreads.mjs';

// look: config "captions" { width, height, fps, style }. style is a libass force_style string; libass
// sizes are in a 288-line space (13 is about 49 px on 1080), with a box behind the text for reading
// over footage.

/** ffmpeg filter path escaping for the subtitles filter (':' and '\' and quotes are special). */
const filterPath = (p) => p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");

/** ffmpeg arguments: a transparent ProRes 4444 video of sec seconds with the captions burned in. */
export function captionArgs(srt, out, sec, look) {
  return [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=black@0.0:s=${look.width}x${look.height}:r=${look.fps}:d=${sec.toFixed(3)},format=yuva444p`,
    '-vf', `subtitles='${filterPath(srt)}':force_style='${look.style}':alpha=1`,
    '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le',
    out,
  ];
}

/** The cache key: the captions' text and timing, the length and the look. */
export function captionKey(srtText, sec, look) {
  return crypto.createHash('sha256').update(`${look.style}|${look.width}x${look.height}@${look.fps}|${sec.toFixed(3)}|${srtText}`).digest('hex').slice(0, 16);
}

/**
 * Renders (or reuses) the caption overlay for srt as out (default: next to it, <name>-overlay.mov).
 * Returns { file, sec, width, height, fps, fresh }.
 */
export function captionOverlay(srt, sec, look, out = srt.replace(/\.srt$/i, '') + '-overlay.mov') {
  const key = captionKey(fs.readFileSync(srt, 'utf8'), sec, look);
  const keyFile = `${out}.key`;
  const info = { file: out, sec, width: look.width, height: look.height, fps: look.fps };
  if (fs.existsSync(out) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === key) return { ...info, fresh: false };
  const part = out.replace(/\.mov$/, '.part.mov');
  fs.mkdirSync(path.dirname(out), { recursive: true }); // a video with no output yet has no folder for it
  const r = spawnSync('ffmpeg', capThreads(captionArgs(srt, part, sec, look)), { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (captions): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(part, out);
  fs.writeFileSync(keyFile, key);
  return { ...info, fresh: true };
}
