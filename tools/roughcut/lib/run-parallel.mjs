// Runs several commands at once from a synchronous caller: a node child starts them, `limit` at a time, and waits.
// libass draws one frame at a time on one core, so the chunks of a caption overlay encode side by side.
// Used as a module (runParallel) and as the child itself (node run-parallel.mjs jobs.json limit).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);

/** Runs jobs [{ cmd, args }] with at most `limit` at a time. Returns [{ status, stderr }] in job order. */
export function runParallel(jobs, limit = 4) {
  if (!jobs.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-par-'));
  const file = path.join(dir, 'jobs.json');
  fs.writeFileSync(file, JSON.stringify(jobs));
  const r = spawnSync(process.execPath, [self, file, String(limit)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let res;
  try { res = JSON.parse(r.stdout); } catch { res = jobs.map(() => ({ status: 1, stderr: r.stderr || 'the parallel runner failed' })); }
  fs.rmSync(dir, { recursive: true, force: true });
  return res;
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const limit = Math.max(1, Number(process.argv[3]) || 4);
  const results = new Array(jobs.length);
  let next = 0;
  let running = 0;
  const pump = () => {
    while (running < limit && next < jobs.length) {
      const i = next++;
      running++;
      const c = spawn(jobs[i].cmd, jobs[i].args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      c.stderr.on('data', (d) => { err += d; });
      const done = (status) => { results[i] = { status, stderr: err.slice(-2000) }; running--; if (next >= jobs.length && !running) process.stdout.write(JSON.stringify(results)); else pump(); };
      c.on('error', (e) => { err += String(e); done(1); });
      c.on('close', (code) => done(code ?? 1));
    }
  };
  pump();
}
