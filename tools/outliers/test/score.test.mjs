import assert from 'node:assert/strict';
import { test } from 'node:test';

import { median, isLongForm, baseline, rank, earliest } from '../lib/score.mjs';

test('median: odd, even, empty, ignores non-numbers', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([5, NaN, undefined, 1, 3]), 3);
});

test('long-form: Shorts and unknown lengths are out', () => {
  assert.equal(isLongForm({ duration: 45, view_count: 9 }), false);
  assert.equal(isLongForm({ duration: null, view_count: 9 }), false);
  assert.equal(isLongForm({ duration: 600, view_count: null }), false);
  assert.equal(isLongForm({ duration: 600, view_count: 9 }), true);
});

const vids = (views) => views.map((v, i) => ({ id: `v${i}`, view_count: v, duration: 600 }));

test('baseline: median of long-form uploads, null when too few', () => {
  assert.deepEqual(baseline([...vids([10, 20, 30, 40, 50]), { view_count: 1e9, duration: 30 }]), { median: 30, videos: 5 });
  assert.equal(baseline(vids([10, 20])), null);
});

test('baseline: skips the newest uploads, which have not collected views yet', () => {
  // newest first: two fresh uploads with tiny counts would drag the median down
  const list = vids([3, 5, 100, 110, 120, 130, 140]);
  assert.equal(baseline(list).median, 110);
  assert.equal(baseline(list, { skipNewest: 2 }).median, 120);
});

test('rank: channels above maxFollowers are left out', () => {
  const baselines = new Map([['BIG', { median: 10, followers: 40e6 }], ['A', { median: 1000, followers: 5000 }]]);
  const hits = [
    { id: 'big', channel_id: 'BIG', view_count: 1e6, duration: 900, query: 'q' },
    { id: 'a', channel_id: 'A', view_count: 50000, duration: 900, query: 'q' },
  ];
  assert.deepEqual(rank(hits, baselines, { maxFollowers: 5e6 }).map((h) => h.id), ['a']);
});

test('rank: views over channel median, filters, merges duplicate hits across queries', () => {
  const baselines = new Map([['A', { median: 10000 }], ['B', { median: 1000000 }], ['C', null]]);
  const hits = [
    { id: 'x', channel_id: 'A', view_count: 500000, duration: 900, query: 'q1' },
    { id: 'x', channel_id: 'A', view_count: 500000, duration: 900, query: 'q2' },
    { id: 'y', channel_id: 'B', view_count: 2000000, duration: 900, query: 'q1' },
    { id: 'z', channel_id: 'C', view_count: 900000, duration: 900, query: 'q1' },
    { id: 'short', channel_id: 'A', view_count: 900000, duration: 50, query: 'q1' },
    { id: 'small', channel_id: 'A', view_count: 5000, duration: 900, query: 'q1' },
  ];
  const r = rank(hits, baselines);
  assert.deepEqual(r.map((h) => h.id), ['x', 'y']);
  assert.equal(r[0].score, 50);
  assert.deepEqual(r[0].queries, ['q1', 'q2']);
});

test('earliest: oldest first from a newest-first list, Shorts skipped', () => {
  const list = [{ id: 'new', view_count: 300, duration: 600 }, { id: 's', view_count: 1, duration: 20 }, { id: 'mid', view_count: 200, duration: 600 }, { id: 'old', view_count: 100, duration: 600 }];
  const e = earliest(list, 2);
  assert.deepEqual(e.map((x) => x.id), ['old', 'mid']);
  assert.equal(e[0].score, 0.5);
});

test('rank: a hit with no view count is never ranked, even with minViews 0', () => {
  const hits = [
    { id: 'a', channel_id: 'c', view_count: null, duration: 600, query: 'q' },
    { id: 'b', channel_id: 'c', view_count: undefined, duration: 600, query: 'q' },
    { id: 'c', channel_id: 'c', view_count: 500, duration: 600, query: 'q' },
  ];
  const out = rank(hits, new Map([['c', { median: 100 }]]), { minViews: 0, minDurationSec: 180 });
  assert.deepEqual(out.map((r) => r.id), ['c']);
});

test('baseline leaves out the excluded ids', () => {
  const list = vids([100, 100, 100, 100, 100, 9000]);
  assert.deepEqual(baseline(list, { exclude: new Set(['v5']) }), { median: 100, videos: 5 });
});
