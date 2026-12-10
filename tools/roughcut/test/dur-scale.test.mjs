// A beat whose dur looks like timeline seconds (ai-vs-ai-rts round 3 beats 79/80 and 97/98, three times).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { durScaleChecks } from '../lib/dur-scale.mjs';
import { lint, rawPlacer } from '../lib/lint.mjs';
import { readCut } from '../lib/cut.mjs';

const { config } = loadConfig(null);
const th = { ratio: 1.8, slackSec: 2, wpm: null };
const raw = (beat) => ({ name: 'D', fps: 60, media: { A: '/m/a.mp4' }, beats: [{ label: 'L', src: 'A', in: 10, ...beat }] });
const run = (r, fileSec = () => null) => durScaleChecks(r, readCut(r, { config }), { fileSec, where: rawPlacer(r, config), th, wpm: 165 });
// 12 words at 165 wpm read in 4.4 s
const line = 'ChatGPT sells its damaged barracks so Red cannot score it any more';

test('the settings are in config', () => {
  assert.deepEqual([config.qa.durScale.ratio, config.qa.durScale.slackSec], [1.8, 2]);
});

test('dur written as timeline seconds at speed 0.5 is warned: 4.4 s of voice, 8.8 s on the timeline', () => {
  const r = run(raw({ dur: 4.4, speed: 0.5, voice: line }));
  assert.equal(r.problems.length, 0);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /dur 4\.4 s at speed 0\.5 runs 8\.8 s on the timeline/);
  assert.match(r.warnings[0], /dur should be about 2\.2 s/);
});

test('dur in source seconds passes: 2.2 s of source at speed 0.5 is the 4.4 s the voice needs', () => {
  assert.deepEqual(run(raw({ dur: 2.2, speed: 0.5, voice: line })), { problems: [], warnings: [] });
});

test('a beat at speed 1, with no voice, or with its own sound is left alone', () => {
  assert.deepEqual(run(raw({ dur: 20, voice: line })).warnings, []);
  assert.deepEqual(run(raw({ dur: 20, speed: 0.5 })).warnings, []);
  assert.deepEqual(run(raw({ dur: 20, speed: 0.5, voice: line, ownSound: true })).warnings, []);
});

test('a clip much shorter than its line at a sped-up speed is warned too', () => {
  const long = Array.from({ length: 40 }, () => 'word').join(' ');
  assert.equal(run(raw({ dur: 4, speed: 2, voice: long })).warnings.length, 1);
});

test('in + dur past the end of the source file is a problem', () => {
  const r = run(raw({ dur: 5.4, speed: 0.5 }), () => 12);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /runs to 15\.4 s, past the end of A \(12\.0 s\)/);
  assert.match(r.problems[0], /shows 10\.8 s on the timeline/);
  assert.deepEqual(run(raw({ dur: 1.9, speed: 0.5 }), () => 12).problems, []);
});

test('yt cut lint reports it: the warning, and the problem when the file length is known', () => {
  const out = lint(raw({ dur: 4.4, speed: 0.5, voice: line }), { config, musicFileSec: () => 60 });
  assert.ok(out.warnings.some((w) => /on the timeline but its voice line/.test(w)));
  assert.ok(out.problems.every((p) => !/past the end/.test(p)));
  const over = lint(raw({ dur: 5, speed: 0.5 }), { config, musicFileSec: () => 12 });
  assert.ok(over.problems.some((p) => /past the end of A/.test(p)));
});
