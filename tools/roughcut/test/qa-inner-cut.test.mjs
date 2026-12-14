// inner-source-cut: a camera cut inside a footage beat's window, or any footage shot under a second.
// Owner, 2026-12-14, ai-vs-ai-rts C295: "shot flickers <1 s across the whole video": the follow cameras cut A-B-A
// inside the chosen window, so one beat played three short shots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { checkInnerSourceCuts } from '../lib/qa-inner-cut.mjs';
import { parseSceneTimes, sceneCuts } from '../lib/source-cuts.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { skip } from './qa-rules-helpers.mjs';

const media = { A: '/r/a.mp4', Ap: '/r/a.mp4' };
const clip = (n, src, inSec, durSec, extra = {}) => ({ n, kind: 'clip', footage: true, src, inSec, durSec, speed: 1, start: n * 10, ...extra });

test('inner-source-cut is a known rule name and the limit is in config', () => {
  assert.ok(RULES.includes('inner-source-cut'));
  assert.equal(DEFAULT_QA.innerCut.minShotSec, 1);
});

test('a camera cut inside the window is an error, with the pieces it leaves', () => {
  const r = checkInnerSourceCuts([clip(1, 'A', 68.2, 3.17)], { media, sourceCuts: { '/r/a.mp4': [69.07, 70.07] } }, DEFAULT_QA.innerCut);
  assert.deepEqual(r.map((f) => [f.beat, f.rule, f.severity]), [[1, 'inner-source-cut', 'error']]);
  assert.match(r[0].evidence, /69\.07/);
});

test('a cut at the very edge, a window with no cut and a cut keyed by media key are judged right', () => {
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 68, 3)], { media, sourceCuts: { '/r/a.mp4': [60, 80] } }, DEFAULT_QA.innerCut), []);
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 68, 3)], { media, sourceCuts: { A: [68.0] } }, DEFAULT_QA.innerCut), []);
  assert.equal(checkInnerSourceCuts([clip(1, 'A', 68, 3)], { media, sourceCuts: { A: [69.5] } }, DEFAULT_QA.innerCut).length, 1);
});

test('a footage shot under a second is an error; a designed shot, a flashOk beat and a refrain are let through', () => {
  const th = DEFAULT_QA.innerCut;
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 5, 0.8)], { media }, th).map((f) => f.beat), [1]);
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 5, 0.8, { footage: false })], { media }, th), []);
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 5, 0.8, { flashOk: true })], { media }, th), []);
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 5, 0.8, { refrain: true })], { media }, th), []);
  assert.deepEqual(checkInnerSourceCuts([clip(1, 'A', 5, 1.2)], { media }, th), []);
});

test('speed counts: a source second at 2x is half a second on the timeline', () => {
  assert.equal(checkInnerSourceCuts([clip(1, 'A', 5, 1.6, { speed: 2 })], { media }, DEFAULT_QA.innerCut).length, 1);
});

test('scene times are read from ffmpeg showinfo output', () => {
  assert.deepEqual(parseSceneTimes('[Parsed_showinfo_1 @ 0x1] n:   0 pts:  45 pts_time:1.5 duration: 1\n[Parsed_showinfo_1 @ 0x1] n:   1 pts: 90 pts_time:3.0'), [1.5, 3]);
});

test('sceneCuts finds a hard cut inside a window of a real file, in recording seconds', { skip, timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cut-'));
  const f = path.join(dir, 'two.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=3', '-filter_complex', '[0][1]concat=n=2:v=1:a=0', '-pix_fmt', 'yuv420p', f]);
  const cuts = sceneCuts(f, 1, 5, { sceneLevel: 0.3 });
  assert.equal(cuts.length, 1);
  assert.ok(Math.abs(cuts[0] - 3) < 0.1, String(cuts));
  assert.deepEqual(sceneCuts(f, 0.2, 2.5, { sceneLevel: 0.3 }), []);
});
