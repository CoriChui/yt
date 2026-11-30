// chapter-ahead: the picture must not show a later chapter of its film than the voice names.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkChapterAhead } from '../lib/qa-chapter-ahead.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const th = { spans: { f: [
  { name: 'polish', from: 0, to: 20, words: ['polish', 'smallest mistakes'] },
  { name: 'speed', from: 20, to: 40, words: ['speed', 'fast'] },
] } };
const beat = (n, inSec, voice, extra = {}) => ({ n, src: 'f', inSec, durSec: 4, speed: 1, voice, ...extra });

test('a beat that names the first chapter but plays the second is flagged (the beat 49 kind)', () => {
  const f = checkChapterAhead([beat(49, 25.8, 'Remotion makes the smallest mistakes, so it wins on polish.')], th);
  assert.deepEqual(f.map((x) => [x.beat, x.rule, x.severity]), [[49, 'chapter-ahead', 'warn']]);
  assert.match(f[0].evidence, /shows "speed" of f .* names "polish"/);
});

test('the right chapter, a voice that names the shown chapter, no voice, or no spans are let through', () => {
  assert.deepEqual(checkChapterAhead([beat(1, 5, 'it wins on polish')], th), []);
  assert.deepEqual(checkChapterAhead([beat(2, 25, 'polish and speed')], th), []);
  assert.deepEqual(checkChapterAhead([beat(3, 25, '')], th), []);
  assert.deepEqual(checkChapterAhead([beat(4, 25, 'polish')], { spans: {} }), []);
});

test('a speed never moves the middle of the range (durSec is source time); the rule is registered so it can be waived', () => {
  assert.equal(checkChapterAhead([beat(1, 17, 'polish', { speed: 2 })], th).length, 0);
  assert.equal(checkChapterAhead([beat(1, 18.5, 'polish', { speed: 0.5 })], th).length, 1);
  assert.ok(RULES.includes('chapter-ahead'));
});
