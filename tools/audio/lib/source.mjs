// Which recording a words file was heard from. yt audio transcribe writes a note next to the words file
// (<name>.words.source.json: the recording's path, size, modification time and a hash of its bytes), and
// yt audio retime copies it into retime.json with a hash of the words file. A re-take, or words heard
// again without a retime, would otherwise cut the new voice at the old take's times.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** sha256 of a file's bytes, read in chunks (recordings are large). */
export function sha256File(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

/** { path, size, mtimeMs, sha256 } of a recording. */
export function recordingIdentity(file) {
  const p = path.resolve(file);
  const s = fs.statSync(p);
  return { path: p, size: s.size, mtimeMs: s.mtimeMs, sha256: sha256File(p) };
}

/** The note next to a words file: take1.words.json -> take1.words.source.json. */
export const sourceFile = (wordsFile) => wordsFile.replace(/(\.json)?$/i, '.source.json');

/** Writes the note of the recording a words file was heard from. Returns its path. */
export function writeSource(wordsFile, recording) {
  const f = sourceFile(wordsFile);
  fs.writeFileSync(f, `${JSON.stringify({ recording: recordingIdentity(recording) }, null, 1)}\n`);
  return f;
}

/** The recording identity a words file notes, or null when there is no readable note. */
export function readSource(wordsFile) {
  try {
    const r = JSON.parse(fs.readFileSync(sourceFile(wordsFile), 'utf8'))?.recording;
    return r && typeof r.sha256 === 'string' && Number.isFinite(r.size) ? r : null;
  } catch {
    return null;
  }
}

/** True when file holds the recording an identity names: the same size and bytes (path and time may move). */
export function isRecording(identity, file) {
  if (!identity || !file || !fs.existsSync(file)) return false;
  const s = fs.statSync(file);
  if (s.size !== identity.size) return false;
  if (path.resolve(file) === identity.path && s.mtimeMs === identity.mtimeMs) return true;
  return sha256File(file) === identity.sha256;
}
