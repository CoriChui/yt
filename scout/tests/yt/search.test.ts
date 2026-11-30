import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';

vi.mock('../../src/yt/api.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/api.js')>();
  return { ...real, ytGet: vi.fn() };
});
import { ytGet, BudgetExceededError } from '../../src/yt/api.js';
import { searchVideos, WEEK, MONTH } from '../../src/yt/search.js';
import type { Spawn } from '../../../tools/outliers/lib/ytdlp.mjs';

const NOW = new Date('2026-11-19T12:00:00Z');
const entries = (...ids: string[]) => JSON.stringify({ entries: ids.map((id) => ({ id, title: `t-${id}`, ie_key: 'Youtube' })) });
const ok = (stdout: string): ReturnType<Spawn> => ({ status: 0, stdout, stderr: '' });
const BOT = { status: 1, stdout: '', stderr: "ERROR: [youtube] x: Sign in to confirm you're not a bot" };
const info = (id: string, views: number, published: string, ch = `C-${id}`) => ({
  id, snippet: { channelId: ch, channelTitle: `T-${ch}`, title: `t-${id}`, publishedAt: published },
  statistics: { viewCount: String(views) },
});
const videosReply = (...items: ReturnType<typeof info>[]) => async (m: string) => {
  if (m === 'videos') return { items };
  throw new Error(`unexpected ${m}`);
};
const calls = (m: string) => vi.mocked(ytGet).mock.calls.filter((c) => c[0] === m);
const log = () => {};

beforeEach(() => { freshDb(); vi.mocked(ytGet).mockReset(); });

