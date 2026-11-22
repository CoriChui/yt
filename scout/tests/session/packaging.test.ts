import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';

vi.mock('../../src/yt/watchlist.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/watchlist.js')>();
  return { ...real, currentOutliers: vi.fn(() => []) };
});
import { currentOutliers, type Outlier } from '../../src/yt/watchlist.js';
import { findPitchByPrefix, queryPitches } from '../../src/pitch/store.js';
import { addPitches } from '../../src/session/add.js';
import { evidenceContext, resolveOutlierRef, resolveRef } from '../../src/session/evidence.js';
import { importOutliers, packagingOutlier, packagingOutliers } from '../../src/session/outliers.js';
import { linkShipped } from '../../src/session/shipped.js';

const NOW = new Date('2026-11-07T12:00:00Z');
let db: Db;

const finderRow = (id: string, score: number, over: Record<string, unknown> = {}) => ({
  id, title: `Finder ${id}`, channel: 'Chan', channel_id: 'UCx', view_count: 500000, duration: 600,
  query: 'q', queries: ['frame perfect', 'nes'], channelMedian: 5000, score, rank: 1, upload_date: '20260301', ...over,
});
const outlier = (videoId: string, ratio: number) => ({
  videoId, channelId: 'UC1', channelTitle: 'Chan', title: `Video ${videoId}`, views: 50000, subs: 1000, ratio,
  speed: 0, isShort: false, publishedAt: NOW.toISOString(),
}) as Outlier;
const pkg = (over: Record<string, unknown> = {}) => ({
  title: 'I Made AI Rebuild an NES Game Frame for Frame', thumbnail: 'Split screen, red EXACT stamp',
  query: 'frame perfect', outliers: ['o:aaa', 'o:bbb'], ...over,
});
const good = (over: Record<string, unknown> = {}) => ({
  title: 'AI agents rebuild an NES engine', build: 'Agents rebuild it.', whyNow: 'Retro is hot. Angle: exactness.',
  axes: ['entertaining'], evidence: ['q:ai builds nes'], scores: { entertaining: 4, useful: 3, trendy: 3 },
  effortDays: 5, trendLifeDays: 30, short: 'The first matching frame', promote: ['r/nesdev'], duplicateOf: null,
  packaging: pkg(), ...over,
});

