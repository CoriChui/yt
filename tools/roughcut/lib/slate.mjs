// Placeholder slates: a dark card with the beat's scene and label, rendered by ffmpeg, so a missing
// shot is a real clip in the timeline (Resolve drops empty gaps at the end of an imported timeline).
// Named by a hash of what they show, so a rerun reuses them.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { backdropArgs, backdropOf } from '../../motion/lib/backdrop.mjs';
import { capThreads } from '../../core/lib/ffthreads.mjs';

/** The lines a slate shows. */
export function slateText(beat) {
  return [`PLACEHOLDER  ${beat.scene}`.trim(), beat.label, beat.note].filter(Boolean).join('\n');
}

export function slateFile(dir, beat, cut, backdrop = null) {
  // the backdrop (config look.motion.backdrop) is part of the name, so a new backdrop makes new slates
  const key = JSON.stringify([slateText(beat), beat.durSec, cut.fps, cut.width, cut.height, ...(backdrop ? [backdropOf(backdrop).centre, backdropOf(backdrop).edge, backdropOf(backdrop).vignette, backdropOf(backdrop).cy] : [])]);
  return path.join(dir, `slate-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}.mp4`);
}

/** The one backdrop as a png of the cut's size, made once (a slate is a still, so one geq frame is enough). Returns its path. */
export function backdropFile(dir, backdrop, width, height) {
  const b = backdropOf(backdrop);
  const file = path.join(dir, `backdrop-${crypto.createHash('sha256').update(JSON.stringify([b.centre, b.edge, b.vignette, b.cy, width, height])).digest('hex').slice(0, 10)}.png`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    const r = spawnSync('ffmpeg', capThreads(backdropArgs(b, width, height, file)), { encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error(`ffmpeg could not render the backdrop: ${(r.stderr || String(r.error)).trim()}`);
  }
  return file;
}

/** ffmpeg arguments for one slate. One drawtext per line, each reading its own file (newlines in a
 * single drawtext render as boxes, and ':' in text needs no escaping this way). */
// font, ink and paper come from config "look" (slateFont, slateInk, slatePaper).
// image: the backdrop png (backdropFile); without it the slate is a flat `paper` colour.
export function slateArgs({ textFiles, out, durSec, fps, width, height, font, ink, paper, image = null }) {
  const size = Math.round(height / 22);
  const step = Math.round(size * 1.6);
  const top = Math.round(height / 2 - (step * textFiles.length) / 2);
  const draws = textFiles.map((file, i) =>
    [
      `drawtext=fontfile=${font}`,
      `textfile=${file}`,
      `fontcolor=${ink}`,
      `fontsize=${size}`,
      'x=(w-text_w)/2',
      `y=${top + i * step}`,
    ].join(':'),
  );
  return [
    '-v', 'error', '-y',
    ...(image ? ['-loop', '1', '-framerate', String(fps), '-t', String(durSec), '-i', image] : ['-f', 'lavfi', '-i', `color=c=${paper}:s=${width}x${height}:r=${fps}:d=${durSec}`]),
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${durSec}`,
    '-vf', draws.join(','),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', out,
  ];
}
