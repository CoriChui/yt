import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBackdropEvent, backdropItems } from '../lib/qa-backdrop-event.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

test('a result card whose backdrop is from before the event it reports warns', () => {
  const [f] = checkBackdropEvent([{ beat: 49, name: 'dogs result', backdropAt: '8:30', eventAt: '8:41' }]);
  assert.equal(f.rule, 'backdrop-before-event');
  assert.equal(f.severity, 'warn');
  assert.match(f.evidence, /event at game 8:41 .* backdrop is from game 8:30, 11 s earlier/);
});

test('a backdrop after the event, within tolerance, or with one field missing passes', () => {
  assert.equal(checkBackdropEvent([{ beat: 1, backdropAt: 600, eventAt: 521 }]).length, 0);
  assert.equal(checkBackdropEvent([{ beat: 1, backdropAt: '8:40.8', eventAt: '8:41' }]).length, 0);
  assert.equal(checkBackdropEvent([{ beat: 1, backdropAt: 500 }]).length, 0);
  assert.equal(checkBackdropEvent([{ beat: 1, eventAt: 500 }]).length, 0);
});

test('a value that is not a game time is named', () => {
  const [f] = checkBackdropEvent([{ beat: 3, backdropAt: 'later', eventAt: 10 }]);
  assert.match(f.evidence, /not a game time/);
});

test('backdropItems reads the beat fields and the motion shot props, the beat winning', () => {
  const shotFor = new Map([[2, { props: { backdropAt: 100, eventAt: 200 } }], [3, { props: { backdropAt: 1 } }]]);
  const beats = [{ n: 1, label: 'a', raw: { backdropAt: 5, eventAt: 9 } }, { n: 2, label: 'b', raw: {} }, { n: 3, label: 'c', raw: { eventAt: 7 } }, { n: 4, label: 'd', raw: {} }];
  const items = backdropItems(beats, shotFor);
  assert.deepEqual(items.map((i) => [i.beat, i.backdropAt, i.eventAt]), [[1, 5, 9], [2, 100, 200], [3, 1, 7]]);
  assert.equal(checkBackdropEvent(items).length, 3);
});

test('backdrop-before-event is a waivable rule', () => {
  assert.ok(RULES.includes('backdrop-before-event'));
});
