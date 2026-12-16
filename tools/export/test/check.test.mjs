// The export check's judgements, without ffmpeg: the length against the built timeline, the loudness steps between
// beats, the newest export in the folder and the summary line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { judgeMix, measureMix } from '../../audio/lib/mixcheck.mjs';
import { judgeDraft, judgeLength, judgeSkipped, judgeSteps, newestExport, summary, videoDuration } from '../lib/check.mjs';
import { timelineRecord } from '../lib/records.mjs';

const { config: defaults } = loadConfig(null);
const a = defaults.audio;
const timeline = timelineRecord({ timelineName: 'Cut 2026-11-15 10:00', fps: 30, beatFrames: [150, 150], labels: ['Hook', 'Run'], cutHash: 'h', list: '/v/cut.json' });

test('judgeMix: an export at -14 LUFS and -1.5 dBTP is all ok', () => {
  const m = { i: -14, tp: -1.5, lra: 5, window: { start: 3, end: 6, s: -12 }, silences: [], samplePeak: -1.8 };
  assert.deepEqual(judgeMix(m, a, a.mixcheck).map((c) => c.level), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});

test('judgeLength: up to 2 frames or 50 ms off passes (whichever is larger), more fails naming both lengths', () => {
  const tol = defaults.export.lengthTolerance;
  assert.deepEqual([tol.frames, tol.ms], [2, 50]);
  assert.equal(judgeLength(10, timeline, tol).level, 'ok');
  assert.equal(judgeLength(10 + 2 / 30, timeline, tol).level, 'ok');
  assert.equal(judgeLength(10 - 2 / 30, timeline, tol).level, 'ok');
  const three = judgeLength(10 + 3 / 30, timeline, tol);
  assert.equal(three.level, 'fail');
  assert.equal(three.name, 'length');
  assert.match(three.text, /10\.10 s \(303 frames\)/);
  assert.match(three.text, /10\.00 s \(300 frames\)/);
  assert.match(three.text, /"Cut 2026-11-15 10:00"/);
  assert.equal(judgeLength(NaN, timeline, tol).level, 'fail');
  // at 60 fps two frames are 33 ms, so 50 ms is the larger allowance
  const sixty = timelineRecord({ timelineName: 'T60', fps: 60, beatFrames: [600], cutHash: 'h', list: '/v/cut.json' });
  assert.equal(judgeLength(10.045, sixty, tol).level, 'ok');
  assert.equal(judgeLength(10.055, sixty, tol).level, 'fail');
  // without a tolerance it keeps the defaults
  assert.equal(judgeLength(10.045, sixty).level, 'ok');
});

test('videoDuration: the video stream from ffprobe; null when there is no video stream or ffprobe fails', () => {
  const calls = [];
  const spawn = (cmd, args) => {
    calls.push([cmd, ...args]);
    return { status: 0, stdout: '4.000000\n', stderr: '' };
  };
  assert.equal(videoDuration('/e/a.mov', spawn), 4);
  assert.equal(calls[0][0], 'ffprobe');
  assert.ok(calls[0].includes('v:0'));
  assert.ok(calls[0].includes('stream=duration'));
  assert.equal(videoDuration('/e/a.mov', () => ({ status: 0, stdout: '\n' })), null);
  assert.equal(videoDuration('/e/a.mov', () => ({ status: 0, stdout: 'N/A\n' })), null);
  assert.equal(videoDuration('/e/a.mov', () => ({ status: 1, stdout: '' })), null);
  assert.equal(videoDuration('/e/a.mov', () => ({ error: new Error('ENOENT') })), null);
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

test('newestExport: a broken symlink is skipped, not a crash; a folder of only broken links has no export', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-exp-'));
  fs.symlinkSync(path.join(dir, 'missing.mov'), path.join(dir, 'broken.mov'));
  assert.match(newestExport(dir).error, /no \.mp4 or \.mov in /);
  fs.writeFileSync(path.join(dir, 'real.mp4'), 'x');
  fs.symlinkSync(path.join(dir, 'gone.mp4'), path.join(dir, 'z-broken.mp4'));
  assert.deepEqual(newestExport(dir), { file: path.join(dir, 'real.mp4') });
});

test('summary: PASS, PASS with warnings, FAIL, with the file and the timeline', () => {
  const c = (level) => ({ level });
  assert.equal(summary({ checks: [c('ok')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('warn'), c('ok'), c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS (2 warnings) for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: PASS (1 warning) for /e/a.mov, timeline "T"');
  assert.equal(summary({ checks: [c('fail'), c('warn')], file: '/e/a.mov', timelineName: 'T' }), 'export check: FAIL (1 fail, 1 warning) for /e/a.mov, timeline "T"');
});

test('measureMix gets loudness frames, silences and dropouts from two scans', () => {
  const lnLog = '{"input_i" : "-14.00", "input_tp" : "-1.50", "input_lra" : "3.00", "input_thresh" : "-24.00", "target_offset" : "0.00"}';
  const scanLog = [
    'Duration: 00:00:10.00, start: 0',
    '[Parsed_ebur128_0 @ 0x1] t: 0.1  TARGET:-23 LUFS    M: -20.0 S: -120.7     I: -20.0 LUFS       LRA:   0.0 LU  FTPK: -9.0 dBFS  TPK: -9.0 dBFS',
    '[Parsed_ebur128_0 @ 0x1] t: 0.2  TARGET:-23 LUFS    M: -inf S: -120.7     I: -20.0 LUFS       LRA:   0.0 LU  FTPK: -9.0 dBFS  TPK: -9.0 dBFS',
    '[silencedetect@dropouts @ 0x2] silence_start: 0',
    '[silencedetect@dropouts @ 0x2] silence_end: 2.15 | silence_duration: 2.15',
    '[silencedetect@dropouts @ 0x2] silence_start: 3.2',
    '[silencedetect@mix @ 0x3] silence_start: 5',
    '[silencedetect@dropouts @ 0x2] silence_end: 3.3 | silence_duration: 0.1',
    '[silencedetect@mix @ 0x3] silence_end: 9 | silence_duration: 4',
    '[silencedetect@dropouts @ 0x2] silence_start: 11.9',
    '[silencedetect@dropouts @ 0x2] silence_end: 14 | silence_duration: 2.1',
  ].join('\n');
  let n = 0;
  const spawn = () => ({ status: 0, stderr: n++ === 0 ? lnLog : scanLog });
  const m = measureMix('/x.mov', a, a.mixcheck, spawn);
  assert.equal(n, 2, 'two scans, no third');
  assert.deepEqual(m.frames, [{ t: 0.1, m: -20 }, { t: 0.2, m: null }]);
  assert.deepEqual(m.silences, [{ start: 5, end: 9, duration: 4 }]);
  assert.deepEqual(m.dropouts, [{ start: 1.2, end: 1.3, duration: 0.1 }]);
  assert.equal(m.duration, 10);
});

test('judgeDraft: a draft timeline fails the export check, so it can never count as final; a normal one is ok', () => {
  const draft = timelineRecord({ timelineName: 'Cut draft 2026-11-15 10:00', fps: 30, beatFrames: [150], cutHash: 'h', list: '/v/cut.json', draft: true });
  assert.equal(draft.draft, true);
  const c = judgeDraft(draft);
  assert.equal(c.level, 'fail');
  assert.match(c.text, /draft timeline "Cut draft 2026-11-15 10:00".*never counts as final.*yt build --resolve/);
  assert.equal(judgeDraft(timeline).level, 'ok');
  assert.equal(timeline.draft, undefined);
});

test('judgeSkipped: a build that left steps out is a warning naming them and the owner\'s words; a full one is ok', () => {
  assert.equal(judgeSkipped(timeline).level, 'ok');
  const c = judgeSkipped({ ...timeline, skipped: { steps: ['honesty', 'qa'], why: 'skip the checks' } });
  assert.equal(c.level, 'warn');
  assert.match(c.text, /left out honesty, qa.*"skip the checks".*did not run/);
});
