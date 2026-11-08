import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { isRising, risingSignals } from '../../src/hooks/rising.js';
import { upsertSignal } from '../../src/hooks/types.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

describe('isRising', () => {
  it('3x the source median within 48h rises', () => {
    expect(isRising({ score: 300, firstSeen: ago(10), source: 'hn' }, 100, NOW)).toBe(true);
  });
  it('2.5x does not', () => {
    expect(isRising({ score: 250, firstSeen: ago(10), source: 'hn' }, 100, NOW)).toBe(false);
  });
  it('older than 48h does not', () => {
    expect(isRising({ score: 900, firstSeen: ago(60), source: 'hn' }, 100, NOW)).toBe(false);
  });
  it('a fresh release rises with no median', () => {
    expect(isRising({ score: 1, firstSeen: ago(5), source: 'release' }, null, NOW)).toBe(true);
  });
  it('reddit is a chart: new in the top 5 of hot rises once the subreddit has history', () => {
    expect(isRising({ score: 21, firstSeen: ago(5), source: 'reddit' }, null, NOW, true)).toBe(true);
    expect(isRising({ score: 20, firstSeen: ago(5), source: 'reddit' }, null, NOW, true)).toBe(false);
    expect(isRising({ score: 25, firstSeen: ago(5), source: 'reddit' }, null, NOW, false)).toBe(false);
  });
  it('a game new to the chart rises only once the chart has history', () => {
    expect(isRising({ score: 90, firstSeen: ago(5), source: 'steam' }, 90, NOW, true)).toBe(true);
    expect(isRising({ score: 90, firstSeen: ago(5), source: 'steam' }, 90, NOW, false)).toBe(false);
  });
});

describe('risingSignals', () => {
  beforeEach(() => freshDb());

  it('ranks top-tier releases first, then by multiple, then chart entries', () => {
    const old = new Date(NOW.getTime() - 72 * 3600_000);
    for (let i = 0; i < 5; i++) upsertSignal({ id: `hn:o${i}`, source: 'hn', url: 'u', title: 'o', score: 100 }, old);
    upsertSignal({ id: 'reddit:gamedev:o1', source: 'reddit', url: 'u', title: 'o', score: 25 }, old);
    upsertSignal({ id: 'hn:new', source: 'hn', url: 'u', title: 'big hn', score: 500 }, NOW);
    upsertSignal({ id: 'hn:meh', source: 'hn', url: 'u', title: 'normal hn', score: 120 }, NOW);
    upsertSignal({ id: 'reddit:gamedev:new', source: 'reddit', url: 'u', title: 'top of gamedev', score: 24 }, NOW);
    upsertSignal({ id: 'reddit:singularity:new', source: 'reddit', url: 'u', title: 'no history yet', score: 25 }, NOW);
    upsertSignal({ id: 'release:x', source: 'release', url: 'u', title: 'lab model', score: 1, tier: 'top' }, NOW);
    const r = risingSignals(NOW);
    expect(r.map((s) => s.id)).toEqual(['release:x', 'hn:new', 'reddit:gamedev:new']);
    expect(r[1].multiple).toBe(5);
  });
});
