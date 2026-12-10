#!/usr/bin/env node
// npm test. Runs node --test with fewer files at once (half the cores, YT_TEST_JOBS to change it), at low CPU
// priority so the screen recorder and the browser stay smooth, with its own temp folder per run, and with HOME in that
// folder too (test/hermetic.mjs), so no test touches the owner's real home. Many tests
// leave their temp folders behind; the run folder takes them all and is removed at the end, pass or fail.
// A full run writes each file's time to TIMING_FILE and prints the slowest ten. `npm test -- --fast` runs the whole
// suite without the files that took over FAST_LIMIT_MS in the last full run (for a quick check; a merge still wants the full run).
// Usage: npm test, or npm test -- <test files or node --test flags>, or npm test -- --fast.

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
export const TIMING_FILE = path.join(os.homedir(), '.local', 'share', 'yt', 'test-timing.jsonl');
export const FAST_LIMIT_MS = 20_000;
const REPORTER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib', 'timing-reporter.mjs');

/** The reporter flags: the normal spec output, plus one line per file into `file`. */
export const timingArgs = (file) => ['--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${pathToFileURL(REPORTER).href}`, `--test-reporter-destination=${file}`];

/** Timing rows from the text of a timing file; broken lines are skipped. */
export function readTiming(text) {
  return String(text ?? '').split('\n').flatMap((l) => {
    try {
      const r = JSON.parse(l);
      return r && typeof r.file === 'string' && Number.isFinite(r.ms) ? [r] : [];
    } catch {
      return [];
    }
  });
}

/** The files of `all` that took at most `limit` ms in `rows`. A file with no row (a new one) stays in. */
export function fastFiles(all, rows, limit) {
  const slow = new Set(rows.filter((r) => r.ms > limit).map((r) => r.file));
  return all.filter((f) => !slow.has(f));
}

/** The slowest `n` rows, as printable lines. */
export function slowest(rows, n) {
  return [...rows].sort((a, b) => b.ms - a.ms).slice(0, n).map((r) => `${(r.ms / 1000).toFixed(1).padStart(6)} s  ${r.file}`);
}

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
  let argv = process.argv.slice(2);
  const fast = argv.includes('--fast');
  argv = argv.filter((a) => a !== '--fast');
  const full = isFullRun(argv);
  if (fast && full) {
    let rows = [];
    try {
      rows = readTiming(fs.readFileSync(TIMING_FILE, 'utf8'));
    } catch {
      // no full run timed yet: everything runs
    }
    const all = DEFAULT_GLOBS.flatMap((g) => fs.globSync(g, { cwd: root })).sort();
    const keep = fastFiles(all, rows, FAST_LIMIT_MS);
    console.log(`fast run: ${keep.length} of ${all.length} files (skipping ${all.length - keep.length} that took over ${FAST_LIMIT_MS / 1000} s in the last full run)`);
    argv = [...argv, ...keep];
  }
  const release = full ? acquireHeavySlot('a full test run') : () => {};
  // only a whole, unfiltered run writes the timing file: a part of the suite would replace it with a part
  const timed = full && !fast && !argv.some((a) => a.startsWith('--test-reporter'));
  const timingTmp = path.join(runDir, 'timing.jsonl');
  const args = nodeArgs([...(timed ? timingArgs(timingTmp) : []), ...argv], defaultJobs(os.availableParallelism(), process.env));
  const env = { ...process.env, TMPDIR: runDir, YT_HEAVY_LOCK_HELD: '1' };
  delete env.NODE_TEST_CONTEXT; // set when started from inside a test run; it would make this run report to that one
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env });
  // Ctrl-C reaches the test run too; stay alive until it stops so the run folder is still removed.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code, signal) => {
    if (timed) {
      try {
        const rows = readTiming(fs.readFileSync(timingTmp, 'utf8'));
        if (rows.length) {
          fs.mkdirSync(path.dirname(TIMING_FILE), { recursive: true });
          fs.writeFileSync(TIMING_FILE, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
          console.log(`\nslowest test files (all ${rows.length} in ${TIMING_FILE}):\n${slowest(rows, 10).join('\n')}`);
        }
      } catch {
        // no timing written (the run was stopped early)
      }
    }
    fs.rmSync(runDir, { recursive: true, force: true });
    release();
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
