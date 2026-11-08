import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';

vi.mock('../../src/yt/api.js', () => ({ ytGet: vi.fn() }));
import { ytGet } from '../../src/yt/api.js';
import { collectWatchlist, currentOutliers } from '../../src/yt/watchlist.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

let db: Db;
let videoViews: Record<string, number>;
let playlist: Array<{ id: string; publishedAt: string }>;

function wireYt() {
  vi.mocked(ytGet).mockImplementation(async (method: string, params: Record<string, string | number>) => {
    if (method === 'channels') {
      return { items: [{ id: 'UC1', snippet: { title: 'One' }, statistics: { subscriberCount: '1000', viewCount: '0', videoCount: '0' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] };
    }
    if (method === 'playlistItems') {
      return { items: playlist.map((p) => ({ snippet: { title: `t-${p.id}` }, contentDetails: { videoId: p.id, videoPublishedAt: p.publishedAt } })) };
    }
    if (method === 'videos') {
      const ids = String(params.id).split(',');
      return {
        items: ids.filter((id) => id in videoViews).map((id) => ({
          id,
          snippet: { title: `t-${id}`, publishedAt: playlist.find((p) => p.id === id)!.publishedAt },
          contentDetails: { duration: 'PT10M' },
          statistics: { viewCount: String(videoViews[id]), likeCount: '1', commentCount: '1' },
        })),
      };
    }
    throw new Error(`unexpected ${method}`);
  });
}

beforeEach(() => {
  db = freshDb();
  vi.mocked(ytGet).mockReset();
  playlist = [
    { id: 'v1', publishedAt: hoursAgo(24) },
    { id: 'v2', publishedAt: hoursAgo(48) },
    { id: 'v3', publishedAt: hoursAgo(72) },
    { id: 'v4', publishedAt: hoursAgo(96) },
  ];
  videoViews = { v1: 5000, v2: 100, v3: 200, v4: 300 };
  wireYt();
});

const channels = [{ id: 'UC1', label: 'One' }];

describe('collectWatchlist', () => {
  it('stores one snapshot per video and tracks for 14 days', async () => {
    await collectWatchlist(NOW, channels);
    expect((db.prepare('SELECT COUNT(*) c FROM snapshots').get() as { c: number }).c).toBe(4);
    const v = db.prepare(`SELECT published_at, track_until FROM videos WHERE id='v1'`).get() as { published_at: string; track_until: string };
    expect(new Date(v.track_until).getTime() - new Date(v.published_at).getTime()).toBe(14 * 86400_000);
  });

  it('marks a video missing from videos.list as gone and stops asking for it', async () => {
    await collectWatchlist(NOW, channels);
    delete videoViews.v2;
    await collectWatchlist(new Date(NOW.getTime() + 3 * 3600_000), channels);
    expect((db.prepare(`SELECT gone FROM videos WHERE id='v2'`).get() as { gone: number }).gone).toBe(1);
    await collectWatchlist(new Date(NOW.getTime() + 6 * 3600_000), channels);
    const lastVideosCall = vi.mocked(ytGet).mock.calls.filter((c) => c[0] === 'videos').at(-1)!;
    expect(String(lastVideosCall[1].id)).not.toContain('v2');
  });

  it('finds the outlier against the channel baseline', async () => {
    await collectWatchlist(NOW, channels);
    const out = currentOutliers(5, NOW);
    expect(out.map((o) => o.videoId)).toEqual(['v1']);
    expect(out[0].ratio).toBe(25);
    expect(out[0].subs).toBe(1000);
  });

  it('a channel with only 2 videos has no outliers', async () => {
    playlist = playlist.slice(0, 2);
    await collectWatchlist(NOW, channels);
    expect(currentOutliers(1, NOW)).toEqual([]);
  });
});
