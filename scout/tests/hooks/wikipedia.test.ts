import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { getState } from '../../src/db.js';
import { collectWikipedia, jump, pageViewsUrl, WIKI_STATE } from '../../src/hooks/wikipedia.js';
import { loadSources, type Sources, type WikipediaConfig } from '../../src/config.js';
import { isRising } from '../../src/hooks/rising.js';

const NOW = new Date('2026-11-17T12:00:00Z');
const wiki: WikipediaConfig = { project: 'en.wikipedia', pages: ['Large_language_model', 'Doom_(1993_video_game)'], baselineDays: 14, minViews: 500, minRatio: 2, minZ: 3, reason: 'test' };
const sources = (w: WikipediaConfig = wiki): Sources => ({ discoveryQueries: [], subreddits: [], feeds: [], hnMinPoints: 100, wikipedia: w });
const series = (article: string, views: number[]) =>
  jsonResponse({ items: views.map((v, i) => ({ project: 'en.wikipedia', article, granularity: 'daily', timestamp: `202611${String(2 + i).padStart(2, '0')}00`, access: 'all-access', agent: 'user', views: v })) });
const flat = (n: number, base = 1000) => Array.from({ length: n }, (_, i) => base + (i % 3) * 20);

beforeEach(() => { freshDb(); vi.unstubAllGlobals(); });

describe('jump', () => {
  it('flags a spike against the page own recent average', () => {
    const j = jump([...flat(14), 4000], wiki);
    expect(j?.flagged).toBe(true);
    expect(j?.ratio).toBeGreaterThan(3.5);
  });
  it('does not flag normal noise', () => {
    expect(jump([...flat(14), 1100], wiki)?.flagged).toBe(false);
  });
  it('does not flag a small page, however large the ratio', () => {
    expect(jump([...flat(14, 20), 200], wiki)?.flagged).toBe(false);
  });
  it('a flat page needs more than the ratio: the z-score floor stops a quiet page flagging on a small bump', () => {
    const noisy = [100, 900, 150, 800, 120, 950, 130, 870, 110, 900, 140, 880, 120, 900];
    expect(jump([...noisy, 1500], wiki)?.flagged).toBe(false);
  });
  it('returns null with too little history', () => {
    expect(jump([1000, 1000, 5000], wiki)).toBeNull();
  });
});

describe('pageViewsUrl', () => {
  it('uses the per-article daily endpoint, the human user agent filter and ends yesterday UTC', () => {
    expect(pageViewsUrl('en.wikipedia', 'Doom_(1993_video_game)', 14, NOW)).toBe(
      'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/Doom_(1993_video_game)/daily/20261102/20261116');
  });
});

describe('collectWikipedia', () => {
  it('emits a signal only for the page that jumped and records the status', async () => {
    const f = stubFetch(series('Large_language_model', [...flat(14), 4200]), series('Doom_(1993_video_game)', [...flat(14), 1010]));
    const s = await collectWikipedia(sources(), NOW, { delayMs: 0 });
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 'wikipedia:Large_language_model', source: 'wikipedia', title: 'Large language model', score: 4200, url: 'https://en.wikipedia.org/wiki/Large_language_model' });
    expect(getState(WIKI_STATE)).toBe(JSON.stringify({ pages: 2, flagged: 1, failed: 0 }));
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.stringify(init.headers)).toContain('video-idea-scout');
  });

  it('counts a failed or missing page, keeps going, and still succeeds', async () => {
    stubFetch(new Response('nope', { status: 500 }), series('Doom_(1993_video_game)', [...flat(14), 5000]));
    const s = await collectWikipedia(sources(), NOW, { delayMs: 0 });
    expect(s.map((x) => x.id)).toEqual(['wikipedia:Doom_(1993_video_game)']);
    expect(getState(WIKI_STATE)).toBe(JSON.stringify({ pages: 2, flagged: 1, failed: 1 }));
  });

  it('waits and retries once on a 429, then reads the page', async () => {
    const f = stubFetch(new Response('slow down', { status: 429, headers: { 'retry-after': '0' } }), series('Large_language_model', [...flat(14), 4200]));
    const s = await collectWikipedia(sources({ ...wiki, pages: ['Large_language_model'] }), NOW, { delayMs: 0, retryMs: 0 });
    expect(f).toHaveBeenCalledTimes(2);
    expect(s).toHaveLength(1);
  });

  it('a page with no data (404) counts as failed so a bad page name shows up', async () => {
    stubFetch(jsonResponse({ status: 404 }, 404), series('Doom_(1993_video_game)', flat(15)));
    await collectWikipedia(sources(), NOW, { delayMs: 0 });
    expect(JSON.parse(getState(WIKI_STATE)!).failed).toBe(1);
  });

  it('throws when every page fails, so the run is recorded as failed', async () => {
    stubFetch(new Response('x', { status: 500 }), new Response('x', { status: 500 }));
    await expect(collectWikipedia(sources(), NOW, { delayMs: 0 })).rejects.toThrow(/Wikipedia/);
  });

  it('a series whose newest day is older than 2 days is stale and counts as failed', async () => {
    stubFetch(series('Large_language_model', flat(8)), series('Doom_(1993_video_game)', flat(15)));
    const s = await collectWikipedia(sources(), NOW, { delayMs: 0 });
    expect(s).toHaveLength(0);
    expect(JSON.parse(getState(WIKI_STATE)!).failed).toBe(1);
  });

  it('does nothing when no pages are configured', async () => {
    expect(await collectWikipedia(sources({ ...wiki, pages: [] }), NOW, { delayMs: 0 })).toEqual([]);
  });

  it('reads a recorded API response', async () => {
    const recorded = JSON.parse(readFileSync('tests/fixtures/wikipedia/llm-flat.json', 'utf8'));
    stubFetch(jsonResponse(recorded));
    const s = await collectWikipedia(sources({ ...wiki, pages: ['Large_language_model'] }), NOW, { delayMs: 0 });
    expect(s).toEqual([]);
    expect(getState(WIKI_STATE)).toBe(JSON.stringify({ pages: 1, flagged: 0, failed: 0 }));
  });
});

describe('config and rising', () => {
  it('loads the wikipedia block, each threshold with its why', () => {
    const w = loadSources('config/sources.yaml').wikipedia!;
    expect(w.pages.length).toBeGreaterThan(5);
    expect(w.minZ).toBeGreaterThan(0);
    expect(w.reason.length).toBeGreaterThan(10);
  });
  it('a flagged page rises on its own within 48h', () => {
    expect(isRising({ score: 4000, firstSeen: new Date(NOW.getTime() - 3600_000).toISOString(), source: 'wikipedia' }, null, NOW)).toBe(true);
  });
});
