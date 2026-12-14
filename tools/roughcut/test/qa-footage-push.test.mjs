// footage-push: a footage beat must not carry a slow push (fx.drift) over the config's motion.drift.
// Owner, 2026-12-14, ai-vs-ai-rts C295: "slow zoom-ins on footage", and at each cut the camera "bounces back".
// Cause: fx.drift 0.06 on 105 footage beats, used only to force the Focus render that crops the sidebar.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkFootagePush } from '../lib/qa-footage-push.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const b = (n, fx, extra = {}) => ({ n, kind: 'clip', footage: true, fx, start: n * 3, ...extra });

test('footage-push is a known, waivable rule name', () => assert.ok(RULES.includes('footage-push')));

test('a drift over the config drift on footage is an error naming the beat and its time', () => {
  const r = checkFootagePush([b(1, { drift: 0.06 }), b(2, {})], { drift: 0 });
  assert.deepEqual(r.map((f) => [f.beat, f.rule, f.severity]), [[1, 'footage-push', 'error']]);
  assert.match(r[0].evidence, /0\.06/);
  assert.match(r[0].evidence, /0:03/);
});

test('an empty fx (the sidebar crop alone), no fx, a drift within the config cap and a designed shot pass', () => {
  assert.deepEqual(checkFootagePush([b(1, {}), b(2, undefined), b(3, { drift: 0.006 }), b(4, { drift: 0.06 }, { footage: false })], { drift: 0.006 }), []);
});

test('the config drift defaults to 0', () => {
  assert.deepEqual(checkFootagePush([b(1, { drift: 0.01 })]).map((f) => f.beat), [1]);
});
