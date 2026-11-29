import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import type { Sources } from '../../src/config.js';

vi.mock('../../src/yt/api.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/api.js')>();
  return { ...real, ytGet: vi.fn() };
});
vi.mock('../../src/yt/search.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/search.js')>();
  return { ...real, searchVideos: vi.fn() };
});
import { ytGet, BudgetExceededError } from '../../src/yt/api.js';
import { searchVideos, WEEK } from '../../src/yt/search.js';
import { upsertSignal } from '../../src/hooks/types.js';
import { discoveryQueriesFor, collectDiscovery, seedChannels } from '../../src/yt/discovery.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const sources: Sources = {
  discoveryQueries: ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'],
  sweepQueries: [],
  subreddits: [], feeds: [], hnMinPoints: 100,
};
const hit = (vid: string, ch: string) => ({ id: vid, title: `v-${vid}`, channelId: ch, channelTitle: `T-${ch}`, publishedAt: '2026-11-03T00:00:00Z', views: 10 });
const channelsResp = (ids: string[]) => ({
  items: ids.map((id, i) => ({ id, snippet: { title: `T-${id}` }, statistics: { subscriberCount: String(1000 * (i + 1)), viewCount: '0', videoCount: '0' }, contentDetails: { relatedPlaylists: { uploads: `UU-${id}` } } })),
});

let db: Db;
beforeEach(() => { db = freshDb(); vi.mocked(ytGet).mockReset(); vi.mocked(searchVideos).mockReset(); });

describe('discoveryQueriesFor', () => {
  it('adds at most 4 rising titles, cut to 60 chars', () => {
    for (let i = 0; i < 6; i++) upsertSignal({ id: `release:${i}`, source: 'release', url: 'u', title: `Lab news ${i} ${'x'.repeat(80)}`, score: 1, tier: 'top' }, NOW);
    const q = discoveryQueriesFor(NOW, sources);
    expect(q).toHaveLength(12);
    expect(q.slice(0, 8)).toEqual(sources.discoveryQueries);
    expect(q[8].length).toBeLessThanOrEqual(60);
  });
});

describe('searches from signals in discovery', () => {
  it('adds each live signal search once, then leaves it out', async () => {
    db.prepare(`INSERT INTO signal_searches VALUES ('gta 6', 'theme:gta 6', ?, ?, NULL)`).run(NOW.toISOString(), '2026-11-11T00:00:00Z');
    expect(discoveryQueriesFor(NOW, sources)).toEqual([...sources.discoveryQueries, 'gta 6']);
    vi.mocked(searchVideos).mockResolvedValue([]);
    await collectDiscovery(NOW, sources);
    expect(vi.mocked(searchVideos).mock.calls.map((c) => c[0])).toContain('gta 6');
    expect(discoveryQueriesFor(NOW, sources)).toEqual(sources.discoveryQueries);
  });

  it('leaves out one that expired', () => {
    db.prepare(`INSERT INTO signal_searches VALUES ('old', 'theme:old', '2026-10-01T00:00:00Z', '2026-10-08T00:00:00Z', NULL)`).run();
    expect(discoveryQueriesFor(NOW, sources)).toEqual(sources.discoveryQueries);
  });
});

describe('collectDiscovery', () => {
  it('stops at the first budget error and keeps what it already stored', async () => {
    vi.mocked(searchVideos).mockImplementation(async (q: string) => {
      if (q === 'q1') return [hit('a1', 'C1'), hit('a2', 'C2')];
      throw new BudgetExceededError('search');
    });
    vi.mocked(ytGet).mockImplementation((async (method: string, params: Record<string, string | number>) => {
      if (method === 'channels') return channelsResp(String(params.id).split(','));
      throw new Error(method);
    }) as never);
    await collectDiscovery(NOW, sources);
    const vids = db.prepare('SELECT id FROM videos ORDER BY id').all().map((r) => (r as { id: string }).id);
    expect(vids).toEqual(['a1', 'a2']);
    const ch = db.prepare(`SELECT id, origin, subs FROM channels ORDER BY id`).all();
    expect(ch).toEqual([{ id: 'C1', origin: 'discovered', subs: 1000 }, { id: 'C2', origin: 'discovered', subs: 2000 }]);
    expect(vi.mocked(searchVideos).mock.calls).toHaveLength(2);
    expect(vi.mocked(searchVideos).mock.calls[0][1]).toMatchObject({ max: 25, window: WEEK });
  });
});

describe('seedChannels', () => {
  it('ranks channels by how many queries found them and refuses to overwrite', async () => {
    vi.mocked(searchVideos).mockImplementation(async (q: string) => {
      const items = [hit(`${q}-a`, 'POP')];
      if (q === 'q1') items.push(hit('x', 'RARE'));
      return items;
    });
    vi.mocked(ytGet).mockImplementation((async (method: string, params: Record<string, string | number>) => {
      if (method === 'channels') return channelsResp(String(params.id).split(','));
      throw new Error(method);
    }) as never);
    const dir = mkdtempSync(join(tmpdir(), 'seed-'));
    const out = join(dir, 'channels.yaml');
    writeFileSync(out, 'channels: []\n');
    const n = await seedChannels(out, { sources });
    expect(n).toBe(2);
    const text = readFileSync(out, 'utf8');
    expect(text.indexOf('POP')).toBeLessThan(text.indexOf('RARE'));
    expect(text).toContain('generated by seed-channels');
    await expect(seedChannels(out, { sources })).rejects.toThrow(/already has channels/);
  });

  it('skips a hit that has no channel or date, so nothing half-known is stored', async () => {
    vi.mocked(searchVideos).mockResolvedValue([
      { id: 'n1', title: 'no date', channelId: 'C9', channelTitle: null, publishedAt: null, views: null },
      { id: 'n2', title: 'no channel', channelId: null, channelTitle: null, publishedAt: '2026-11-03T00:00:00Z', views: 1 },
    ]);
    await collectDiscovery(NOW, { ...sources, discoveryQueries: ['q1'] });
    expect(db.prepare('SELECT id FROM videos').all()).toEqual([]);
  });
});
