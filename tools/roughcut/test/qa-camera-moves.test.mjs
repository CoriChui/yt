// camera-reversal, camera-no-cause, camera-budget: owner, 2026-12-10, ai-vs-ai-rts C41 "a lot of fast repeated push in and
// outs and camera jerks". The glitch fixture is the shape of the RA2 R1Story shots (props.cam keys, props.fly, push events).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { cameraMoves, checkCameraMoves } from '../lib/qa-camera-moves.mjs';

const th = DEFAULT_QA.cameraMoves;
const item = (props, part = 'p', name = 's1') => ({ beat: 5, shot: { name, composition: 'R1Story', part, props } });
const rules = (f) => f.map((x) => x.rule);

test('the rules are known and the settings are in config', () => {
  for (const r of ['camera-reversal', 'camera-no-cause', 'camera-budget']) assert.ok(RULES.includes(r), r);
  assert.deepEqual([th.reversalSec, th.maxFlies, th.maxPushIns], [3, 2, 3]);
});

test('a push-in, a push-out and a push-in again within 3 s each is flagged as reversal', () => {
  const props = { cam: [{ t: 0, s: 1 }, { t: 1, s: 1.5, dur: 1, cause: 'a' }, { t: 2.5, s: 1, dur: 1, cause: 'b' }, { t: 4, s: 1.5, dur: 1, cause: 'c' }] };
  const f = checkCameraMoves([item(props)], {}, th);
  assert.equal(rules(f).filter((r) => r === 'camera-reversal').length, 2);
  assert.match(f[0].evidence, /push-in at 1 s then push-out at 2.5 s/);
});

test('a jump back to wide right before a push (the RA2 whip) counts as a reversal too', () => {
  const props = { cam: [{ t: 0, s: 1 }, { t: 0.05, s: 1.5, dur: 1.7 }, { t: 2.8, s: 1 }, { t: 3.5, s: 1.5, dur: 1.7 }] };
  assert.ok(rules(checkCameraMoves([item(props)], {}, th)).includes('camera-reversal'));
});

test('a clean shot passes: one push with a cause, then a hold', () => {
  const props = { cam: [{ t: 0, s: 1 }, { t: 1, s: 1.5, dur: 1, cause: 'the base is what the voice names' }] };
  assert.deepEqual(checkCameraMoves([item(props)], {}, th), []);
});

test('opposite moves more than 3 s apart are not a reversal', () => {
  const props = { cam: [{ t: 0, s: 1 }, { t: 1, s: 1.5, dur: 1, cause: 'a' }, { t: 5, s: 1, dur: 1, cause: 'b' }] };
  assert.deepEqual(rules(checkCameraMoves([item(props)], {}, th)), []);
});

test('a camera move, fly or push event with no cause is flagged and the evidence names it', () => {
  const props = { cam: [{ t: 1, s: 1.5, dur: 1 }], fly: [{ t: 3, from: 'a', to: 'b' }], events: [{ k: 'push', t: 6, end: 8 }] };
  const f = checkCameraMoves([item(props)], {}, th);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'camera-no-cause');
  assert.match(f[0].evidence, /3 camera moves/);
  assert.match(f[0].evidence, /in at 1 s, fly at 3 s, push at 6 s/);
});

test('a part with 3 flies is over budget, 2 flies is not', () => {
  const fly = (t) => ({ t, from: 'a', to: 'b', cause: 'c' });
  const two = [item({ fly: [fly(1), fly(5)] }, 'intro', 'a'), item({}, 'intro', 'b')];
  assert.deepEqual(rules(checkCameraMoves(two, {}, th)), []);
  const three = [item({ fly: [fly(1), fly(5)] }, 'intro', 'a'), item({ fly: [fly(2)] }, 'intro', 'b')];
  const f = checkCameraMoves(three, {}, th);
  assert.deepEqual(rules(f), ['camera-budget']);
  assert.match(f[0].evidence, /part "intro" has 3 flies/);
});

test('a part with 4 animated push-ins is over budget; the budget is per part and configurable', () => {
  const push = (t) => ({ t, s: 1 + t / 10, dur: 1, cause: 'c' });
  const shots = [item({ cam: [push(1), push(5)] }, 'r1', 'a'), item({ cam: [push(2), push(6)] }, 'r1', 'b')];
  assert.deepEqual(rules(checkCameraMoves(shots, {}, th)), ['camera-budget']);
  assert.deepEqual(rules(checkCameraMoves(shots, {}, { ...th, maxPushIns: 5 })), []);
  const other = [item({ cam: [push(1), push(5)] }, 'r1', 'a'), item({ cam: [push(2), push(6)] }, 'r2', 'b')];
  assert.deepEqual(rules(checkCameraMoves(other, {}, th)), []);
});

test('composition defaults count, and small scale changes are not moves', () => {
  assert.equal(cameraMoves({ composition: 'R1Story', props: {} }, { R1Story: { cam: [{ t: 1, s: 1.5, dur: 1 }] } }, th).length, 1);
  assert.equal(cameraMoves({ props: { cam: [{ t: 1, s: 1.03, dur: 1 }] } }, {}, th).length, 0);
});
