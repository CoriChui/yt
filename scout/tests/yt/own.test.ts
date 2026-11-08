import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { config } from '../../src/config.js';

vi.mock('../../src/yt/api.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/api.js')>();
  return { ...real, ytGet: vi.fn() };
});
import { ytGet, YtHttpError } from '../../src/yt/api.js';
import { syncOwnUploads } from '../../src/yt/own.js';

beforeEach(() => { freshDb(); vi.mocked(ytGet).mockReset(); });

describe('syncOwnUploads', () => {
  it('does nothing without OWN_CHANNEL_ID', async () => {
    config.ownChannelId = '';
    expect(await syncOwnUploads()).toBe(0);
    expect(ytGet).not.toHaveBeenCalled();
  });

  it('stores the channel uploads', async () => {
    config.ownChannelId = 'UCME';
    vi.mocked(ytGet)
      .mockResolvedValueOnce({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UUME' } } }] })
      .mockResolvedValueOnce({ items: [{ snippet: { title: 'Ep 1' }, contentDetails: { videoId: 'e1', videoPublishedAt: '2026-11-20T00:00:00Z' } }] });
    expect(await syncOwnUploads()).toBe(1);
  });

  it('stores view, like and comment counts', async () => {
    config.ownChannelId = 'UCME';
    vi.mocked(ytGet)
      .mockResolvedValueOnce({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UUME' } } }] })
      .mockResolvedValueOnce({ items: [{ snippet: { title: 'Ep 1' }, contentDetails: { videoId: 'e1', videoPublishedAt: '2026-11-20T00:00:00Z' } }] })
      .mockResolvedValueOnce({ items: [{ id: 'e1', statistics: { viewCount: '1200', likeCount: '80', commentCount: '15' }, contentDetails: { duration: 'PT9M30S' } }] });
    await syncOwnUploads();
    const { getDb } = await import('../../src/db.js');
    expect(getDb().prepare('SELECT views, likes, comments, duration_s FROM own_videos').get()).toEqual({ views: 1200, likes: 80, comments: 15, duration_s: 570 });
    expect(vi.mocked(ytGet).mock.calls[2]).toEqual(['videos', { part: 'statistics,contentDetails', id: 'e1' }]);
  });

  it('treats an empty uploads playlist (404) as no uploads', async () => {
    config.ownChannelId = 'UCME';
    vi.mocked(ytGet)
      .mockResolvedValueOnce({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UUME' } } }] })
      .mockRejectedValueOnce(new YtHttpError('playlistItems', 404));
    expect(await syncOwnUploads()).toBe(0);
  });
});
