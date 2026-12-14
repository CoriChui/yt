// The Resolve export plays colour-matched copies of raw recordings. Raw recorder footage is yuvj420p, full range, tagged
// bt470bg; a designed render is yuv420p, tv range, bt709 (owner, 2026-12-14, C300: some shots look brighter). The preview
// converts its parts already (qa-colour.mjs); the FCPXML pointed at the raw files, so Resolve showed the two kinds apart.
// A source that is not yuv420p/tv/bt709 gets a normalised copy under <out>/colour/, named after the source and a hash of its
// path, size and modification time, so it is made once. The raw file is never touched. Audio is copied as it is.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { withHeavy } from '../../core/lib/heavy-lock.mjs';
import { COLOUR_ENC, COLOUR_FILTER, isPreviewColour, probeTags } from './qa-colour.mjs';

const hex8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

/** The copy's path for a source (not made here). */
export function colourCopyPath(file, dir) {
  const st = fs.statSync(file);
  return path.join(dir, `${path.basename(file, path.extname(file))}-bt709-${hex8(`${path.resolve(file)}|${st.size}|${st.mtimeMs}`)}.mp4`);
}

/** True when the tags say it is not yuv420p/tv/bt709. A tag the file leaves unset (a clip the build made, a test clip) is not a difference. */
export function needsCopy(t) {
  if (!t || isPreviewColour(t)) return false;
  const set = (v) => v && v !== 'unknown' && v !== 'unspecified';
  return t.pix_fmt !== 'yuv420p' || (set(t.color_range) && t.color_range !== 'tv') || (set(t.color_space) && t.color_space !== 'bt709');
}

/** Returns `file` when it is already yuv420p/tv/bt709 (or leaves the tags unset), else the normalised copy in `dir` (made now when missing). */
export function colourCopy(file, dir, { log = (m) => process.stderr.write(`${m}\n`) } = {}) {
  const tags = probeTags(file);
  if (!needsCopy(tags)) return file;
  const out = colourCopyPath(file, dir);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(dir, { recursive: true });
  const part = out.replace(/\.mp4$/, '.part.mp4');
  log(`colour copy of ${path.basename(file)} (${tags.pix_fmt}/${tags.color_range}/${tags.color_space} to yuv420p/tv/bt709)`);
  const r = withHeavy(`a colour copy of ${path.basename(file)}`, () => spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', '-v', 'error', '-y', '-threads', '8', '-i', file, '-map', '0:v:0', '-map', '0:a?', '-vf', COLOUR_FILTER, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', ...COLOUR_ENC, '-c:a', 'copy', '-movflags', '+faststart', part], { encoding: 'utf8' }));
  if (r.status !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error(`ffmpeg (colour copy of ${file}): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  }
  fs.renameSync(part, out);
  return out;
}
