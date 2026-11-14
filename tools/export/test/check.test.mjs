// The export check's judgements, without ffmpeg: the length against the built timeline, the loudness steps between
// beats, the newest export in the folder and the summary line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { judgeMix, measureMix } from '../../audio/lib/mixcheck.mjs';
import { judgeLength, judgeSteps, newestExport, summary } from '../lib/check.mjs';
import { timelineRecord } from '../lib/records.mjs';

const { config: defaults } = loadConfig(null);
const a = defaults.audio;
const timeline = timelineRecord({ timelineName: 'Cut 2026-11-15 10:00', fps: 30, beatFrames: [150, 150], labels: ['Hook', 'Run'], cutHash: 'h', list: '/v/cut.json' });

test('judgeMix: an export at -14 LUFS and -1.5 dBTP is all ok', () => {
  const m = { i: -14, tp: -1.5, lra: 5, window: { start: 3, end: 6, s: -12 }, silences: [], samplePeak: -1.8 };
  assert.deepEqual(judgeMix(m, a, a.mixcheck).map((c) => c.level), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});

test('judgeLength: one frame off passes, two frames off fails naming both lengths', () => {
  assert.equal(judgeLength(10, timeline).level, 'ok');
  assert.equal(judgeLength(10 + 1 / 30, timeline).level, 'ok');
  assert.equal(judgeLength(10 - 1 / 30, timeline).level, 'ok');
  const two = judgeLength(10 + 2 / 30, timeline);
  assert.equal(two.level, 'fail');
  assert.equal(two.name, 'length');
  assert.match(two.text, /10\.07 s \(302 frames\)/);
  assert.match(two.text, /10\.00 s \(300 frames\)/);
  assert.match(two.text, /"Cut 2026-11-15 10:00"/);
  assert.equal(judgeLength(NaN, timeline).level, 'fail');
});

/** ebur128 frames every 100 ms: `a` LUFS for the first beat, `b` for the second. */
const frames = (a, b) => Array.from({ length: 100 }, (_, i) => ({ t: (i + 1) / 10, m: (i + 1) / 10 <= 5 ? a : b }));

test('judgeSteps: no step is ok; the largest step warns while maxStepLu is null; above a set limit fails', () => {
  assert.equal(judgeSteps(frames(-20, -20), timeline, null, 3).level, 'ok');
  const warn = judgeSteps(frames(-22, -14), timeline, null, 3);
  assert.equal(warn.level, 'warn');
  assert.equal(warn.name, 'steps');
  assert.match(warn.text, /8\.0 LU louder at beat 2 "Run" \(0:05\.0\) than beat 1/);
  assert.match(warn.text, /until loudness\.maxStepLu is set/);
  assert.equal(judgeSteps(frames(-22, -14), timeline, 6, 3).level, 'fail');
  assert.equal(judgeSteps(frames(-22, -14), timeline, 9, 3).level, 'ok');
  assert.deepEqual(warn.steps.map((s) => s.beat), [2]);
});

test('newestExport: the newest .mp4 or .mov, skipping dotfiles and other files; a missing or empty folder is named', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-exp-'));
  assert.match(newestExport(path.join(dir, 'nope')).error, /no export folder .*nope/);
  assert.match(newestExport(dir).error, /no \.mp4 or \.mov in /);
  const put = (name, sec) => {
    fs.writeFileSync(path.join(dir, name), 'x');
    fs.utimesSync(path.join(dir, name), sec, sec);
  };
  put('old.mp4', 1000);
  put('new.MOV', 2000);
  put('.partial.mov', 3000);
  put('later.wav', 4000);
  assert.deepEqual(newestExport(dir), { file: path.join(dir, 'new.MOV') });
});

test('summary: PASS, PASS with warnings, FAIL, with the file and the timeline', () => {
  const c = (level) => ({ level });
  assert.equal(summary({ checks: [c('ok')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('warn'), c('ok'), c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS (2 warnings) for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS (1 warning) for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('fail'), c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: FAIL (1 fail, 1 warning) for /e/a.mov, timeline "T"');
});

test('measureMix also returns the momentary loudness frames from the same scan', () => {
  const lnLog = '{"input_i" : "-14.00", "input_tp" : "-1.50", "input_lra" : "3.00", "input_thresh" : "-24.00", "target_offset" : "0.00"}';
  const scanLog = [
    'Duration: 00:00:10.00, start: 0',
    '[Parsed_ebur128_0 @ 0x1] t: 0.1  TARGET:-23 LUFS    M: -20.0 S: -120.7     I: -20.0 LUFS       LRA:   0.0 LU  FTPK: -9.0 dBFS  TPK: -9.0 dBFS',
    '[Parsed_ebur128_0 @ 0x1] t: 0.2  TARGET:-23 LUFS    M: -inf S: -120.7     I: -20.0 LUFS       LRA:   0.0 LU  FTPK: -9.0 dBFS  TPK: -9.0 dBFS',
  ].join('\n');
  let n = 0;
  const spawn = () => ({ status: 0, stderr: n++ === 0 ? lnLog : scanLog });
  const m = measureMix('/x.mov', a, a.mixcheck, spawn);
  assert.equal(n, 2, 'two scans, no third');
  assert.deepEqual(m.frames, [{ t: 0.1, m: -20 }, { t: 0.2, m: null }]);
  assert.equal(m.duration, 10);
});
