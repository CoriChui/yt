import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import * as designed from '../lib/qa-designed.mjs';
import * as replay from '../lib/qa-replay.mjs';
import * as layout from '../lib/qa-layout.mjs';
import { RULES, applyWaivers } from '../lib/qa-waivers.mjs';
import { gate, only, project, skip, writePreview } from './qa-rules-helpers.mjs';
import { timingFile } from '../../audio/lib/retime.mjs';
import { recordingIdentity, sha256File } from '../../audio/lib/source.mjs';

test('a rules card ending three seconds before its spoken line warns with both timeline ends', () => {
  const beats = [{ n: 12, type: 'graphic', tlStart: 30, tlEnd: 37 }];
  const flags = designed.checkDesignedVoice(beats, [{ beat: 12, wordsFrom: 30.2, wordsTo: 40 }], new Map(), 30);
  assert.deepEqual(flags.map(f => [f.beat, f.rule, f.severity]), [[12, 'design-voice-end', 'warn']]);
  assert.match(flags[0].evidence, /shot ends at 0:37\.0.*line ends at 0:40\.0/);
});

test('design timing allows the last word, one frame of rounding, silence and ordinary footage', () => {
  const beats = [{ n: 1, type: 'graphic', tlStart: 0, tlEnd: 3 }, { n: 2, type: 'footage', tlStart: 3, tlEnd: 6 }];
  const line = end => [{ beat: 1, wordsFrom: 0.2, wordsTo: end }];
  assert.deepEqual(designed.checkDesignedVoice(beats, line(3), new Map(), 30), []);
  assert.deepEqual(designed.checkDesignedVoice(beats, line(3 + 1 / 30), new Map(), 30), []);
  assert.deepEqual(designed.checkDesignedVoice(beats, [], new Map(), 30), []);
  assert.deepEqual(designed.checkDesignedVoice([beats[1]], line(8), new Map(), 30), []);
  assert.equal(designed.checkDesignedVoice([beats[1]], line(8), new Map([[2, { name: 'motion' }]]), 30).length, 1);
});

test('a designed plate repeats the previous beat briefly even when its source file differs', () => {
  const a = Uint8Array.from({ length: 32 * 18 }, (_, i) => (i * 37 + Math.floor(i / 32) * 13) % 256);
  const different = Uint8Array.from(a, v => 255 - v);
  const rows = [
    { n: 56, start: 180, end: 185, frames: [{ t: 184.8, gray: a }] },
    { n: 57, start: 185, end: 189, frames: [{ t: 185.05, gray: Uint8Array.from(a, v => Math.min(255, v + 1)) }, { t: 187, gray: different }] },
  ];
  const flags = replay.checkRepeatedPictures(rows, 32, 18);
  assert.deepEqual(flags.map(f => [f.beat, f.rule, f.severity]), [[57, 'repeated-picture', 'warn']]);
  assert.match(flags[0].evidence, /beat 56.*3:05\.1/);
});

test('frame comparison leaves different pictures, blank frames and a declared refrain alone', () => {
  const a = Uint8Array.from({ length: 32 * 18 }, (_, i) => i % 256);
  const rows = [{ n: 1, start: 0, end: 3, frames: [{ t: 2.9, gray: a }] },
    { n: 2, start: 3, end: 6, frames: [{ t: 3, gray: Uint8Array.from(a, v => 255 - v) }] }];
  assert.deepEqual(replay.checkRepeatedPictures(rows, 32, 18), []);
  rows[1].frames[0].gray = a;
  rows[1].refrain = true;
  assert.deepEqual(replay.checkRepeatedPictures(rows, 32, 18), []);
  rows[1].refrain = false;
  for (const row of rows) row.frames[0].gray = new Uint8Array(32 * 18).fill(200);
  assert.deepEqual(replay.checkRepeatedPictures(rows, 32, 18), []);
});

test('layout boxes catch a highlight past its brackets, a column past its panel and text outside the frame', () => {
  const flags = layout.checkDesignOverflow([{ beat: 3, name: 'rules', samples: [
    { t: 1, what: 'red highlight', box: [25, 25, 90, 20], bounds: [20, 20, 80, 40], container: 'brackets' },
    { t: 1, what: 'column', box: [80, 10, 40, 60], bounds: [0, 0, 100, 100], container: 'panel' },
    { t: 1, what: 'text', box: [-4, 30, 20, 20], bounds: [0, 0, 1920, 1080], container: 'frame' },
  ] }]);
  assert.equal(flags.length, 3);
  assert.ok(flags.every(f => f.rule === 'design-overflow' && f.beat === 3));
  assert.match(flags[0].evidence, /red highlight.*brackets.*15 px/);
});

