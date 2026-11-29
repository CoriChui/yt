import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from './helpers.js';
import type { Db } from '../src/db.js';

const order: string[] = [];
const done = (name: string) => async () => {
  await new Promise((r) => setTimeout(r, 5));
  order.push(`${name}:done`);
  return [];
};
vi.mock('../src/yt/watchlist.js', () => ({ collectWatchlist: vi.fn() }));
vi.mock('../src/yt/discovery.js', () => ({ collectDiscovery: vi.fn() }));
vi.mock('../src/yt/charts.js', () => ({ collectCharts: vi.fn(async () => null) }));
vi.mock('../src/yt/network.js', () => ({ collectNetwork: vi.fn(async () => ({})) }));
vi.mock('../src/yt/signal-searches.js', () => ({ refreshSignalSearches: vi.fn(() => []) }));
vi.mock('../src/yt/own.js', () => ({ syncOwnUploads: vi.fn(async () => 0) }));
vi.mock('../src/yt/analytics.js', () => ({ syncOwnAnalytics: vi.fn(async () => 'not connected') }));
vi.mock('../src/yt/comments.js', () => ({ collectCommentRequests: vi.fn() }));
vi.mock('../src/hooks/suggest.js', () => ({ collectSuggestions: vi.fn() }));
vi.mock('../src/hooks/hn.js', () => ({ collectHn: vi.fn(async () => []) }));
vi.mock('../src/hooks/reddit.js', () => ({ collectReddit: vi.fn(async () => []) }));
vi.mock('../src/hooks/github.js', () => ({ collectGithub: vi.fn(async () => []) }));
vi.mock('../src/hooks/releases.js', () => ({ collectReleases: vi.fn(async () => []) }));
vi.mock('../src/events/events.js', () => ({ collectEvents: vi.fn(async () => []) }));
vi.mock('../src/hooks/games.js', () => ({ collectGames: vi.fn(async () => []) }));
vi.mock('../src/hooks/wikipedia.js', () => ({ collectWikipedia: vi.fn(async () => []), WIKI_STATE: 'wikipedia_status' }));

import { collectWatchlist } from '../src/yt/watchlist.js';
import { collectCharts } from '../src/yt/charts.js';
import { collectNetwork } from '../src/yt/network.js';
import { refreshSignalSearches } from '../src/yt/signal-searches.js';
import { collectCommentRequests } from '../src/yt/comments.js';
import { collectSuggestions } from '../src/hooks/suggest.js';
import { collectAll } from '../src/collect.js';
import { syncOwnUploads } from '../src/yt/own.js';
import { syncOwnAnalytics } from '../src/yt/analytics.js';
import { collectHn } from '../src/hooks/hn.js';
import { collectGithub } from '../src/hooks/github.js';
import { loadSources } from '../src/config.js';

const NOW = new Date('2026-11-06T00:00:00Z'); // 05:00 local, before discovery hours
let db: Db;

beforeEach(() => {
  db = freshDb();
  order.length = 0;
  vi.mocked(collectWatchlist).mockImplementation(done('watchlist') as never);
  vi.mocked(collectSuggestions).mockResolvedValue(0);
  vi.mocked(collectCommentRequests).mockImplementation(async () => {
    order.push('comments:start');
    return 0;
  });
});

describe('collectAll', () => {
  it('runs comments after the others and records every collector', async () => {
    const res = await collectAll(NOW);
    expect(order).toEqual(['watchlist:done', 'comments:start']);
    expect(res.every((r) => r.ok)).toBe(true);
    const names = (db.prepare('SELECT collector FROM runs').all() as Array<{ collector: string }>).map((r) => r.collector);
    expect(names).toEqual(expect.arrayContaining(['watchlist', 'suggest', 'comments', 'hn', 'own', 'events']));
    expect(names).not.toContain('discovery');
  });

  it('runs the charts and the network with the channel sources, and signal searches after the others', async () => {
    vi.mocked(refreshSignalSearches).mockImplementation(() => {
      order.push('signal-searches:start');
      return [];
    });
    const sources = loadSources('tests/fixtures/sources.yaml');
    const res = await collectAll(NOW, sources);
    expect(collectCharts).toHaveBeenCalledWith(NOW, sources, expect.any(Function));
    expect(collectNetwork).toHaveBeenCalledWith(NOW, sources, expect.any(Function));
    expect(order).toEqual(['watchlist:done', 'signal-searches:start', 'comments:start']);
    expect(res.map((r) => r.name)).toEqual(expect.arrayContaining(['charts', 'network', 'signal-searches']));
  });

  it('a channel can turn the charts and the network off', async () => {
    vi.mocked(collectCharts).mockClear();
    vi.mocked(collectNetwork).mockClear();
    const sources = { ...loadSources('tests/fixtures/sources.yaml'), collectorsOff: ['charts', 'network'] };
    const res = await collectAll(NOW, sources);
    expect(collectCharts).not.toHaveBeenCalled();
    expect(collectNetwork).not.toHaveBeenCalled();
    expect(res.map((r) => r.name)).not.toEqual(expect.arrayContaining(['charts']));
  });

  it('notes from the charts make the run partial, not failed', async () => {
    vi.mocked(collectCharts).mockImplementationOnce((async (_n: Date, _s: unknown, note: (m: string) => void) => {
      note('chart US/20 not available (400)');
      return null;
    }) as never);
    const res = await collectAll(NOW);
    expect(res.find((r) => r.name === 'charts')?.ok).toBe(true);
    const row = db.prepare(`SELECT ok, error FROM runs WHERE collector = 'charts'`).get();
    expect(row).toEqual({ ok: 1, error: 'chart US/20 not available (400)' });
  });

  it('pulls analytics after own uploads are synced', async () => {
    vi.mocked(syncOwnUploads).mockImplementation(async () => {
      order.push('own:done');
      return 1;
    });
    vi.mocked(syncOwnAnalytics).mockImplementation(async () => {
      order.push('analytics:start');
      return 'ok';
    });
    const res = await collectAll(NOW);
    expect(order.indexOf('own:done')).toBeLessThan(order.indexOf('analytics:start'));
    expect(res.find((r) => r.name === 'analytics')?.ok).toBe(true);
  });

  it('records a failed collector and keeps going', async () => {
    vi.mocked(collectSuggestions).mockRejectedValue(new Error('429'));
    const res = await collectAll(NOW);
    expect(res.find((r) => r.name === 'suggest')).toEqual({ name: 'suggest', ok: false, error: '429' });
    expect(res.find((r) => r.name === 'comments')?.ok).toBe(true);
  });

  it('skips the collectors the channel turned off and records no run for them', async () => {
    vi.mocked(collectHn).mockClear();
    vi.mocked(collectGithub).mockClear();
    const sources = { ...loadSources('tests/fixtures/sources.yaml'), collectorsOff: ['hn', 'github'] };
    const res = await collectAll(NOW, sources);
    expect(collectHn).not.toHaveBeenCalled();
    expect(collectGithub).not.toHaveBeenCalled();
    expect(res.map((r) => r.name)).not.toEqual(expect.arrayContaining(['hn']));
    expect(res.map((r) => r.name)).not.toContain('github');
    expect(res.map((r) => r.name)).toContain('watchlist');
  });
});
