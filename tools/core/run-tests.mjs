#!/usr/bin/env node
// npm test. Runs node --test with fewer files at once (half the cores, YT_TEST_JOBS to change it), at low CPU
// priority so the screen recorder and the browser stay smooth, with its own temp folder per run, and with HOME in that
// folder too (test/hermetic.mjs), so no test touches the owner's real home. Many tests
// leave their temp folders behind; the run folder takes them all and is removed at the end, pass or fail.
// Usage: npm test, or npm test -- <test files or node --test flags>.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { acquireHeavySlot } from './lib/heavy-lock.mjs';

export const DEFAULT_GLOBS = ['tools/**/test/*.test.mjs', 'hooks/test/*.test.mjs'];
const RUN_PREFIX = 'yt-testrun-';
const STALE_MS = 6 * 3600 * 1000; // a run folder this old belongs to a run that was killed
const NICE = 10;

/** How many test files run at once: YT_TEST_JOBS when it is a positive whole number, else half the cores, at least 2. */
export function defaultJobs(cores, env) {
  const asked = Number(env.YT_TEST_JOBS);
  if (Number.isInteger(asked) && asked > 0) return asked;
  return Math.max(2, Math.floor(cores / 2));
}

// loaded before every test file: HOME becomes a temp folder, so no test reaches the owner's real one
export const HERMETIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test', 'hermetic.mjs');

/** The node arguments: the hermetic setup, then the whole suite unless a file or pattern is named; flags pass through. */
export function nodeArgs(argv, jobs) {
  const named = argv.some((a) => !a.startsWith('-'));
  return ['--import', pathToFileURL(HERMETIC).href, '--test', `--test-concurrency=${jobs}`, ...argv, ...(named ? [] : DEFAULT_GLOBS)];
}

/** True when the run covers the whole suite (no file or pattern named): that is a heavy job and takes one of the shared slots. */
export const isFullRun = (argv) => !argv.some((a) => !a.startsWith('-'));

/** Run folders in `dir` older than `maxAgeMs`: left by a run that was killed before it could clean up. */
export function staleRuns(dir, now, maxAgeMs) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(RUN_PREFIX))
    .map((n) => path.join(dir, n))
    .filter((p) => {
      try {
        return now - fs.statSync(p).mtimeMs > maxAgeMs;
      } catch {
        return false;
      }
    });
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const base = os.tmpdir();
  for (const p of staleRuns(base, Date.now(), STALE_MS)) fs.rmSync(p, { recursive: true, force: true });
  const runDir = fs.mkdtempSync(path.join(base, RUN_PREFIX));
  try {
    os.setPriority(NICE); // the test files and every ffmpeg they start inherit it
  } catch {
    // not allowed here: run at normal priority
  }
  // a full run is a heavy job: at most two across sessions, and it waits while the machine is loaded. What it starts shares its slot.
  const release = isFullRun(process.argv.slice(2)) ? acquireHeavySlot('a full test run') : () => {};
  const args = nodeArgs(process.argv.slice(2), defaultJobs(os.availableParallelism(), process.env));
  const env = { ...process.env, TMPDIR: runDir, YT_HEAVY_LOCK_HELD: '1' };
  delete env.NODE_TEST_CONTEXT; // set when started from inside a test run; it would make this run report to that one
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env });
  // Ctrl-C reaches the test run too; stay alive until it stops so the run folder is still removed.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code, signal) => {
    fs.rmSync(runDir, { recursive: true, force: true });
    release();
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