test('boxes that fit and one pixel of rounding pass; repeated samples do not flood the report', () => {
  const sample = { t: 1, what: 'text', box: [0, 0, 100, 100], bounds: [0, 0, 100, 100], container: 'panel' };
  assert.deepEqual(layout.checkDesignOverflow([{ beat: 1, samples: [sample, { ...sample, box: [-1, 0, 100, 100] }] }]), []);
  const bad = { ...sample, box: [-10, 0, 100, 100] };
  const flags = layout.checkDesignOverflow([{ beat: 1, name: 'card', start: 30, samples: [bad, bad] }]);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].t, 31);
  for (const rule of ['design-overflow', 'design-voice-end', 'repeated-picture']) {
    assert.ok(RULES.includes(rule));
    assert.equal(applyWaivers([{ beat: 1, rule }], [{ n: 1, allow: [rule], why: 'owner approved' }]).flags.length, 0);
  }
});

test('the QA gate reads overflow measurements and refuses stale measurements', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: [
    { label: 'Footage', src: 'A', in: 0, dur: 3 },
    { label: 'Rules', src: 'G', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
  ] });
  const file = p.raw.media.G;
  const { size, mtimeMs } = fs.statSync(file);
  const report = { source: { size, mtimeMs }, samples: [{ t: 1, what: 'column', box: [90, 0, 30, 20], bounds: [0, 0, 100, 100], container: 'panel' }] };
  fs.writeFileSync(`${file}.layout.json`, JSON.stringify(report));
  const flags = only(await gate(p, { layoutOnly: true }), 'design-overflow');
  assert.equal(flags.length, 1);
  assert.match(flags[0].evidence, /column.*panel.*0:04\.0/);
  assert.equal(flags[0].t, 4);
  fs.writeFileSync(`${file}.layout.json`, JSON.stringify({ ...report, source: { size: 0, mtimeMs } }));
  assert.match(only(await gate(p, { layoutOnly: true, changed: true }), 'design-overflow')[0].evidence, /stale/);
});

test('the build QA gate warns when a timed voice line outlasts a designed card', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: [
    { label: 'Rules', src: 'G', in: 0, dur: 3, type: 'graphic', voice: 'Read these rules.', voiceAt: 0.5, evidence: 'render' },
    { label: 'Next', src: 'A', in: 0, dur: 3 },
  ] });
  const video = path.join(p.root, 'video.json');
  const config = JSON.parse(fs.readFileSync(video, 'utf8'));
  fs.writeFileSync(video, JSON.stringify({ ...config, voice: { file: p.raw.media.G } }));
  const words = path.join(p.root, 'words.json');
  fs.writeFileSync(words, '[]');
  const timing = timingFile(p.ctx().config);
  fs.mkdirSync(path.dirname(timing), { recursive: true });
  const writeTiming = to => fs.writeFileSync(timing, JSON.stringify({ words, wordsHash: sha256File(words), recording: recordingIdentity(p.raw.media.G),
    spans: [{ beat: 1, voice: 'Read these rules.', from: 0.5, to }], lead: 0.25, tail: 0.1 }));
  writeTiming(6);
  const flags = only(await gate(p, { layoutOnly: true }), 'design-voice-end');
  assert.equal(flags.length, 1);
  assert.match(flags[0].evidence, /shot ends at 0:03\.0.*line ends at 0:06\.0/);
  writeTiming(3);
  assert.deepEqual(only(await gate(p, { layoutOnly: true }), 'design-voice-end'), []);
});

test('the QA gate compares boundary frames when the beat midpoints differ, including changed runs', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: [
    { label: 'Base moment', src: 'A', in: 0, dur: 3 },
    { label: 'Designed plate', src: 'G', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
  ] });
  // The base picture lasts into the new beat for 0.2 s. The middle of beat 2 is different.
  writePreview(p, "negate=enable='gte(t,3.2)'");
  let flags = only(await gate(p), 'repeated-picture');
  assert.equal(flags.length, 1);
  assert.equal(flags[0].beat, 2);
  assert.ok(flags[0].t >= 3 && flags[0].t < 3.2);
  assert.equal(only(await gate(p, { changed: true }), 'repeated-picture').length, 1);
  p.raw.beats[1].refrain = true;
  p.write(p.raw);
  assert.deepEqual(only(await gate(p, { changed: true }), 'repeated-picture'), []);
});
