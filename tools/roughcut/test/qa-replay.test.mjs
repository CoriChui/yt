// replayed-footage: the same source frames must not play in two beats.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkReplay, replayedRanges } from '../lib/qa-replay.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, project, skip, only } from './qa-rules-helpers.mjs';

const beat = (n, src, inSec, durSec, extra = {}) => ({ n, src, inSec, durSec, speed: 1, ...extra });

test('two beats that cover the same stretch of one recording overlap; other recordings and short touches do not', () => {
  const r = replayedRanges([beat(1, 'A', 0, 4), beat(2, 'A', 3, 4), beat(3, 'B', 0, 4), beat(4, 'A', 6.9, 2)], 0.3);
  assert.deepEqual(r, [{ a: 1, b: 2, src: 'A', from: 3, to: 4 }]);
});

test('a beat covers its source length whatever its speed: back to back beats at another speed do not overlap', () => {
  assert.deepEqual(replayedRanges([beat(1, 'A', 0, 2.4, { speed: 1.25 }), beat(2, 'A', 2.4, 2.4, { speed: 1.25 })], 0.3), []);
  assert.deepEqual(replayedRanges([beat(1, 'A', 0, 2, { speed: 0.5 }), beat(2, 'A', 1.5, 1, { speed: 0.5 })], 0.3), [{ a: 1, b: 2, src: 'A', from: 1.5, to: 2 }]);
});

test('the later beat is flagged as a warning, naming both; a refrain is let through; the minimum comes from config', () => {
  const flags = checkReplay([beat(1, 'A', 0, 4), beat(2, 'A', 3, 4)], { minSec: 0.3 });
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[2, 'replayed-footage', 'warn']]);
  assert.match(flags[0].evidence, /beat 2 plays A from 3 to 4 s, the same frames as beat 1/);
  assert.deepEqual(checkReplay([beat(1, 'A', 0, 4), beat(2, 'A', 3, 4, { refrain: true })], { minSec: 0.3 }), []);
  assert.deepEqual(checkReplay([beat(1, 'A', 0, 4), beat(2, 'A', 3, 4)], { minSec: 1.5 }), []);
  assert.deepEqual(checkReplay([{ n: 1, src: 'A' }, { n: 2 }], { minSec: 0.3 }), []);
});

test('replayed-footage is a known rule name', () => assert.ok(RULES.includes('replayed-footage')));

test('the gate flags replayed footage as a warning and a waiver lets it through', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
    { scene: 'S2', label: 'Two', src: 'A', in: 2, dur: 3, qa: { allow: ['recording-rewind'], why: 'the replay is the point of this fixture; the rewind rule is tested in qa-jerk' } },
  ] });
  const r = await gate(p);
  const hit = only(r, 'replayed-footage');
  assert.deepEqual(hit.map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.equal(r.ok, true);
  // a --changed run of only the earlier beat still has it: the rule is worked out for the whole cut
  const again = await gate(p, { gate: false, changed: true });
  assert.equal(only(again, 'replayed-footage').length, 1);
  p.raw.beats[1].qa = { allow: ['replayed-footage', 'recording-rewind'], why: 'the same second is the callback' };
  p.write(p.raw);
  const w = await gate(p);
  assert.deepEqual(only(w, 'replayed-footage'), []);
});
