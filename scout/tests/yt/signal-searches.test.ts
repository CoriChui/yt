import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { TRENDS_DEFAULTS, type Sources } from '../../src/config.js';
import { upsertSignal } from '../../src/hooks/types.js';
import { activeSignalSearches, markDiscoveryRan } from '../../src/yt/signal-searches-store.js';
import { refreshSignalSearches, signalQuery } from '../../src/yt/signal-searches.js';

const NOW = new Date('2026-11-20T12:00:00Z');
let db: Db;

const sources = (over: Partial<typeof TRENDS_DEFAULTS.signalSearches> = {}, extra: Partial<Sources> = {}): Sources => ({
  discoveryQueries: ['ai builds a game'], sweepQueries: ['i made a game in'], subreddits: [], feeds: [], hnMinPoints: 100,
  trends: { ...TRENDS_DEFAULTS, signalSearches: { ...TRENDS_DEFAULTS.signalSearches, ...over } }, ...extra,
});
const release = (id: number, title: string, at = NOW) => upsertSignal({ id: `release:${id}`, source: 'release', url: 'u', title, score: 1, tier: 'top' }, at);

beforeEach(() => { db = freshDb(); });

describe('signalQuery', () => {
  it('makes a short lowercase search from a title and drops the Show HN prefix, links and filler', () => {
    expect(signalQuery('Show HN: Gemini got hacked via the browser https://x.io/a')).toBe('gemini got hacked browser');
  });
  it('gives nothing for a title that would be one vague word', () => {
    expect(signalQuery('Update')).toBe('');
    expect(signalQuery('The and for')).toBe('');
  });
});

describe('refreshSignalSearches', () => {
  it('adds up to max searches from the rising signals, 7 days of life, and leaves sources.yaml alone', () => {
    for (let i = 0; i < 8; i++) release(i, `Lab ships model number${i} today`);
    const added = refreshSignalSearches(NOW, sources());
    expect(added).toHaveLength(5);
    expect(added[0]).toMatchObject({ query: expect.stringContaining('lab ships model'), source: expect.stringMatching(/^signal:release:/) });
    expect(Date.parse(added[0].expiresAt) - Date.parse(added[0].addedAt)).toBe(7 * 86400_000);
    expect(activeSignalSearches(NOW)).toHaveLength(5);
  });

  it('keeps at most `live` alive, and adds again once some expire', () => {
    for (let i = 0; i < 20; i++) release(i, `Lab ships model number${i} today`);
    refreshSignalSearches(NOW, sources({ max: 5, live: 7 }));
    expect(refreshSignalSearches(NOW, sources({ max: 5, live: 7 }))).toHaveLength(2);
    expect(refreshSignalSearches(NOW, sources({ max: 5, live: 7 }))).toHaveLength(0);
    const later = new Date(NOW.getTime() + 8 * 86400_000);
    for (let i = 0; i < 20; i++) release(100 + i, `Fresh news item${i} again`, later);
    expect(activeSignalSearches(later)).toHaveLength(0);
    expect(refreshSignalSearches(later, sources({ max: 5, live: 7 })).length).toBeGreaterThan(0);
  });

  it('skips a search the fixed lists already hold, and one already alive', () => {
    release(1, 'AI builds a game');
    release(2, 'I made a game in');
    expect(refreshSignalSearches(NOW, sources())).toEqual([]);
    release(3, 'Brand new robot launch');
    expect(refreshSignalSearches(NOW, sources())).toHaveLength(1);
    expect(refreshSignalSearches(NOW, sources())).toHaveLength(0);
  });

  it('max 0 turns it off', () => {
    release(1, 'Brand new robot launch');
    expect(refreshSignalSearches(NOW, sources({ max: 0 }))).toEqual([]);
  });

  it('takes the top theme before the rising signals', () => {
    db.prepare(`INSERT INTO chart_videos VALUES ('c1', 'US', '0', 1, 'UCa', 'A', 'Dragonquest speedrun', '2026-11-18T00:00:00Z', 50000, 600, 0, 9, '2026-11-20T10:00:00Z')`).run();
    db.prepare(`INSERT INTO chart_videos VALUES ('c2', 'US', '0', 2, 'UCb', 'B', 'Dragonquest secrets', '2026-11-18T00:00:00Z', 50000, 600, 0, 9, '2026-11-20T10:00:00Z')`).run();
    release(1, 'Brand new robot launch');
    const [first] = refreshSignalSearches(NOW, sources());
    expect(first).toMatchObject({ query: 'dragonquest', source: 'theme:dragonquest' });
  });

  it('a theme with a named alias searches the name: "gta 6", not "gta"', () => {
    db.prepare(`INSERT INTO chart_videos VALUES ('c1', 'US', '0', 1, 'UCa', 'A', 'GTA 6 fishing', '2026-11-18T00:00:00Z', 50000, 600, 0, 9, '2026-11-20T10:00:00Z')`).run();
    db.prepare(`INSERT INTO chart_videos VALUES ('c2', 'US', '0', 2, 'UCb', 'B', 'GTA 6 planes', '2026-11-18T00:00:00Z', 50000, 600, 0, 9, '2026-11-20T10:00:00Z')`).run();
    const [first] = refreshSignalSearches(NOW, sources());
    expect(first?.query).toBe('gta 6');
  });

  it('a one-word theme that is an everyday word ("car", "secret") is no search; a rare name still is', () => {
    const chart = (id: string, ch: string, title: string) =>
      db.prepare(`INSERT INTO chart_videos VALUES (?, 'US', '0', 1, ?, 'A', ?, '2026-11-18T00:00:00Z', 50000, 600, 0, 9, '2026-11-20T10:00:00Z')`).run(id, ch, title);
    chart('c1', 'UCa', 'Fastest car ever'); chart('c2', 'UCb', 'Cheapest car ever');
    chart('c3', 'UCc', 'Gilla monster hunt'); chart('c4', 'UCd', 'Gilla speedrun');
    const everyday = (w: string) => ['car', 'monster', 'hunt', 'fastest', 'cheapest', 'ever', 'speedrun'].includes(w);
    const got = refreshSignalSearches(NOW, sources(), undefined, everyday).map((s) => s.query);
    expect(got).toContain('gilla');
    expect(got).not.toContain('car');
  });
});

describe('discovery run', () => {
  it('a search stays in the store marked once discovery ran it', () => {
    release(1, 'Brand new robot launch');
    refreshSignalSearches(NOW, sources());
    const [s] = activeSignalSearches(NOW);
    expect(s.discoveryAt).toBeNull();
    markDiscoveryRan(s.query, NOW);
    expect(activeSignalSearches(NOW)[0].discoveryAt).toBe(NOW.toISOString());
  });
});
