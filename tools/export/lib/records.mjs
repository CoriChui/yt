// The records behind yt export check. `yt cut timeline` writes <output>/build/last-timeline.json for the main cut (the
// timeline's name, its length in whole frames, each beat's place on it and the cut stamp). `yt export check` writes
// <output>/build/export-check.json (pass or fail, the file's path, size and mtime, the cut stamp), and `yt packaging check`
// reads it. The owner exports into export.dir (default <output>/export/).
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';

/** The folder the owner exports into: export.dir, relative to the video's output folder unless absolute. */
export const exportDir = (config) => path.resolve(config.paths.output, expandHome(config.export?.dir ?? 'export'));
export const lastTimelineFile = (config) => path.join(config.paths.output, 'build', 'last-timeline.json');
export const exportCheckFile = (config) => path.join(config.paths.output, 'build', 'export-check.json');

const round3 = (n) => Math.round(n * 1000) / 1000;

/** The record of a built timeline. beatFrames: each beat's length in whole frames, as the timeline lays them. */
export function timelineRecord({ timelineName, fps, beatFrames, labels = [], cutHash, list, now = new Date() }) {
  let at = 0;
  const beats = beatFrames.map((f, i) => {
    const b = { n: i + 1, label: labels[i] ?? '', start: round3(at / fps), end: round3((at + f) / fps) };
    at += f;
    return b;
  });
  return { timelineName, fps, frames: at, totalSec: round3(at / fps), beats, cutHash, list, builtAt: now.toISOString() };
}

/** A JSON record, or null when the file is missing. An unreadable one is a plain Error naming the file. */
export function readRecord(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`could not read ${file}: ${e.message}`);
  }
}

export function writeRecord(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}
