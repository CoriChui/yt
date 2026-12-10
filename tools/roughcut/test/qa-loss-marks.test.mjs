// loss-mark-pile and loss-mark-on-building: owner, 2026-12-10, ai-vs-ai-rts C34, about 15 red X marks piled over buildings.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { checkLossMarks, lossMarks, peakOnScreen } from '../lib/qa-loss-marks.mjs';

const th = DEFAULT_QA.lossMarks;
const x = (t, p, end = t + 1) => ({ k: 'ping', t, end, n: 0, p, xAts: [t], xd: 22 });
const item = (props) => ({ beat: 9, shot: { name: 'r1b2', composition: 'R1Story', props } });

test('the rules are known and the cap is 3', () => {
  for (const r of ['loss-mark-pile', 'loss-mark-on-building']) assert.ok(RULES.includes(r), r);
  assert.equal(th.maxOnScreen, 3);
});

test('15 X marks landing close together are flagged, with the peak and the time', () => {
  const events = Array.from({ length: 15 }, (_, i) => x(10 + i * 0.1, [100 + i * 30, 300]));
  const f = checkLossMarks([item({ events })], {}, th);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'loss-mark-pile');
  assert.match(f[0].evidence, /10 X loss marks are on screen at once at 10\.9 s \(at most 3\), 15 in the shot/);
});

test('3 at once is fine, a 4th while 3 are up is not, a 4th after they are gone is fine', () => {
  const three = [x(1, [1, 1]), x(1.2, [2, 2]), x(1.4, [3, 3])];
  assert.deepEqual(checkLossMarks([item({ events: three })], {}, th), []);
  assert.equal(checkLossMarks([item({ events: [...three, x(1.6, [4, 4])] })], {}, th).length, 1);
  assert.deepEqual(checkLossMarks([item({ events: [...three, x(2.5, [4, 4])] })], {}, th), []);
});

test('minimap loss marks and several xAts in one ping all count', () => {
  const events = [{ k: 'ping', t: 5, end: 6, n: 0, p: [1, 1], xAts: [5, 5, 5] }, { k: 'mping', loss: true, t: 5.2, end: 6 }];
  assert.equal(peakOnScreen(lossMarks({ events }, th)).count, 4);
  assert.equal(checkLossMarks([item({ events })], {}, th).length, 1);
  assert.equal(lossMarks({ events: [{ k: 'mping', t: 1, end: 2 }] }, th).length, 0);
});

test('an X over a standing building is flagged; an X on open ground, or after the building fell, is not', () => {
  const buildings = [{ box: [200, 200, 100, 80], from: 0, to: 20 }];
  const on = checkLossMarks([item({ buildings, events: [x(5, [250, 240])] })], {}, th);
  assert.deepEqual(on.map((f) => f.rule), ['loss-mark-on-building']);
  assert.match(on[0].evidence, /at 5 s, 250,240/);
  assert.deepEqual(checkLossMarks([item({ buildings, events: [x(5, [400, 240])] })], {}, th), []);
  assert.deepEqual(checkLossMarks([item({ buildings, events: [x(25, [250, 240])] })], {}, th), []);
  // the X box counts: a mark just beside the edge still touches it
  assert.equal(checkLossMarks([item({ buildings, events: [x(5, [190, 240])] })], {}, th).length, 1);
  // centre-based building boxes
  assert.equal(checkLossMarks([item({ buildings: [{ p: [250, 240], w: 100, h: 80 }], events: [x(5, [250, 240])] })], {}, th).length, 1);
});

test('without building data only the count rule runs', () => {
  assert.deepEqual(checkLossMarks([item({ events: [x(5, [250, 240])] })], {}, th), []);
});
