import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { norm, searchWindow, sightings, judge } from '../lib/verify.mjs';

test('norm: case, spacing, quotes, dashes and bullets do not matter', () => {
  assert.equal(norm('  That was my  GUESS\nand it’s “wrong” — ok • 7/7 '), 'that was my guess and it\'s "wrong" - ok 7/7');
});

test('cut list carries verify texts and the search window', () => {
  const cut = readCut({
    media: { B: '/m/b.mp4' },
    beats: [
      { label: 'judge', src: 'B', in: '1:34:12', dur: 10, verify: 'passed: 7 of 7', search: 90 },
      { label: 'two', src: 'B', in: 5, dur: 2, verify: ['a', 'b'] },
      { label: 'card', placeholder: 4 },
    ],
  });
  assert.deepEqual(cut.beats[0].verify, ['passed: 7 of 7']);
  assert.equal(cut.beats[0].searchSec, 90);
  assert.deepEqual(cut.beats[1].verify, ['a', 'b']);
  assert.equal(cut.beats[2].verify, undefined);
  assert.throws(() => readCut({ media: { B: '/b' }, beats: [{ label: 'x', src: 'B', in: 0, dur: 1, verify: [''] }] }), /verify must be/);
});

test('search window: around the clip, never before 0, default when unset', () => {
  assert.deepEqual(searchWindow({ inSec: 100, durSec: 10 }, 20), { from: 80, to: 130 });
  assert.deepEqual(searchWindow({ inSec: 5, durSec: 10, searchSec: 60 }, 20), { from: 0, to: 75 });
});

const samples = [
  { t: 10, lines: ['research', 'Next I am'] },
  { t: 11, lines: ['That was my guess and it', 'was wrong, so I am dropping it.'] },
  { t: 12, lines: ['That was my guess and it was wrong'] },
  { t: 20, lines: ['passed: 7 of 7'] },
];

test('sightings: text found across wrapped lines, first and last time', () => {
  assert.deepEqual(sightings(samples, 'that was my guess and it was wrong'), { first: 11, last: 12 });
  assert.equal(sightings(samples, 'not there'), null);
});

test('judge: ok inside the clip, moved with a suggested in, missing, unchecked', () => {
  assert.equal(judge({ inSec: 10, durSec: 5, verify: ['my guess'] }, samples).status, 'ok');
  const moved = judge({ inSec: 30, durSec: 5, verify: ['passed: 7 of 7'] }, samples);
  assert.equal(moved.status, 'moved');
  assert.equal(moved.suggestIn, 19);
  assert.equal(judge({ inSec: 10, durSec: 5, verify: ['my guess', 'nope'] }, samples).status, 'missing');
  assert.equal(judge({ inSec: 10, durSec: 5 }, samples).status, 'unchecked');
  // a text that shows up before the clip but is still on screen during it is fine
  assert.equal(judge({ inSec: 12, durSec: 3, verify: ['my guess'] }, samples).status, 'ok');
});

import { beatKey } from '../verify.mjs';

test('beatKey: same beat same key, any input that changes the verdict changes it', () => {
  const stat = { size: 10, mtimeMs: 5 };
  const base = { src: 'A', inSec: 1, durSec: 2, verify: ['x'] };
  const k = (b = {}, o = {}) => beatKey({ ...base, ...b }, { stat, voiced: false, stepSec: 1, searchSec: 20, languages: [], ...o });
  assert.equal(k(), k());
  assert.notEqual(k(), k({ inSec: 2 }));
  assert.notEqual(k(), k({ durSec: 3 }));
  assert.notEqual(k(), k({ verify: ['y'] }));
  assert.notEqual(k(), k({}, { voiced: true }));
  assert.notEqual(k(), k({}, { stat: { size: 11, mtimeMs: 5 } }));
  assert.notEqual(k(), k({}, { stat: { size: 10, mtimeMs: 6 } }));
  assert.equal(k({ label: 'renamed', scene: 's' }), k());
});
