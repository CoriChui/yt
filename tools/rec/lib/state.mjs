// The files rec, marker and the watchdog keep in <video output>/state/. The guard hooks read
// recording.json too, so this module imports nothing beyond node:fs and node:path (hooks must be fast).
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

/** root is the video folder: a relative paths.output is read from there, as the hooks read it. */
export function statePaths(config, root) {
  const output = config.paths.output;
  const dir = join(root && !isAbsolute(output) ? resolve(root, output) : output, 'state');
  return {
    dir,
    recording: join(dir, 'recording.json'),
    log: join(dir, 'rec.log'),
    rate: join(dir, 'rec-rate.json'),
    watchPid: join(dir, 'watch.pid'),
    caffeinatePid: join(dir, 'caffeinate.pid'),
    tests: join(dir, 'rec-tests.jsonl'),
    markers: join(dir, 'markers.jsonl'),
    windowTargets: join(dir, 'window-targets.json'),
  };
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // it exists, it just isn't ours
  }
}

/**
 * { recording, stale, state }. A file whose watchdog pid is dead is stale (a crash left it), and does
 * not count. A file with no pid, or one that doesn't parse, still counts: the safe side for the guards.
 */
export function readRecording(dir, { alive = pidAlive } = {}) {
  const file = join(dir, 'recording.json');
  if (!existsSync(file)) return { recording: false, stale: false, state: null };
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { recording: true, stale: false, state: null };
  }
  if (Number.isInteger(state?.watchPid) && !alive(state.watchPid)) return { recording: false, stale: true, state };
  return { recording: true, stale: false, state };
}

export function writeRecording(dir, state) {
  mkdirSync(dir, { recursive: true });
  // written whole, then renamed: a reader never sees half a file
  writeFileSync(join(dir, 'recording.json.part'), JSON.stringify(state, null, 2) + '\n');
  renameSync(join(dir, 'recording.json.part'), join(dir, 'recording.json'));
}

export const clearRecording = (dir) => rmSync(join(dir, 'recording.json'), { force: true });

export function appendLog(dir, msg, now = () => new Date()) {
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'rec.log'), `${now().toISOString()} ${msg}\n`);
}

export function lastLogLines(dir, n) {
  const file = join(dir, 'rec.log');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).slice(-n);
}

/** The newest `yt rec test` result for a scene (names match without case), or null. */
export function lastShotTest(dir, scene) {
  const file = join(dir, 'rec-tests.jsonl');
  if (!existsSync(file)) return null;
  let last = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    try {
      const r = JSON.parse(line);
      if (String(r.scene).toLowerCase() === scene.toLowerCase()) last = r;
    } catch {}
  }
  return last;
}
