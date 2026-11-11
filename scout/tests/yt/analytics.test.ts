import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshDb, jsonResponse } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { getState, setState } from '../../src/db.js';
import { config } from '../../src/config.js';
import { ownAnalytics, parseCsv, syncOwnAnalytics, videoDetail } from '../../src/yt/analytics.js';
import type { TokenStore } from '../../src/yt/oauth.js';

const NOW = new Date('2026-11-20T09:00:00Z');
let db: Db;
const store = (v: string | null = 'rt'): TokenStore => ({ get: () => v, set: () => {} });

/** Answers each Google endpoint from a table keyed by a substring of the url; records every url asked. */
function google(routes: Array<[match: string, body: unknown, status?: number]>) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = `${init?.method ?? 'GET'} ${String(url)}`;
    asked.push(u);
    const hit = routes.find(([m]) => u.includes(m));
    if (!hit) throw new Error(`unexpected fetch ${u}`);
    const [, body, status = 200] = hit;
    return typeof body === 'string' ? new Response(body, { status }) : jsonResponse(body, status);
  }));
  return asked;
}
const report = (headers: string[], rows: unknown[][]) => ({ columnHeaders: headers.map((name) => ({ name })), rows });
const retention = Array.from({ length: 100 }, (_, i) => [(i + 1) / 100, 1 - i / 200, 0.5]);

beforeEach(() => {
  db = freshDb();
  Object.assign(config, { googleClientId: 'cid', googleClientSecret: 'cs' });
  db.prepare(`INSERT INTO own_videos (id, title, published_at, duration_s) VALUES ('vidA', 'A', '2026-11-10T10:00:00Z', 600)`).run();
});
afterEach(() => vi.unstubAllGlobals());

describe('parseCsv', () => {
  it('reads a header row and quoted fields', () => {
    expect(parseCsv('date,video_id,title\n20261111,vidA,"a, b ""c"""\n')).toEqual([{ date: '20261111', video_id: 'vidA', title: 'a, b "c"' }]);
  });
});

