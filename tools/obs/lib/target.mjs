// A window capture pointed at a process's window (yt obs window --pid / --self) is remembered in
// <video output>/state/window-targets.json, so the watchdog and yt rec check can repoint it later by the
// same process instead of by a title pattern (an agent's own window title keeps changing).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { pickByPid, windowsOf } from './pidwindow.mjs';

export function readTargets(file) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  } catch {
    return {};
  }
}

/** Remembers { pid, id, title? } for a scene. `title` is kept only when the caller narrowed by it. */
export function saveTarget(file, scene, target) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...readTargets(file), [scene]: target }, null, 2)}\n`);
}

/** Forgets a scene's target (a name-pattern repoint takes the scene back). */
export function dropTarget(file, scene) {
  const all = readTargets(file);
  if (!(scene in all)) return;
  delete all[scene];
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

/**
 * The window id for a remembered target now: the same window if its process still owns it, else the
 * one window the process has left (narrowed by the remembered title part). Throws with why when none.
 * list: the CGWindowList rows.
 */
export function targetWindow(target, list) {
  if (windowsOf(list, target.pid).some((w) => w.id === target.id)) return target.id;
  const hit = pickByPid(list, target.pid, target.title);
  if (hit.error) throw new Error(`the window of process ${target.pid} is gone: ${hit.error}`);
  return hit.id;
}
