// For tests: runs `ffmpeg -v error -y <args>`. A render made only from ffmpeg's own sources (every input is
// -f lavfi, no other path in the arguments) is the same every time, so it is rendered once and cloned after that.
// The cache sits in the temp folder, which npm test gives each run and removes at the end.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let version = null;
const ffmpegVersion = () => (version ??= spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).stdout?.split('\n')[0] ?? '');

/** The cache key for a render, or null when it can't be cached (a file input, a path in a filter, no file out). */
export function cacheKey(args, ffVersion) {
  const out = args.at(-1);
  if (!out || out === '-' || !path.extname(out)) return null;
  const rest = args.slice(0, -1);
  for (let i = 0; i < rest.length; i++) if (rest[i] === '-i' && rest[i - 1] !== 'lavfi') return null;
  if (rest.some((a) => a.includes('/'))) return null;
  return crypto.createHash('sha1').update(JSON.stringify([ffVersion, rest, path.extname(out)])).digest('hex') + path.extname(out);
}

function render(args) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr || r.error?.message}`);
}

/** Renders `args` (the last one is the output file), from the cache when it can. Throws with ffmpeg's message on a failure. */
export function ffFixture(args, { cacheDir = path.join(os.tmpdir(), 'yt-test-media') } = {}) {
  const key = cacheKey(args, ffmpegVersion());
  if (!key) return render(args);
  const out = args.at(-1);
  const cached = path.join(cacheDir, key);
  if (!fs.existsSync(cached)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const part = `${cached}.${process.pid}.${crypto.randomBytes(4).toString('hex')}${path.extname(out)}`;
    render([...args.slice(0, -1), part]);
    fs.renameSync(part, cached); // whole files only: test files run side by side
  }
  fs.rmSync(out, { force: true });
  fs.copyFileSync(cached, out, fs.constants.COPYFILE_FICLONE);
  const now = new Date();
  fs.utimesSync(out, now, now); // a clone keeps the cache's time; tests compare file times as if just rendered
}