describe('syncOwnAnalytics', () => {
  it('is skipped quietly when not configured or not signed in', async () => {
    Object.assign(config, { googleClientId: '' });
    expect(await syncOwnAnalytics(NOW, store())).toBe('not connected');
    Object.assign(config, { googleClientId: 'cid' });
    expect(await syncOwnAnalytics(NOW, store(null))).toBe('not connected');
    expect(getState('analytics_status')).toBe('not connected');
  });

  it('stores per-video stats, retention, traffic and reach, downloading each report once', async () => {
    const csv = 'date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n'
      + '20261111,UCme,vidA,1000,0.05\n20261112,UCme,vidA,3000,0.03\n';
    const asked = google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['dimensions=video&', report(['video', 'views', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'subscribersGained', 'subscribersLost'], [['vidA', 900, 2700, 180, 30.5, 12, 1]])],
      ['dimensions=elapsedVideoTimeRatio', report(['elapsedVideoTimeRatio', 'audienceWatchRatio', 'relativeRetentionPerformance'], retention)],
      ['dimensions=insightTrafficSourceType', report(['insightTrafficSourceType', 'views', 'estimatedMinutesWatched'], [['YT_SUGGESTED', 500, 1], ['BROWSE', 300, 1], ['YT_SEARCH', 130, 1], ['EXT_URL', 70, 1]])],
      ['/v1/jobs/job1/reports', { reports: [{ id: 'r1', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/r1?alt=media' }] }],
      ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
      ['/v1/media/r1', csv],
    ]);
    expect(await syncOwnAnalytics(NOW, store())).toBe('ok');
    expect(getState('analytics_status')).toBe('ok');
    const top = asked.find((u) => u.includes('dimensions=video&'))!;
    expect(top).toContain('ids=channel%3D%3DMINE');
    expect(top).toContain('startDate=2026-11-10');
    expect(top).toContain('endDate=2026-11-20');

    const a = ownAnalytics('vidA')!;
    expect(a).toMatchObject({ views: 900, avgPct: 30.5, subsGained: 12, impressions: 4000 });
    expect(a.ctr).toBeCloseTo((1000 * 0.05 + 3000 * 0.03) / 4000);
    // 30 s of a 600 s video is ratio 0.05: the 5th point, 1 - 4/200.
    expect(a.at30).toBeCloseTo(0.98);
    expect(a.traffic).toEqual([['suggested', 0.5], ['browse', 0.3], ['search', 0.13]]);

    await syncOwnAnalytics(NOW, store());
    expect(asked.filter((u) => u.includes('/v1/media/r1'))).toHaveLength(1);
    expect(ownAnalytics('vidA')!.impressions).toBe(4000);
  });

  it('creates the reach job when it does not exist, and reads a percentage click rate', async () => {
    db.prepare('DELETE FROM own_videos').run();
    db.prepare(`INSERT INTO own_videos (id, title, published_at) VALUES ('vidB', 'B', '2026-11-10T10:00:00Z')`).run();
    const asked = google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['youtubeanalytics', report(['video'], [])],
      ['/v1/jobs/new1/reports', { reports: [{ id: 'r9', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/r9' }] }],
      ['POST https://youtubereporting.googleapis.com/v1/jobs', { id: 'new1', reportTypeId: 'channel_reach_basic_a1' }],
      ['/v1/jobs', { jobs: [] }],
      ['/v1/media/r9', 'date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261111,UCme,vidB,200,4.5\n'],
    ]);
    expect(await syncOwnAnalytics(NOW, store())).toBe('ok');
    expect(asked).toContain('POST https://youtubereporting.googleapis.com/v1/jobs');
    expect(ownAnalytics('vidB')!.ctr).toBeCloseTo(0.045);
  });

  const reachCsv = (rows: string[]) => `date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n${rows.join('\n')}\n`;
  const noVideos = () => db.prepare('DELETE FROM own_videos').run();

  it('decides the click-rate scale per file, so a sub-1% day in a percent file stays small', async () => {
    noVideos();
    google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['/v1/jobs/job1/reports', { reports: [{ id: 'r1', createTime: '2026-11-13T00:00:00Z', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/r1' }] }],
      ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
      ['/v1/media/r1', reachCsv(['20261111,UCme,vidA,1000,4.5', '20261112,UCme,vidA,1000,0.8'])],
    ]);
    await syncOwnAnalytics(NOW, store());
    const rows = db.prepare('SELECT day, ctr FROM own_reach ORDER BY day').all() as Array<{ ctr: number }>;
    expect(rows.map((r) => r.ctr)).toEqual([0.045, 0.008]);
  });

  it('imports reports oldest first, so a backfill created later wins', async () => {
    noVideos();
    google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['/v1/jobs/job1/reports', { reports: [
        { id: 'fix', createTime: '2026-11-15T00:00:00Z', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/fix' },
        { id: 'orig', createTime: '2026-11-13T00:00:00Z', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/orig' },
      ] }],
      ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
      ['/v1/media/fix', reachCsv(['20261111,UCme,vidA,2000,0.05'])],
      ['/v1/media/orig', reachCsv(['20261111,UCme,vidA,1000,0.05'])],
    ]);
    await syncOwnAnalytics(NOW, store());
    expect(db.prepare('SELECT impressions FROM own_reach').get()).toEqual({ impressions: 2000 });
  });

  it('finds the job again when the cached one is gone', async () => {
    noVideos();
    setState('reach_job_id', 'deleted');
    const asked = google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['/v1/jobs/deleted/reports', { error: { message: 'not found' } }, 404],
      ['/v1/jobs/job1/reports', { reports: [] }],
      ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
    ]);
    expect(await syncOwnAnalytics(NOW, store())).toBe('ok');
    expect(getState('reach_job_id')).toBe('job1');
    expect(asked).toContain('GET https://youtubereporting.googleapis.com/v1/jobs/job1/reports');
  });

  it('keeps going when one video\'s detail call fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    google([
      ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
      ['dimensions=video&', report(['video', 'views'], [['vidA', 5]])],
      ['dimensions=elapsedVideoTimeRatio', { error: { message: 'bad' } }, 400],
      ['/v1/jobs/job1/reports', { reports: [{ id: 'r1', createTime: '2026-11-13T00:00:00Z', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/r1' }] }],
      ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
      ['/v1/media/r1', reachCsv(['20261111,UCme,vidA,1000,0.05'])],
    ]);
    expect(await syncOwnAnalytics(NOW, store())).toBe('ok');
    expect(ownAnalytics('vidA')!.impressions).toBe(1000);
  });

  it('fails with the sign-in hint when Google rejects the token', async () => {
    google([['oauth2.googleapis.com/token', { error: 'invalid_grant' }, 400]]);
    await expect(syncOwnAnalytics(NOW, store())).rejects.toThrow('just auth-youtube');
  });
});

describe('videoDetail', () => {
  const reachCsv = 'date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261111,UCme,vidN,1000,0.05\n20261112,UCme,vidN,3000,0.03\n20261112,UCme,vidA,50,0.1\n';
  const routes = (): Array<[string, unknown, number?]> => [
    ['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }],
    ['youtube/v3/videos', { items: [{ id: 'vidN', snippet: { title: 'New one', publishedAt: '2026-11-18T09:00:00Z' }, contentDetails: { duration: 'PT5M12S' }, statistics: { viewCount: '420' } }] }],
    ['dimensions=elapsedVideoTimeRatio', report(['elapsedVideoTimeRatio', 'audienceWatchRatio', 'relativeRetentionPerformance'], [[0.01, 1, 0.5], [0.02, 0.9, 0.5]])],
    ['dimensions=insightTrafficSourceType', report(['insightTrafficSourceType', 'views', 'estimatedMinutesWatched'], [['YT_SEARCH', 300, 9]])],
    ['metrics=views%2CestimatedMinutesWatched%2CaverageViewDuration%2CaverageViewPercentage', report(['views', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage'], [[400, 900, 135, 43.2]])],
    ['/v1/jobs/job1/reports', { reports: [{ id: 'r1', createTime: '2026-11-13T00:00:00Z', downloadUrl: 'https://youtubereporting.googleapis.com/v1/media/r1' }] }],
    ['/v1/jobs', { jobs: [{ id: 'job1', reportTypeId: 'channel_reach_basic_a1' }] }],
    ['/v1/media/r1', reachCsv],
  ];

  it('fetches one named video: its length, stats, retention curve, traffic and reach, from its publish day', async () => {
    const asked = google(routes());
    const d = await videoDetail('vidN', NOW, store());
    expect(d).toMatchObject({
      videoId: 'vidN', title: 'New one', publishedAt: '2026-11-18T09:00:00Z', durationSec: 312, fetchedAt: NOW.toISOString(),
      views: 400, averageViewDuration: 135, averageViewPercentage: 43.2,
      retention: [{ ratio: 0.01, watchRatio: 1, relative: 0.5 }, { ratio: 0.02, watchRatio: 0.9, relative: 0.5 }],
      traffic: [{ source: 'YT_SEARCH', views: 300, minutes: 9 }],
      reach: { impressions: 4000, days: 2, lastDay: '20261112' },
    });
    expect(d.reach.ctr).toBeCloseTo((1000 * 0.05 + 3000 * 0.03) / 4000);
    const curve = asked.find((u) => u.includes('elapsedVideoTimeRatio'))!;
    expect(curve).toContain('filters=video%3D%3DvidN');
    expect(curve).toContain('startDate=2026-11-18');
    expect(curve).toContain('endDate=2026-11-20');
    // the curve is kept for the pack too
    expect(db.prepare('SELECT COUNT(*) n FROM own_retention WHERE video_id = ?').get('vidN')).toEqual({ n: 2 });
  });

  it('says what to run when analytics is not connected, and names a video that is not there', async () => {
    await expect(videoDetail('vidN', NOW, store(null))).rejects.toThrow('just auth-youtube');
    google([['oauth2.googleapis.com/token', { access_token: 'at', expires_in: 3599 }], ['youtube/v3/videos', { items: [] }]]);
    await expect(videoDetail('vidX', NOW, store())).rejects.toThrow('vidX is not a video on this channel');
  });

  it('keeps the reading when the reach report fails, with the reason', async () => {
    google([...routes().filter(([m]) => !m.startsWith('/v1')), ['/v1/jobs', { error: { message: 'down' } }, 500]]);
    const d = await videoDetail('vidN', NOW, store());
    expect(d.reach.impressions).toBe(0);
    expect(d.reach.error).toMatch(/HTTP 500/);
  });
});
