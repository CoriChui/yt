import assert from 'node:assert/strict';
import test from 'node:test';

import { bunchedReveals } from '../lib/reveals.mjs';

test('an even reveal schedule passes', () => {
  assert.deepEqual(bunchedReveals({ rows: [{ at: 1 }, { at: 2 }, { at: 3.1 }, { at: 4 }] }), []);
});

test('a long hold followed by a burst is found, with the list path and the ratio', () => {
  const found = bunchedReveals({ title: 'x', rows: [{ label: 'a', at: 1 }, { label: 'b', at: 2.9 }, { label: 'c', at: 4.6 }, { label: 'd', at: 5 }, { label: 'e', at: 5.4 }] });
  assert.equal(found.length, 1);
  assert.equal(found[0].path, 'rows');
  assert.ok(found[0].ratio > 3);
});

test('short lists, lists without times and same-time items are left alone', () => {
  assert.deepEqual(bunchedReveals({ a: [{ at: 1 }, { at: 9 }] }), []);
  assert.deepEqual(bunchedReveals({ a: [{ x: 1 }, { x: 2 }, { x: 3 }] }), []);
  assert.deepEqual(bunchedReveals({ a: [{ at: 1 }, { at: 1 }, { at: 2 }] }), []);
});
