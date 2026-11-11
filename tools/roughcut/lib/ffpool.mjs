// ffmpeg runs for qa, at most FF_JOBS at once across the whole process. Each call gives what spawnSync gives
// ({ status, stdout, error }) with the same arguments, so a check reads the same bytes; only the waiting changes.

import { spawn } from 'node:child_process';

export const FF_JOBS = 8;
const DEFAULT_MAX_BUFFER = 1024 * 1024; // spawnSync's default

let active = 0;
const waiting = [];

function next() {
  while (active < FF_JOBS && waiting.length) {
    active++;
    waiting.shift()();
  }
}

/** Runs `cmd args` when a slot is free: { status, stdout, stderr, error }. stdout is cut at maxBuffer (the process is stopped there), as spawnSync does. */
export function runPooled(cmd, args, { maxBuffer = DEFAULT_MAX_BUFFER } = {}) {
  return new Promise((resolve) => {
    waiting.push(() => {
      const chunks = [];
      let size = 0;
      let over = false;
      let error = null;
      const err = [];
      const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      p.stderr.on('data', (d) => err.push(d));
      p.stdout.on('data', (d) => {
        if (over) return;
        if (size + d.length > maxBuffer) {
          chunks.push(d.subarray(0, maxBuffer - size));
          size = maxBuffer;
          over = true;
          error = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ENOBUFS' });
          p.kill();
          return;
        }
        chunks.push(d);
        size += d.length;
      });
      const done = (status) => {
        active--;
        next();
        resolve({ status, stdout: Buffer.concat(chunks, size), stderr: Buffer.concat(err).toString('utf8'), error });
      };
      p.on('error', (e) => {
        error = e;
        done(null);
      });
      p.on('close', (code) => {
        if (error && error.code !== 'ENOBUFS') return; // already resolved by 'error'
        done(over ? null : code);
      });
    });
    next();
  });
}

/** ffmpeg through the pool. */
export const ffmpeg = (args, opts) => runPooled('ffmpeg', args, opts);
