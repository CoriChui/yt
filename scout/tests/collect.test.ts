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
