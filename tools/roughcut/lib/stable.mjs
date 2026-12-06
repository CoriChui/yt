// Generated media that Resolve imports must change name when its content changes: Resolve's media
// pool reuses a clip it already holds under the same file name, so a rebuilt bed or overlay with the
// old name would still play the old audio. And a beat that is muted gets a copy of its clip with no
// audio stream at all, because Resolve ignores a -96 dB volume on an imported clip.

import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const hex8 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

/** sha1 of a file's bytes, first 8 hex digits (streamed in chunks, files can be large) */
export function fileHash8(file) {
  const h = crypto.createHash('sha1');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex').slice(0, 8);
}

const p2 = (n) => String(n).padStart(2, '0');

/**
 * The folder one build puts its linked clips in: <dir>/clips-<MMDD-HHMM>, stamped like the timeline name.
 * A later build with other content gets another folder (or another hashed name), so a timeline already in
 * Resolve never loses a file it points at.
 */
export function buildClipDir(dir, now = new Date()) {
  return path.join(dir, `clips-${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`);
}

/**
 * A hard link to `file` named <base>-<hash of its content>.<ext> (a copy when linking fails), next to it or, with
 * `into`, in that folder (made if missing). Older <base>-<hash8>.<ext> files are never removed: an older timeline
 * in Resolve may point at them. `hash` can be given when the content hash is already known (any string that
 * changes with the content).
 */
export function contentName(file, hash = null, { into = null } = {}) {
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  const dir = into ?? path.dirname(file);
  const out = path.join(dir, `${base}-${hash ? hex8(hash) : fileHash8(file)}${ext}`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.linkSync(file, out);
    } catch {
      fs.copyFileSync(file, out);
    }
  }
  return out;
}

/**
 * A copy of `file` with the audio stream dropped (video stream copied, not re-encoded), in `dir`,
 * named after the source and a hash of its path, size and modification time so it is made once.
 */
export function silentCopy(file, dir) {
  const st = fs.statSync(file);
  const ext = path.extname(file);
  const out = path.join(dir, `${path.basename(file, ext)}-nosound-${hex8(`${file}|${st.size}|${st.mtimeMs}`)}${ext}`);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(dir, { recursive: true });
  const part = out.replace(new RegExp(`${ext.replace('.', '\\.')}$`), `.part${ext}`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-an', '-c:v', 'copy', '-map', '0:v', part], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (silent copy of ${file}): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(part, out);
  return out;
}
