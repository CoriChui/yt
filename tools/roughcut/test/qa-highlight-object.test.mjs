// highlight-off-object: a highlight box or ring has to sit on its tracked object. Owner, 2026-12-10, with screenshots of a
// box beside a war factory and a ring offset from a harvester: "the highlights are not precise".
// The tracked boxes come from `yt motion track` (per-frame boxes as JSON). Its branch (feature/motion-track) had no format
// yet on 2026-12-10, so this check reads the small format documented in qa-highlight-object.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { boxIou, checkHighlights, readTrackFile, shotHighlights } from '../lib/qa-highlight-object.mjs';

const th = DEFAULT_QA.highlightObject;
// a harvester that drives right 100 px a second, 200 by 100 px, tracked at 10 frames a second
const frames = Array.from({ length: 31 }, (_, i) => ({ t: i / 10, box: [100 + i * 10, 400, 200, 100] }));
const doc = { version: 1, fps: 10, width: 1920, height: 1080, tracks: [{ id: 'harvester-1', label: 'Harvester', frames }] };
// the same box with a margin, riding along with the harvester
const riding = frames.map((f) => ({ t: f.t, box: [f.box[0] - 10, f.box[1] - 10, 220, 120] }));

test('settings are in config and the rule is known', () => {
  assert.ok(RULES.includes('highlight-off-object'));
  for (const k of ['minIou', 'maxCenterShare', 'maxBadShare', 'sampleSec']) assert.equal(typeof th[k], 'number', k);
  assert.match(th.why, /not precise/);
});

test('boxIou: same box 1, apart 0, half overlap a third', () => {
  assert.equal(boxIou([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.equal(boxIou([0, 0, 10, 10], [20, 0, 10, 10]), 0);
  assert.ok(Math.abs(boxIou([0, 0, 10, 10], [5, 0, 10, 10]) - 1 / 3) < 1e-9);
});

test('a highlight that rides along with its object passes', () => {
  assert.deepEqual(checkHighlights(doc, [{ id: 'h1', track: 'harvester-1', frames: riding }], th), []);
});

test('a ring left where the harvester was fails, with the worst moment and the numbers', () => {
  const still = [{ id: 'ring', track: 'harvester-1', from: 0, to: 3, box: [100, 400, 200, 100] }];
  const f = checkHighlights(doc, still, th);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].rule, f[0].severity], ['highlight-off-object', 'error']);
  assert.match(f[0].evidence, /ring/);
  assert.match(f[0].evidence, /harvester-1/);
  assert.match(f[0].evidence, /IoU 0\.\d\d/);
  assert.match(f[0].evidence, /yt motion track/);
});

test('a box beside the object (offset, same size) fails on every frame', () => {
  const beside = riding.map((f) => ({ t: f.t, box: [f.box[0] + 260, f.box[1], f.box[2], f.box[3]] }));
  const f = checkHighlights(doc, [{ id: 'box', track: 'harvester-1', frames: beside }], th);
  assert.equal(f.length, 1);
  assert.match(f[0].evidence, /100%/);
});

test('a short slip inside the allowed share of frames passes', () => {
  const slip = riding.map((f, i) => (i >= 28 ? { t: f.t, box: [f.box[0] + 300, f.box[1], f.box[2], f.box[3]] } : f));
  assert.deepEqual(checkHighlights(doc, [{ id: 'h', track: 'harvester-1', frames: slip }], th), []);
});

test('a track the file does not hold, and a range with no tracked frames, are errors that say so', () => {
  const none = checkHighlights(doc, [{ id: 'h', track: 'tank-9', box: [0, 0, 5, 5], from: 0, to: 1 }], th);
  assert.match(none[0].evidence, /no track "tank-9"/);
  assert.match(none[0].evidence, /harvester-1/);
  const late = checkHighlights(doc, [{ id: 'h', track: 'harvester-1', box: [0, 0, 5, 5], from: 50, to: 52 }], th);
  assert.match(late[0].evidence, /no tracked frames/);
});

test('boxes in a track of another size are scaled to the highlight size space (box space = the track file width and height)', () => {
  const half = { ...doc, width: 960, height: 540, tracks: [{ id: 'harvester-1', frames: frames.map((f) => ({ t: f.t, box: f.box.map((v) => v / 2) })) }] };
  assert.deepEqual(checkHighlights(half, [{ id: 'h', track: 'harvester-1', frames: riding.map((f) => ({ t: f.t, box: f.box.map((v) => v / 2) })) }], th), []);
});

test('readTrackFile and shotHighlights: from a shot props, relative to the video folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'track-'));
  fs.writeFileSync(path.join(dir, 'h.track.json'), JSON.stringify(doc));
  const shot = { name: 'ring-shot', composition: 'Focus', props: { trackFile: 'h.track.json', highlights: [{ id: 'ring', track: 'harvester-1', from: 0, to: 3, box: [100, 400, 200, 100] }] } };
  assert.equal(shotHighlights(shot).highlights.length, 1);
  assert.equal(readTrackFile(shotHighlights(shot).trackFile, dir).tracks[0].id, 'harvester-1');
  assert.throws(() => readTrackFile('nope.json', dir), /nope\.json/);
  assert.equal(shotHighlights({ props: {} }), null);
});
