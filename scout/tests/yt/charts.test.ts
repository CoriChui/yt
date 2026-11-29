import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { config } from '../../src/config.js';
import type { Sources } from '../../src/config.js';

vi.mock('../../src/yt/api.js', async (orig) => ({ ...(await orig<typeof import('../../src/yt/api.js')>()), ytGet: vi.fn() }));
import { YtHttpError, ytGet, BudgetExceededError } from '../../src/yt/api.js';
import { members } from '../../src/yt/network-store.js';
import { chartRatio, chartRows, chartStatus, collectCharts } from '../../src/yt/charts.js';

const NOW = new Date('2026-11-20T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString();

const sources = (charts: Record<string, unknown> = {}): Sources => ({
  discoveryQueries: [], sweepQueries: [], subreddits: [], feeds: [], hnMinPoints: 100,
  trends: {
    charts: { regions: ['US'], categories: [0, 20], minRatio: 3, maxBaselines: 60, everyHours: 12, ...charts },
    network: { cap: 300, quietDays: 60, checkEveryHours: 24, minRatio: 3 },
    signalSearches: { max: 5, live: 10, days: 7 },
  } as Sources['trends'],
});

const vid = (id: string, channelId: string, views: number, over: { duration?: string; days?: number } = {}) => ({
  id,
  snippet: { title: `Title ${id}`, publishedAt: daysAgo(over.days ?? 2), channelId, channelTitle: `Chan ${channelId}` },
  contentDetails: { duration: over.duration ?? 'PT12M' },
  statistics: { viewCount: String(views) },
});

/** Each channel's last uploads, 100k views each unless said otherwise. */
let uploads: Record<string, Array<{ id: string; views: number; duration?: string }>>;
let charts: Record<string, unknown[] | number>;
let calls: Array<{ method: string; params: Record<string, string | number> }>;
let db: Db;

function wire() {
  vi.mocked(ytGet).mockImplementation((async (method: string, params: Record<string, string | number>) => {
    calls.push({ method, params });
    if (method === 'videos' && params.chart) {
      const key = `${params.regionCode}/${params.videoCategoryId ?? 0}`;
      const c = charts[key];
      if (typeof c === 'number') throw new YtHttpError('videos', c);
      return { items: c ?? [] };
    }
    if (method === 'channels') {
      return { items: String(params.id).split(',').map((id) => ({ id, statistics: { subscriberCount: '1000000', viewCount: '100000000', videoCount: '1000' } })) };
    }
    if (method === 'playlistItems') {
      const ch = `UC${String(params.playlistId).slice(2)}`;
      return { items: (uploads[ch] ?? []).map((u) => ({ contentDetails: { videoId: u.id } })) };
    }
    if (method === 'videos') {
      const ids = String(params.id).split(',');
      const all = Object.values(uploads).flat();
      return { items: ids.map((id) => all.find((u) => u.id === id)).filter(Boolean).map((u) => ({ id: u!.id, contentDetails: { duration: u!.duration ?? 'PT10M' }, statistics: { viewCount: String(u!.views) } })) };
    }
    throw new Error(`unexpected ${method}`);
  }) as never);
}

const upl = (ch: string, views: number[]) => views.map((v, i) => ({ id: `${ch}-u${i}`, views: v }));

beforeEach(() => {
  db = freshDb();
  Object.assign(config, { ytDailyBudget: 10000 });
  vi.mocked(ytGet).mockReset();
  calls = [];
  uploads = { UCbig: upl('UCbig', [100000, 100000, 100000, 100000]), UCsmall: upl('UCsmall', [2000, 2000, 2000, 2000]) };
  charts = {
    'US/0': [vid('bigOrdinary', 'UCbig', 120000), vid('smallHit', 'UCsmall', 40000), vid('shorty', 'UCsmall', 90000, { duration: 'PT30S' })],
    'US/20': [vid('smallHit', 'UCsmall', 40000)],
  };
  wire();
});

describe('chartRatio', () => {
  it('leaves the hit out of its own baseline', () => {
    const b = { videos: [{ id: 'hit', views: 1_000_000 }, { id: 'a', views: 100 }, { id: 'b', views: 100 }, { id: 'c', views: 100 }], avg: 50000 };
    expect(chartRatio(1_000_000, 'hit', b)).toBe(10000);
  });
  it('falls back to the lifetime average with fewer than 3 other videos, and is null with no baseline', () => {
    expect(chartRatio(3000, 'x', { videos: [{ id: 'a', views: 1 }], avg: 1000 })).toBe(3);
    expect(chartRatio(3000, 'x', undefined)).toBeNull();
  });
});

describe('collectCharts', () => {
  it('asks each region and category once, 50 per call, with the category only when it is not 0', async () => {
    await collectCharts(NOW, sources());
    const lists = calls.filter((c) => c.params.chart === 'mostPopular');
    expect(lists.map((c) => [c.params.regionCode, c.params.videoCategoryId, c.params.maxResults])).toEqual([['US', undefined, 50], ['US', 20, 50]]);
  });

  it('a big channel at 1.2x usual is on the charts, a small channel at 20x is an outlier', async () => {
    const s = await collectCharts(NOW, sources());
    expect(s).toMatchObject({ videos: 3, outliers: 1, answered: ['US/0', 'US/20'] });
    const rows = chartRows(NOW);
    expect(rows.map((r) => r.videoId)).toEqual(['smallHit', 'bigOrdinary']);
    expect(rows[0]).toMatchObject({ isOutlier: true, charts: ['US/20 #1', 'US/all #2'] });
    expect(rows[0].ratio).toBeCloseTo(20);
    expect(rows[1]).toMatchObject({ isOutlier: false });
    expect(rows[1].ratio).toBeCloseTo(1.2);
  });

  it('the channel of a chart outlier joins the network, the big channel at 1.2x does not', async () => {
    await collectCharts(NOW, sources());
    expect(members().map((m) => [m.channelId, m.videoId])).toEqual([['UCsmall', 'smallHit']]);
  });

  it('drops Shorts from the rows and gives them no baseline fetch of their own', async () => {
    await collectCharts(NOW, sources());
    expect(chartRows(NOW).map((r) => r.videoId)).not.toContain('shorty');
  });

  it('views per day is views over the days since upload', async () => {
    await collectCharts(NOW, sources());
    expect(chartRows(NOW).find((r) => r.videoId === 'smallHit')!.perDay).toBe(20000);
  });

  it('a chart YouTube does not have (400) is a note, and the other charts still count', async () => {
    charts['US/20'] = 400;
    const notes: string[] = [];
    const s = await collectCharts(NOW, sources(), (n) => notes.push(n));
    expect(s!.answered).toEqual(['US/0']);
    expect(notes).toEqual(['chart US/20 not available (400)']);
    expect(chartStatus()!.notes).toEqual(notes);
  });

  it('fails when no chart answered at all', async () => {
    charts = { 'US/0': 400, 'US/20': 400 };
    await expect(collectCharts(NOW, sources())).rejects.toThrow(/not available/);
  });

  it('runs at most once in everyHours', async () => {
    await collectCharts(NOW, sources());
    calls = [];
    expect(await collectCharts(new Date(NOW.getTime() + 3600_000), sources())).toBeNull();
    expect(calls).toEqual([]);
    expect(await collectCharts(new Date(NOW.getTime() + 13 * 3600_000), sources())).not.toBeNull();
  });

  it('reuses a channel baseline cached in the last 14 days', async () => {
    await collectCharts(NOW, sources());
    calls = [];
    await collectCharts(new Date(NOW.getTime() + 13 * 3600_000), sources());
    expect(calls.filter((c) => c.method === 'channels' || c.method === 'playlistItems')).toEqual([]);
    calls = [];
    await collectCharts(new Date(NOW.getTime() + 20 * 86400_000), sources());
    expect(calls.filter((c) => c.method === 'channels').length).toBe(1);
  });

  it('fetches at most maxBaselines new channels a run and says so', async () => {
    const s = await collectCharts(NOW, sources({ maxBaselines: 1 }));
    expect(s!.baselines).toBe(1);
    expect(s!.notes.join()).toMatch(/1 chart channels left without a baseline/);
    // the channel with the best chart position (UCbig, rank 1) got the baseline; the other has no ratio yet
    expect(chartRows(NOW).find((r) => r.videoId === 'smallHit')!.ratio).toBeNull();
  });

  it('stops baselines at the budget and keeps the charts', async () => {
    const real = vi.mocked(ytGet).getMockImplementation()!;
    vi.mocked(ytGet).mockImplementation((async (m: string, p: Record<string, string | number>) => {
      if (m === 'channels') throw new BudgetExceededError('channels');
      return real(m as never, p as never);
    }) as never);
    const s = await collectCharts(NOW, sources());
    expect(s!.videos).toBe(3);
    expect(s!.notes.join()).toMatch(/baselines stopped after 0 of 2 channels/);
  });

  it('takes no baselines when the day has no room left beyond the idea-gather reserve', async () => {
    config.ytDailyBudget = 100;
    const s = await collectCharts(NOW, sources());
    expect(s!.baselines).toBe(0);
    expect(calls.some((c) => c.method === 'channels')).toBe(false);
  });
});
