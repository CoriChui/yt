// The Resolve export plays colour-matched copies of raw recordings. Raw recorder footage is yuvj420p, full range, tagged
// bt470bg; a designed render is yuv420p, tv range, bt709 (owner, 2026-12-14, C300: some shots look brighter). The preview
// converts its parts already (qa-colour.mjs); the FCPXML pointed at the raw files, so Resolve showed the two kinds apart.
// A source that is not yuv420p/tv/bt709 gets a normalised copy under <out>/colour/, named after the source and a hash of its
// path, size and modification time, so it is made once. The raw file is never touched. Audio is copied as it is.
// A recording is hours long and the cut uses minutes of it, so the build copies only the windows the beats use
// (windowBeats): each used range plus 2 s on each side, merged when they overlap or sit within 5 s, in whole seconds.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { withHeavy } from '../../core/lib/heavy-lock.mjs';
import { COLOUR_ENC, COLOUR_FILTER, isPreviewColour, probeTags } from './qa-colour.mjs';

const hex8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

const HANDLE_SEC = 2;
const MERGE_GAP_SEC = 5;

/** The copy's path for a source, or for one window `{ start, end }` of it (not made here). */
export function colourCopyPath(file, dir, win) {
  const st = fs.statSync(file);
  const span = win ? `|${win.start}|${win.end}` : '';
  return path.join(dir, `${path.basename(file, path.extname(file))}-bt709-${hex8(`${path.resolve(file)}|${st.size}|${st.mtimeMs}${span}`)}.mp4`);
}

/** The windows to copy for used ranges `[from, to]` in seconds: 2 s handles, merged when they overlap or sit within 5 s, whole seconds. */
export function mergeWindows(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const w = { start: Math.max(0, Math.floor(a - HANDLE_SEC)), end: Math.ceil(b + HANDLE_SEC) };
    const last = out[out.length - 1];
    if (last && w.start - last.end <= MERGE_GAP_SEC) last.end = Math.max(last.end, w.end);
    else out.push(w);
  }
  return out;
}

/** True when the tags say it is not yuv420p/tv/bt709. A tag the file leaves unset (a clip the build made, a test clip) is not a difference. */
export function needsCopy(t) {
  if (!t || isPreviewColour(t)) return false;
  const set = (v) => v && v !== 'unknown' && v !== 'unspecified';
  return t.pix_fmt !== 'yuv420p' || (set(t.color_range) && t.color_range !== 'tv') || (set(t.color_space) && t.color_space !== 'bt709');
}

/** Returns `file` when it is already yuv420p/tv/bt709 (or leaves the tags unset), else the normalised copy in `dir` (made now when missing). With `win` the copy holds only that window. */
export function colourCopy(file, dir, { log = (m) => process.stderr.write(`${m}\n`), win } = {}) {
  const tags = probeTags(file);
  if (!needsCopy(tags)) return file;
  const out = colourCopyPath(file, dir, win);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(dir, { recursive: true });
  const part = out.replace(/\.mp4$/, '.part.mp4');
  const span = win ? ` ${win.start}-${win.end} s` : '';
  const trim = win ? ['-ss', String(win.start)] : [];
  const length = win ? ['-t', String(win.end - win.start)] : [];
  log(`colour copy of ${path.basename(file)}${span} (${tags.pix_fmt}/${tags.color_range}/${tags.color_space} to yuv420p/tv/bt709)`);
  const r = withHeavy(`a colour copy of ${path.basename(file)}${span}`, () => spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', '-v', 'error', '-y', '-threads', '8', ...trim, '-i', file, ...length, '-map', '0:v:0', '-map', '0:a?', '-vf', COLOUR_FILTER, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', ...COLOUR_ENC, '-c:a', 'copy', '-movflags', '+faststart', part], { encoding: 'utf8' }));
  if (r.status !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error(`ffmpeg (colour copy of ${file}): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  }
  fs.renameSync(part, out);
  return out;
}

/**
 * The beats' clips played from window copies. `beats` and `media` (key to file) go in; the same come out, with each clip beat
 * pointing at the key of its window copy (`<key>~w<n>`) and its in-point shifted by the window start. A source that needs no
 * copy stays as it is.
 */
export function windowBeats(beats, media, dir, opts = {}) {
  const out = { ...media };
  const found = {};
  for (const b of beats) if (b.kind === 'clip') (found[b.src] ??= []).push([b.inSec, b.inSec + b.durSec]);
  const wins = {};
  for (const [key, ranges] of Object.entries(found)) {
    if (!needsCopy(probeTags(media[key]))) continue;
    wins[key] = mergeWindows(ranges).map((win, n) => {
      const copy = colourCopy(media[key], dir, { ...opts, win });
      out[`${key}~w${n}`] = copy;
      return { ...win, key: `${key}~w${n}` };
    });
  }
  const placed = beats.map((b) => {
    const win = b.kind === 'clip' && wins[b.src]?.find((w) => b.inSec + b.durSec <= w.end && b.inSec >= w.start);
    return win ? { ...b, src: win.key, inSec: b.inSec - win.start } : b;
  });
  return { beats: placed, media: out };
}