describe('searchVideos: yt-dlp first', () => {
  it('lists by yt-dlp and fills channel, date and views with one videos call, no search.list', async () => {
    const spawn = vi.fn<Spawn>(() => ok(entries('a', 'b')));
    vi.mocked(ytGet).mockImplementation(videosReply(info('a', 100, '2026-11-18T00:00:00Z'), info('b', 900, '2026-11-17T00:00:00Z')) as never);
    const hits = await searchVideos('q', { max: 25 }, { spawn, log });
    expect(calls('search')).toHaveLength(0);
    expect(calls('videos')).toHaveLength(1);
    expect(calls('videos')[0][1]).toMatchObject({ part: 'snippet,statistics', id: 'a,b' });
    expect(hits.map((h) => [h.id, h.channelId, h.channelTitle, h.views, h.publishedAt])).toEqual([
      ['a', 'C-a', 'T-C-a', 100, '2026-11-18T00:00:00Z'],
      ['b', 'C-b', 'T-C-b', 900, '2026-11-17T00:00:00Z'],
    ]);
    expect(spawn.mock.calls[0][1]).toContain('ytsearch25:q');
  });

  it('a window search asks for the most viewed of the week or month, drops what is older, and sorts by views', async () => {
    const spawn = vi.fn<Spawn>(() => ok(entries('a', 'b', 'c')));
    vi.mocked(ytGet).mockImplementation(videosReply(
      info('a', 100, '2026-11-18T00:00:00Z'), info('b', 900, '2026-11-01T00:00:00Z'), info('c', 500, '2026-11-15T00:00:00Z')) as never);
    const hits = await searchVideos('big news', { max: 25, window: WEEK, now: NOW }, { spawn, log });
    const target = spawn.mock.calls[0][1].at(-1) as string;
    expect(target).toContain('https://www.youtube.com/results?search_query=big%20news');
    expect(target).toContain('sp=CAMSBAgDEAE%3D');
    expect(spawn.mock.calls[0][1]).toContain('--playlist-end');
    expect(hits.map((h) => h.id)).toEqual(['c', 'a']);
    const month = vi.fn<Spawn>(() => ok(entries('a')));
    vi.mocked(ytGet).mockImplementation(videosReply(info('a', 1, '2026-11-18T00:00:00Z')) as never);
    await searchVideos('q', { max: 5, window: MONTH, now: NOW }, { spawn: month, log });
    expect(month.mock.calls[0][1].at(-1)).toContain('sp=CAMSBAgEEAE%3D');
  });

  it('a relevance search keeps the order YouTube gave and still drops what is older than the window', async () => {
    const spawn = vi.fn<Spawn>(() => ok(entries('a', 'b', 'c')));
    vi.mocked(ytGet).mockImplementation(videosReply(
      info('a', 100, '2026-11-18T00:00:00Z'), info('b', 900, '2025-01-01T00:00:00Z'), info('c', 500, '2026-01-15T00:00:00Z')) as never);
    const hits = await searchVideos('q', { max: 25, window: { days: 365, sp: 'EgQIBRAB' }, relevance: true, now: NOW }, { spawn, log });
    expect(spawn.mock.calls[0][1].at(-1)).toContain('sp=EgQIBRAB');
    expect(hits.map((h) => h.id)).toEqual(['a', 'c']);
  });

  it('fills 50 ids to a unit', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `v${i}`);
    const spawn = vi.fn<Spawn>(() => ok(entries(...ids)));
    vi.mocked(ytGet).mockImplementation(async () => ({ items: [] }) as never);
    await searchVideos('q', { max: 120 }, { spawn, log });
    expect(calls('videos').map((c) => String(c[1].id).split(',').length)).toEqual([50, 50, 20]);
  });

  it('retries once with the android_vr client when yt-dlp is refused, and then needs no search.list', async () => {
    const spawn = vi.fn<Spawn>().mockReturnValueOnce(BOT).mockReturnValueOnce(ok(entries('a')));
    vi.mocked(ytGet).mockImplementation(videosReply(info('a', 5, '2026-11-18T00:00:00Z')) as never);
    const hits = await searchVideos('q', { max: 5 }, { spawn, log });
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(spawn.mock.calls[1][1]).toContain('youtube:player_client=android_vr');
    expect(hits).toHaveLength(1);
    expect(calls('search')).toHaveLength(0);
  });

  it('goes to search.list only when yt-dlp was refused twice', async () => {
    const spawn = vi.fn<Spawn>(() => BOT);
    vi.mocked(ytGet).mockImplementation((async (m: string) => {
      if (m === 'search') return { items: [{ id: { videoId: 'z' } }] };
      return { items: [info('z', 42, '2026-11-18T00:00:00Z')] };
    }) as never);
    const hits = await searchVideos('q', { max: 10, window: WEEK, now: NOW }, { spawn, log });
    expect(calls('search')).toHaveLength(1);
    expect(calls('search')[0][1]).toMatchObject({ part: 'id', type: 'video', order: 'viewCount', maxResults: 10, q: 'q', publishedAfter: '2026-11-12T12:00:00.000Z' });
    expect(hits.map((h) => [h.id, h.views])).toEqual([['z', 42]]);
  });

  it('a search.list refused for budget propagates, so the caller stops', async () => {
    vi.mocked(ytGet).mockRejectedValue(new BudgetExceededError('search'));
    await expect(searchVideos('q', { max: 5 }, { spawn: () => BOT, log })).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it('another yt-dlp failure (not a refusal) gives nothing and spends nothing', async () => {
    const spawn = vi.fn<Spawn>(() => ({ status: 1, stdout: '', stderr: 'ERROR: unable to download webpage' }));
    expect(await searchVideos('q', { max: 5 }, { spawn, log })).toEqual([]);
    expect(vi.mocked(ytGet)).not.toHaveBeenCalled();
  });

  it('with no budget for the videos call the hits come back without dates, not an error', async () => {
    const spawn = vi.fn<Spawn>(() => ok(entries('a')));
    vi.mocked(ytGet).mockRejectedValue(new BudgetExceededError('videos'));
    const hits = await searchVideos('q', { max: 5 }, { spawn, log });
    expect(hits).toEqual([{ id: 'a', title: 't-a', channelId: null, channelTitle: null, publishedAt: null, views: null }]);
  });

  it('keeps yt-dlp view counts and channel when it gave them, and asks only for the ones it lacked', async () => {
    const full = JSON.stringify({ entries: [{ id: 'a', title: 'A', channel_id: 'CA', channel: 'Chan A', view_count: 77, ie_key: 'Youtube' }] });
    const spawn = vi.fn<Spawn>(() => ok(full));
    vi.mocked(ytGet).mockImplementation(videosReply(info('a', 99, '2026-11-18T00:00:00Z', 'OTHER')) as never);
    const hits = await searchVideos('q', { max: 5 }, { spawn, log });
    expect(hits[0]).toMatchObject({ channelId: 'CA', channelTitle: 'Chan A', views: 77, publishedAt: '2026-11-18T00:00:00Z' });
  });

  it('skips results that are not videos', async () => {
    const mixed = JSON.stringify({ entries: [{ id: 'PLabc', title: 'list', ie_key: 'YoutubeTab' }, { id: 'a', title: 'A', ie_key: 'Youtube' }] });
    vi.mocked(ytGet).mockImplementation(videosReply(info('a', 1, '2026-11-18T00:00:00Z')) as never);
    const hits = await searchVideos('q', { max: 5 }, { spawn: () => ok(mixed), log });
    expect(hits.map((h) => h.id)).toEqual(['a']);
  });
});

describe('search windows', () => {
  it("WEEK and MONTH come from the finder's windows", async () => {
    const { WINDOWS } = await import('../../../tools/outliers/lib/windows.mjs');
    expect(WEEK.sp).toBe('CAMSBAgDEAE%3D');
    expect(MONTH.days).toBe(30);
    expect(WEEK).toBe(WINDOWS.week);
    expect(MONTH).toBe(WINDOWS.month);
  });
});
