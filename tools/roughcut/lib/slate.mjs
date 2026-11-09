// Placeholder slates: a dark card with the beat's scene and label, rendered by ffmpeg, so a missing
// shot is a real clip in the timeline (Resolve drops empty gaps at the end of an imported timeline).
// Named by a hash of what they show, so a rerun reuses them.

import crypto from 'node:crypto';
import path from 'node:path';

/** The lines a slate shows. */
export function slateText(beat) {
  return [`PLACEHOLDER  ${beat.scene}`.trim(), beat.label, beat.note].filter(Boolean).join('\n');
}

export function slateFile(dir, beat, cut) {
  const key = JSON.stringify([slateText(beat), beat.durSec, cut.fps, cut.width, cut.height]);
  return path.join(dir, `slate-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}.mp4`);
}

/** ffmpeg arguments for one slate. One drawtext per line, each reading its own file (newlines in a
 * single drawtext render as boxes, and ':' in text needs no escaping this way). */
// font, ink and paper come from config "look" (slateFont, slateInk, slatePaper).
export function slateArgs({ textFiles, out, durSec, fps, width, height, font, ink, paper }) {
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
    '-f', 'lavfi', '-i', `color=c=${paper}:s=${width}x${height}:r=${fps}:d=${durSec}`,
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${durSec}`,
    '-vf', draws.join(','),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', out,
  ];
}