beforeEach(() => {
  db = freshDb();
  vi.mocked(currentOutliers).mockReturnValue([]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  db.prepare(`INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES ('q', 'ai builds nes', ?, ?)`)
    .run(NOW.toISOString(), NOW.toISOString());
  importOutliers([finderRow('aaa', 40), finderRow('bbb', 12), finderRow('ccc', 7)], 'run-1', NOW);
});

describe('importOutliers', () => {
  it('stores finder rows by video id and overwrites a later import', () => {
    expect(importOutliers([finderRow('aaa', 99, { title: 'Newer' }), { title: 'no id' }], 'run-2', NOW)).toBe(1);
    const list = packagingOutliers(10);
    expect(list.map((o) => o.id)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(list[0]).toMatchObject({ title: 'Newer', score: 99, channel: 'Chan', views: 500000, source: 'run-2' });
  });

  it('keeps every search that found a video across imports', () => {
    importOutliers([finderRow('aaa', 50, { queries: ['ai horror game'] })], 'ai-horror-game', NOW);
    importOutliers([finderRow('aaa', 50, { queries: ['AI Horror Game', 'scary ai'] })], 'scary-ai', NOW);
    expect(packagingOutliers(10).find((o) => o.id === 'aaa')?.queries).toEqual(['frame perfect', 'nes', 'ai horror game', 'scary ai']);
  });

  it('packaging outliers older than 12 months or undated stay out of the pack list', () => {
    importOutliers([
      finderRow('y2022', 900, { upload_date: '20220601' }),
      finderRow('nodate', 800, { upload_date: null }),
      finderRow('recent', 1, { upload_date: '20261010' }),
    ], 'run', NOW);
    const ids = packagingOutliers(15, { now: NOW, maxAgeDays: 365 }).map((o) => o.id);
    expect(ids).toContain('recent');
    expect(ids).not.toContain('y2022');
    expect(ids).not.toContain('nodate');
    expect(packagingOutliers(15).map((o) => o.id)).toContain('y2022');
    expect(packagingOutlier('y2022')?.title).toBe('Finder y2022');
  });

  it('a gather import keeps a sweep row\'s score, channel median, upload date and source, and merges its searches', () => {
    importOutliers([finderRow('swp', 30, { channelMedian: 2000, upload_date: '20261110', queries: ['i made a game in'] })], 'sweep', NOW);
    importOutliers([finderRow('swp', 3, { channelMedian: 40000, upload_date: null, queries: ['ai game jam'] })], 'idea', NOW);
    expect(packagingOutlier('swp')).toMatchObject({
      score: 30, channelMedian: 2000, uploadDate: '2026-11-10', source: 'sweep', queries: ['i made a game in', 'ai game jam'],
    });
    importOutliers([finderRow('swp', 12, { channelMedian: 4000, upload_date: '20261110' })], 'sweep', NOW);
    expect(packagingOutlier('swp')).toMatchObject({ score: 12, channelMedian: 4000, source: 'sweep' });
  });

  it('an import never replaces a known upload date with none', () => {
    importOutliers([finderRow('aaa', 41, { upload_date: null })], 'run-2', NOW);
    expect(packagingOutlier('aaa')).toMatchObject({ score: 41, uploadDate: '2026-03-01' });
  });

  it('rejects input that is not an array', () => {
    expect(() => importOutliers({ id: 'x' }, 'run', NOW)).toThrow('outliers file must be a JSON array');
  });
});

describe('o: refs', () => {
  it('resolve to outlier evidence with the score, for packaging only', () => {
    expect(resolveRef('o:aaa', NOW)).toBeNull();
    expect(resolveOutlierRef('o:aaa', NOW, evidenceContext(NOW))).toMatchObject({
      kind: 'outlier', ref: 'aaa', url: 'https://www.youtube.com/watch?v=aaa', multiple: 40,
      label: 'Chan: Finder aaa (500,000 views, 40.0x usual)',
    });
    expect(resolveOutlierRef('o:zzz', NOW, evidenceContext(NOW))).toBeNull();
  });

  it('do not count as pitch evidence, so finder scores never inflate strength', () => {
    const [onlyO, mixed] = addPitches([good({ evidence: ['o:aaa'] }), good({ title: 'Mixed', evidence: ['o:aaa', 'q:ai builds nes'] })], NOW);
    expect(onlyO.status).toBe('rejected');
    expect(mixed.status).toBe('saved');
    const p = queryPitches('id = ?', [mixed.id])[0];
    expect(p.evidence.map((e) => e.kind)).toEqual(['search']);
    expect(p.strength).toBeLessThan(40);
  });
});

describe('packaging gate', () => {
  it('saves a pitch with its packaging and resolved outliers', () => {
    const [r] = addPitches([good()], NOW);
    expect(r.status).toBe('saved');
    const p = queryPitches('id = ?', [r.id])[0];
    expect(p.packaging?.title).toBe('I Made AI Rebuild an NES Game Frame for Frame');
    expect(p.packaging?.thumbnail).toBe('Split screen, red EXACT stamp');
    expect(p.packaging?.outliers.map((o) => [o.kind, o.ref, o.multiple])).toEqual([['outlier', 'aaa', 40], ['outlier', 'bbb', 12]]);
  });

  it('rejects a pitch without packaging, title or thumbnail', () => {
    const res = addPitches([good({ packaging: undefined }), good({ packaging: pkg({ title: ' ' }) }), good({ packaging: pkg({ thumbnail: '' }) })], NOW);
    expect(res.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(res[0].reason).toMatch(/packaging/);
    expect(res[1].reason).toMatch(/packaging.title/);
    expect(res[2].reason).toMatch(/packaging.thumbnail/);
    expect(queryPitches('1=1')).toEqual([]);
  });

  it('needs 2 or 3 different outliers that resolve', () => {
    const res = addPitches([
      good({ packaging: pkg({ outliers: ['o:aaa'] }) }),
      good({ packaging: pkg({ outliers: ['o:aaa', 'o:aaa'] }) }),
      good({ packaging: pkg({ outliers: ['o:aaa', 'o:missing'] }) }),
      good({ packaging: pkg({ outliers: ['o:aaa', 'o:bbb', 'o:ccc', 'o:aaa', 'o:ddd'] }) }),
    ], NOW);
    expect(res.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected']);
    expect(res[2].reason).toMatch(/o:missing/);
    expect(res[3].reason).toMatch(/2 or 3/);
  });

  it('does not let one video count twice through o: and v:', () => {
    db.prepare(`INSERT INTO videos (id, channel_id, title) VALUES ('aaa', 'UC1', 'Same')`).run();
    vi.mocked(currentOutliers).mockReturnValue([outlier('aaa', 6)]);
    const [r] = addPitches([good({ packaging: pkg({ outliers: ['o:aaa', 'v:aaa'] }) })], NOW);
    expect(r.status).toBe('rejected');
    expect(r.reason).toMatch(/2 or 3 different videos/);
  });

  it('counts a collected video only while it is a breakout (3x usual or more)', () => {
    db.prepare(`INSERT INTO videos (id, channel_id, title) VALUES ('hot', 'UC1', 'Hot'), ('meh', 'UC1', 'Meh')`).run();
    vi.mocked(currentOutliers).mockReturnValue([outlier('hot', 6), outlier('meh', 2)]);
    const [ok, low] = addPitches([
      good({ packaging: pkg({ outliers: ['v:hot', 'o:aaa'] }) }),
      good({ title: 'Other', packaging: pkg({ outliers: ['v:meh', 'o:aaa'] }) }),
    ], NOW);
    expect(ok.status).toBe('saved');
    expect(low.status).toBe('rejected');
    expect(low.reason).toMatch(/v:meh/);
  });
});

describe('packaging fit', () => {
  it('needs the search the video competes in', () => {
    const [r] = addPitches([good({ packaging: pkg({ query: ' ' }) })], NOW);
    expect(r.status).toBe('rejected');
    expect(r.reason).toMatch(/packaging.query is missing/);
  });

  it('needs one finder outlier found by that search, compared without case or extra spaces', () => {
    importOutliers([finderRow('hhh', 9, { queries: ['ai horror game'] })], 'ai-horror-game', NOW);
    db.prepare(`INSERT INTO videos (id, channel_id, title) VALUES ('hot', 'UC1', 'Hot'), ('hot2', 'UC1', 'Hot 2')`).run();
    vi.mocked(currentOutliers).mockReturnValue([outlier('hot', 6), outlier('hot2', 8)]);
    const [wrongQuery, breakoutsOnly, fits] = addPitches([
      good({ packaging: pkg({ query: 'ai horror game', outliers: ['o:aaa', 'o:bbb'] }) }),
      good({ title: 'B', packaging: pkg({ query: 'ai horror game', outliers: ['v:hot', 'v:hot2'] }) }),
      good({ title: 'C', packaging: pkg({ query: '  AI  Horror Game ', outliers: ['o:hhh', 'v:hot'] }) }),
    ], NOW);
    expect(wrongQuery.status).toBe('rejected');
    expect(wrongQuery.reason).toMatch(/no outlier found by "ai horror game".*just find-outliers/);
    expect(breakoutsOnly.status).toBe('rejected');
    expect(fits.status).toBe('saved');
    expect(queryPitches('id = ?', [fits.id])[0].packaging?.query).toBe('ai horror game');
  });
});

describe('packaging reuse', () => {
  it('lets one video back at most 2 pitches in 7 days, counting the same file', () => {
    const res = addPitches([good({ title: 'A' }), good({ title: 'B' }), good({ title: 'C', packaging: pkg({ outliers: ['o:aaa', 'o:ccc'] }) })], NOW);
    expect(res.map((r) => r.status)).toEqual(['saved', 'saved', 'rejected']);
    expect(res[2].reason).toMatch(/aaa already backs 2 pitches/);
  });

  it('counts a video the same through o: and v:, and forgets pitches older than 7 days', () => {
    const old = new Date(NOW.getTime() - 8 * 86400_000);
    addPitches([good({ title: 'Old 1' }), good({ title: 'Old 2' })], old);
    db.prepare(`INSERT INTO videos (id, channel_id, title) VALUES ('aaa', 'UC1', 'Same')`).run();
    vi.mocked(currentOutliers).mockReturnValue([outlier('aaa', 6)]);
    const res = addPitches([
      good({ title: 'A' }),
      good({ title: 'B', packaging: pkg({ outliers: ['v:aaa', 'o:ccc'] }) }),
      good({ title: 'C', packaging: pkg({ outliers: ['o:aaa', 'o:ccc'] }) }),
    ], NOW);
    expect(res.map((r) => r.status)).toEqual(['saved', 'saved', 'rejected']);
  });
});

describe('linkShipped', () => {
  it('links a pitch to the upload it became', () => {
    const [r] = addPitches([good()], NOW);
    const p = linkShipped(r.id!.slice(0, 8), 'https://www.youtube.com/watch?v=abcDEF12345');
    expect(p.title).toBe('AI agents rebuild an NES engine');
    expect(findPitchByPrefix(r.id!.slice(0, 8)).videoId).toBe('abcDEF12345');
  });

  it('rejects something that is not a video id', () => {
    const [r] = addPitches([good()], NOW);
    expect(() => linkShipped(r.id!.slice(0, 8), 'not a video')).toThrow('not a YouTube video id or link');
  });
});
