// Which picture each beat of a preview shows, so the final leak scan (lib/qa-final-scan.mjs) can tell a beat it read
// before from a changed one. yt cut preview hashes every frame of a beat before the burned-in label (the label holds
// the beat's time, so it changes whenever an earlier beat does) and before the encode. The id comes from the finished
// frames, so it covers whatever made them: the recording, in and out, zoom, overlays, patches, a shot's render, size, fps.
//
//   parts/<key>.picture.json    the id of one part, beside the part
//   <preview>.pictures.json     the ids of a preview's beats, and the hash of the mp4 they belong to
//
// Anything missing, half written or not matching gives null, and a beat with no id is always read.
import crypto from 'node:crypto';
import fs from 'node:fs';

const FORMAT = 1;
const HEX = /^[0-9a-f]{64}$/;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** sha256 of a file, read in pieces (a preview is hundreds of MB). */
export function fileSha(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

export const hashFile = (part) => part.replace(/\.mov$/, '.frames');
export const partPicturePath = (part) => part.replace(/\.mov$/, '.picture.json');
export const picturesPath = (dest) => `${dest}.pictures.json`;

/** The first output of a part's encode: one hash per finished frame of the graph's [pic]. */
export const pictureOutput = (part) => ['-map', '[pic]', '-fps_mode', 'passthrough', '-f', 'framehash', '-hash', 'murmur3', '-y', hashFile(part)];

/**
 * The picture id of a framehash file, or null unless it holds exactly `frames` frames. `after` is what is done to the frames
 * after the hash (the label's filter with its digits masked, the encoder's settings): other settings are another picture.
 */
export function pictureId(text, frames, after) {
  const lines = String(text).split('\n').filter(Boolean);
  const data = lines.filter((l) => !l.startsWith('#'));
  if (!frames || data.length !== frames) return null;
  const head = lines.filter((l) => l.startsWith('#') && !/^#software/i.test(l));
  return sha(JSON.stringify([FORMAT, head, data, after]));
}

/** Before an encode: no id of an earlier part under this name may survive it. */
export function dropPartPicture(part) {
  for (const f of [hashFile(part), partPicturePath(part)]) fs.rmSync(f, { force: true });
}

/** After an encode: the hash file becomes the part's id. */
export function savePartPicture(part, frames, after) {
  const f = hashFile(part);
  if (!fs.existsSync(f)) return;
  const id = pictureId(fs.readFileSync(f, 'utf8'), frames, after);
  fs.rmSync(f, { force: true });
  if (id && fs.existsSync(part)) fs.writeFileSync(partPicturePath(part), JSON.stringify({ frames, id, size: fs.statSync(part).size }) + '\n');
}

/** A part's id, or null when it has none or is not the file the id was written for. */
export function partPicture(part, frames) {
  try {
    const p = JSON.parse(fs.readFileSync(partPicturePath(part), 'utf8'));
    return p.frames === frames && HEX.test(p.id) && p.size === fs.statSync(part).size ? p.id : null;
  } catch {
    return null;
  }
}

/** Writes the ids of a finished preview: beats [{ frames, picture }], with the hash of the mp4 itself. */
export function writePictures(dest, beats, { fps }) {
  if (!fs.existsSync(dest)) return;
  fs.writeFileSync(picturesPath(dest), JSON.stringify({ version: FORMAT, file: fileSha(dest), fps, beats }) + '\n');
}

/** A preview's ids ({ fps, beats }), or null when there are none, or they were written for another file. */
export function readPictures(dest) {
  try {
    const p = JSON.parse(fs.readFileSync(picturesPath(dest), 'utf8'));
    if (p.version !== FORMAT || !Array.isArray(p.beats) || !(p.fps > 0)) return null;
    if (!p.beats.every((b) => Number.isInteger(b.frames) && b.frames > 0 && (b.picture === null || HEX.test(b.picture)))) return null;
    return p.file === fileSha(dest) ? { fps: p.fps, beats: p.beats } : null;
  } catch {
    return null;
  }
}
