// replayed-footage-family: the same moment through another key of one recording (a crop variant) or through the
// other player's camera (R13G then R13C, one game clock). Owner, 2026-12-14, ai-vs-ai-rts C295: "repeating moments".
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkReplayFamily, familyOf } from '../lib/qa-replay.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const media = {
  R12C: '/o/R12C/round12-claude-follow.mp4', R12Cc158: '/o/R12C/round12-claude-follow.mp4',
  R13C: '/o/R13C/round13-claude-follow.mp4', R13G: '/o/R13G/round13-chatgpt-follow.mp4',
  R5C: '/c/round5-claude/follow.mp4', R5G: '/c/round5-chatgpt/follow.mp4', R5BG: '/o/R5BG/round5b-chatgpt-follow.mp4',
};
const beat = (n, src, inSec, durSec, extra = {}) => ({ n, src, inSec, durSec, speed: 1, ...extra });

test('replayed-footage-family is a known rule name', () => assert.ok(RULES.includes('replayed-footage-family')));

test('the two cameras and the crop keys of one round share a family; another round does not', () => {
  assert.equal(familyOf('R13C', media).fam, familyOf('R13G', media).fam);
  assert.equal(familyOf('R12C', media).fam, familyOf('R12Cc158', media).fam);
  assert.equal(familyOf('R5C', media).fam, familyOf('R5G', media).fam);
  assert.notEqual(familyOf('R13C', media).fam, familyOf('R12C', media).fam);
  assert.notEqual(familyOf('R5G', media).fam, familyOf('R5BG', media).fam);
});

test('a crop variant of the same stretch is flagged as an error on the later beat', () => {
  const r = checkReplayFamily([beat(1, 'R12Cc158', 188.2, 8), beat(2, 'R12C', 193.1, 4.9)], { media }, { minSec: 0.3 });
  assert.deepEqual(r.map((f) => [f.beat, f.rule, f.severity]), [[2, 'replayed-footage-family', 'error']]);
  assert.match(r[0].evidence, /beat 1/);
});

test('the other camera on the same stretch is flagged; a different stretch, a refrain and one key are not', () => {
  assert.deepEqual(checkReplayFamily([beat(1, 'R13G', 139.5, 8), beat(2, 'R13C', 137.5, 3.6)], { media }, { minSec: 0.3 }).map((f) => f.beat), [2]);
  assert.deepEqual(checkReplayFamily([beat(1, 'R13G', 139.5, 8), beat(2, 'R13C', 150, 3)], { media }, { minSec: 0.3 }), []);
  assert.deepEqual(checkReplayFamily([beat(1, 'R13G', 139.5, 8), beat(2, 'R13C', 140, 3, { refrain: true })], { media }, { minSec: 0.3 }), []);
  assert.deepEqual(checkReplayFamily([beat(1, 'R13G', 139.5, 8), beat(2, 'R13G', 140, 3)], { media }, { minSec: 0.3 }), []);
});
