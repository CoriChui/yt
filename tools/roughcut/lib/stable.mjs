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

/**
 * A hard link to `file` named <base>-<hash of its content>.<ext> next to it (a copy when linking
 * fails), and the older <base>-<hash8>.<ext> links removed. `hash` can be given when the content
 * hash is already known (any string that changes with the content).
 */
export function contentName(file, hash = null) {
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  const dir = path.dirname(file);
  const out = path.join(dir, `${base}-${hash ? hex8(hash) : fileHash8(file)}${ext}`);
  if (!fs.existsSync(out)) {
    try {
      fs.linkSync(file, out);
    } catch {
      fs.copyFileSync(file, out);
    }
  }
  const mine = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[0-9a-f]{8}${ext.replace('.', '\\.')}$`);
  for (const f of fs.readdirSync(dir)) if (mine.test(f) && path.join(dir, f) !== out) fs.rmSync(path.join(dir, f), { force: true });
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
