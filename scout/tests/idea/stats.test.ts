import { describe, it, expect } from 'vitest';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { day28, nicheStats, percentile, shareByAge } from '../../src/idea/stats.js';
import { growthOutlook } from '../../src/idea/outlook.js';
import type { NicheStats, NicheVideo } from '../../src/idea/types.js';

const cfg = loadIdeaConfig();
const NOW = new Date('2026-11-10T00:00:00Z');
const AGE28 = '2026-10-13';

const vid = (id: string, views: number, subs: number | null, extra: Partial<NicheVideo> = {}): NicheVideo => ({
  id, title: id, channel: id, channelId: id, subs, views, durationS: 600, uploadDate: AGE28,
  likes: views * 0.04, comments: views * 0.005, channelMedian: 1000, score: views / 1000, queries: ['q'], ...extra,
});

/** 12 small-channel videos (1k to 12k views), 3 hidden, one tiny channel's 10x hit, 4 from big channels. */
function fixture(smallCount = 12): NicheVideo[] {
  const small = Array.from({ length: smallCount }, (_, i) => vid(`s${i}`, 1000 * (i + 1), 2000 + 500 * i));
  const hidden = [1, 2, 3].map((i) => vid(`h${i}`, 500, null, { score: 0.5 }));
  const tiny = vid('tiny', 10000, 500);
  const big = [1, 2, 3, 4].map((i) => vid(`b${i}`, 100000, 50000, { channelMedian: 50000, score: 2 }));
  return [...small, ...hidden, tiny, ...big];
}

describe('shareByAge and day28', () => {
  it('reads the decay curve, in between and past the ends', () => {
    expect(shareByAge(7, cfg.decay.points)).toBe(0.6);
    expect(shareByAge(17.5, cfg.decay.points)).toBeCloseTo(0.8);
    expect(shareByAge(2000, cfg.decay.points)).toBe(1.6);
    expect(shareByAge(0.2, cfg.decay.points)).toBe(0.25);
  });
  it('scales views to day 28', () => {
    expect(day28(600, 7, cfg)).toBe(1000);
    expect(day28(1000, 28, cfg)).toBe(1000);
  });
});

describe('percentile', () => {
  it('interpolates, and is null for no data', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([], 0.5)).toBeNull();
  });
});

describe('nicheStats', () => {
  it('counts small channels only between 1k and 10k subscribers, leaving hidden counts out', () => {
    // the plain winnerX count: a channel without smallWin (fair-bars.test.ts covers the bar)
    const s = nicheStats(fixture(), { ...cfg, smallWin: undefined }, NOW);
    expect(s.n).toBe(20);
    expect(s.hiddenSubs).toBe(3);
    expect(s.small).toBe(12);
    expect(s.smallWinners).toBe(10);
    expect(s.winners).toBe(11);
    expect(s.breakoutShare).toBeCloseTo(10 / 12);
    expect(s.thin).toBe(false);
  });
  it('gives day-28 views of small channels and medians of the rest', () => {
    const s = nicheStats(fixture(), cfg, NOW);
    expect(s.day28).toEqual({ p25: 3750, p50: 6500, p75: 9250 });
    expect(s.viewsPerDay).toBeCloseTo(8000 / 28, 1);
    expect(s.likesPer1k).toBeCloseTo(40);
    expect(s.commentsPer1k).toBeCloseTo(5);
    expect(s.lengthMin).toBe(10);
  });
  it('leaves videos older than the decay curve out of the day-28 numbers', () => {
    const old = vid('old', 900000, 5000, { uploadDate: '2023-01-01' });
    expect(nicheStats([...fixture(), old], cfg, NOW).day28).toEqual(nicheStats(fixture(), cfg, NOW).day28);
    expect(nicheStats([...fixture(), old], cfg, NOW).small).toBe(13);
  });
  it('a niche with fewer than 12 small-channel videos is too thin', () => {
    expect(nicheStats(fixture(11), cfg, NOW).thin).toBe(true);
  });
  it('an empty sample gives nulls, not NaN', () => {
    const s = nicheStats([], cfg, NOW);
    expect(s).toMatchObject({ n: 0, small: 0, breakoutShare: null, thin: true, day28: null, viewsPerDay: null, likesPer1k: null, lengthMin: null });
  });
});

describe('growthOutlook', () => {
  const stats = (day: NicheStats['day28']): NicheStats => ({ ...nicheStats(fixture(), cfg, NOW), day28: day });
  it('gives views and a rough subscriber range, with how sure it is', () => {
    const o = growthOutlook(stats({ p25: 2000, p50: 5000, p75: 9000 }), cfg, 0);
    expect(o.views).toEqual({ low: 2000, high: 9000 });
    expect(o.subs).toEqual({ low: 1, high: 41, rough: true, source: cfg.subsPer1k.source });
    expect(o.confidence.n).toBe(12);
    expect(o.confidence.widthX).toBe(4.5);
    expect(o.confidence.low).toBe(true);
    expect(o.confidence.notes).toContain('a new channel usually lands below this range');
    expect(o.confidence.notes).toContain('low confidence: a ranking of niches, not a promise');
    expect(o.confidence.notes).toContain('search results favour videos that did well, so this range may read high');
  });
  it('after 3 checked forecasts it drops the low-confidence note, keeps the new-channel note', () => {
    const o = growthOutlook(stats({ p25: 2000, p50: 5000, p75: 9000 }), cfg, 3);
    expect(o.confidence.low).toBe(false);
    expect(o.confidence.notes).toEqual(['search results favour videos that did well, so this range may read high', 'a new channel usually lands below this range']);
  });
  it('a thin niche gives no range: too few small-channel videos', () => {
    const o = growthOutlook({ ...stats({ p25: 3000, p50: 6000, p75: 9000 }), small: 2, thin: true }, cfg, 0);
    expect(o.views).toBeNull();
    expect(o.subs).toBeNull();
    expect(o.confidence.notes).toContain('too few small-channel videos for a range: 2');
  });
  it('with no day-28 numbers both ranges are empty and the notes stay', () => {
    const o = growthOutlook(stats(null), cfg, 0);
    expect(o.views).toBeNull();
    expect(o.subs).toBeNull();
    expect(o.confidence.widthX).toBeNull();
    expect(o.confidence.notes.length).toBe(2);
  });
});
