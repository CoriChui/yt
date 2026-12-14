// Camera cuts inside a source recording, found by ffmpeg scene detection on a small copy of the window.
// A follow camera in the game footage jumps to another view mid-take; a beat whose window holds such a jump plays
// two or three short shots (qa-inner-cut.mjs). Times are recording seconds.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

import { DEFAULT_QA } from './qa-config.mjs';

/** pts_time of every frame the showinfo filter printed (relative to the window start). */
export function parseSceneTimes(text) {
  return [...String(text ?? '').matchAll(/pts_time:\s*(-?[\d.]+)/g)].map((m) => +m[1]).filter(Number.isFinite);
}

/** Cut times in [from, to] of a file, in recording seconds, rounded to the frame. th: { sceneLevel, w }. */
export function sceneCuts(file, from, to, th = DEFAULT_QA.innerCut) {
  const level = th.sceneLevel ?? DEFAULT_QA.innerCut.sceneLevel;
  const w = th.w ?? DEFAULT_QA.innerCut.w;
  if (!file || !fs.existsSync(file) || !(to > from)) return [];
  const args = ['-hide_banner', '-v', 'info', '-ss', String(Math.max(0, from)), '-t', String(to - from), '-i', file, '-an', '-vf', `scale=${w}:-2,select='gt(scene,${level})',showinfo`, '-f', 'null', '-'];
  const r = process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }) : spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  return parseSceneTimes(r.stderr).map((t) => +(from + t).toFixed(3));
}
