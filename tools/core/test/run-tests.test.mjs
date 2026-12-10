// The test runner behind npm test: fewer files at once, its own temp folder per run, removed at the end.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { pathToFileURL } from 'node:url';

import { DEFAULT_GLOBS, HERMETIC, defaultJobs, fastFiles, isFullRun, nodeArgs, readTiming, slowest, staleRuns, timingArgs } from '../run-tests.mjs';

const runner = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'run-tests.mjs');

test('half the cores run test files at once, never fewer than 2; YT_TEST_JOBS overrides', () => {
  assert.equal(defaultJobs(18, {}), 9);
  assert.equal(defaultJobs(3, {}), 2);
  assert.equal(defaultJobs(18, { YT_TEST_JOBS: '4' }), 4);
  assert.equal(defaultJobs(18, { YT_TEST_JOBS: 'lots' }), 9);
  assert.equal(defaultJobs(18, { YT_TEST_JOBS: '0' }), 9);
});

test('no file named: the whole suite; a file named: only that one; flags pass through', () => {
  const pre = ['--import', pathToFileURL(HERMETIC).href];
  assert.deepEqual(nodeArgs([], 9), [...pre, '--test', '--test-concurrency=9', ...DEFAULT_GLOBS]);
  assert.deepEqual(nodeArgs(['tools/a/test/x.test.mjs'], 4), [...pre, '--test', '--test-concurrency=4', 'tools/a/test/x.test.mjs']);
  assert.deepEqual(nodeArgs(['--test-name-pattern=gate'], 4), [...pre, '--test', '--test-concurrency=4', '--test-name-pattern=gate', ...DEFAULT_GLOBS]);
});

test('only run folders older than the age limit are stale; other temp folders are never touched', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-runtests-'));
  try {
    const old = path.join(base, 'yt-testrun-old');
    const fresh = path.join(base, 'yt-testrun-new');
    const other = path.join(base, 'yt-gate-old');
    for (const d of [old, fresh, other]) fs.mkdirSync(d);
    const now = Date.now();
    const day = 24 * 3600 * 1000;
    fs.utimesSync(old, new Date(now - day), new Date(now - day));
    fs.utimesSync(other, new Date(now - day), new Date(now - day));
    assert.deepEqual(staleRuns(base, now, 6 * 3600 * 1000), [old]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a run gets its own temp folder, and the folder is gone after it, pass or fail', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-runtests-'));
  try {
    const probe = path.join(base, 'probe.test.mjs');
    const seen = path.join(base, 'seen.txt');
    fs.writeFileSync(probe, `
      import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { test } from 'node:test';
      test('writes in tmp', () => {
        fs.mkdtempSync(path.join(os.tmpdir(), 'yt-leak-'));
        fs.writeFileSync(${JSON.stringify(seen)}, os.tmpdir());
        if (process.env.PROBE_FAIL) throw new Error('fail on purpose');
      });`);
    for (const fail of [false, true]) {
      const r = spawnSync(process.execPath, [runner, probe], { env: { ...process.env, TMPDIR: base, PROBE_FAIL: fail ? '1' : '' }, encoding: 'utf8' });
      assert.equal(r.status, fail ? 1 : 0, r.stdout + r.stderr);
      const runDir = fs.readFileSync(seen, 'utf8');
      assert.match(path.basename(runDir), /^yt-testrun-/);
      assert.equal(path.dirname(runDir), base);
      assert.equal(fs.existsSync(runDir), false, 'run folder removed');
    }
    assert.deepEqual(fs.readdirSync(base).filter((n) => n.startsWith('yt-')), []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the runner and its test files run at low priority', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-runtests-'));
  try {
    const probe = path.join(base, 'nice.test.mjs');
    const seen = path.join(base, 'nice.txt');
    fs.writeFileSync(probe, `
      import fs from 'node:fs'; import os from 'node:os'; import { test } from 'node:test';
      test('priority', () => fs.writeFileSync(${JSON.stringify(seen)}, String(os.getPriority())));`);
    const r = spawnSync(process.execPath, [runner, probe], { env: { ...process.env, TMPDIR: base }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(Number(fs.readFileSync(seen, 'utf8')) >= 10);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('npm test goes through the runner', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(runner), '..', '..', 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node tools/core/run-tests.mjs');
});

test('only a run with no file named is a full run (a heavy job that takes a slot)', () => {
  assert.equal(isFullRun([]), true);
  assert.equal(isFullRun(['--test-reporter=spec']), true);
  assert.equal(isFullRun(['tools/core/test/a.test.mjs']), false);
});

test('timing rows: broken lines are skipped', () => {
  const rows = readTiming('{"file":"a.test.mjs","ms":1200,"tests":3,"failed":0}\nnot json\n{"file":"b.test.mjs"}\n');
  assert.deepEqual(rows, [{ file: 'a.test.mjs', ms: 1200, tests: 3, failed: 0 }]);
});

test('a fast run drops the slow files and keeps new ones', () => {
  const rows = [{ file: 'slow.test.mjs', ms: 85_000 }, { file: 'quick.test.mjs', ms: 300 }];
  assert.deepEqual(fastFiles(['new.test.mjs', 'quick.test.mjs', 'slow.test.mjs'], rows, 20_000), ['new.test.mjs', 'quick.test.mjs']);
});

test('the slowest files come first', () => {
  assert.deepEqual(slowest([{ file: 'a', ms: 1000 }, { file: 'b', ms: 85_000 }], 1), ['  85.0 s  b']);
});

test('timing keeps the normal output and adds the file reporter', () => {
  const a = timingArgs('/t/x.jsonl');
  assert.deepEqual(a.slice(0, 2), ['--test-reporter=spec', '--test-reporter-destination=stdout']);
  assert.match(a[2], /timing-reporter\.mjs$/);
  assert.equal(a[3], '--test-reporter-destination=/t/x.jsonl');
});
