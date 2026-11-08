import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';

vi.mock('../../src/yt/api.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/api.js')>();
  return { ...real, ytGet: vi.fn() };
});
vi.mock('../../src/yt/watchlist.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/watchlist.js')>();
  return { ...real, currentOutliers: vi.fn() };
});
import { UNIT_COST, ytGet, YtHttpError } from '../../src/yt/api.js';
import { currentOutliers, type Outlier } from '../../src/yt/watchlist.js';
import { collectCommentRequests, isRequest, recentRequests } from '../../src/yt/comments.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const later = (h: number) => new Date(NOW.getTime() + h * 3600_000);
let db: Db;

const outlier = (videoId: string, isShort = false) => ({ videoId, isShort, ratio: 5 }) as Outlier;
const thread = (id: string, text: string, likes = 3) => ({
  id, snippet: { topLevelComment: { snippet: { textDisplay: text, likeCount: likes, publishedAt: NOW.toISOString() } } },
});

beforeEach(() => {
  db = freshDb();
  vi.mocked(ytGet).mockReset();
  vi.mocked(currentOutliers).mockReturnValue([outlier('vid1')]);
});

it('commentThreads costs 1 quota unit', () => expect(UNIT_COST.commentThreads).toBe(1));

describe('isRequest', () => {
  it('spots requests', () => {
    expect(isRequest('Can you build this for Godot?')).toBe(true);
    expect(isRequest('Do Zelda next!')).toBe(true);
    expect(isRequest('I wish someone made a tutorial on this')).toBe(true);
  });
  it('ignores plain comments', () => {
    expect(isRequest('great video')).toBe(false);
  });
});

describe('collectCommentRequests', () => {
  it('stores only request comments', async () => {
    vi.mocked(ytGet).mockResolvedValue({ items: [thread('c1', 'Please make a roguelike version'), thread('c2', 'nice')] });
    expect(await collectCommentRequests(NOW)).toBe(1);
    const rows = db.prepare('SELECT id, video_id, text, likes FROM comment_requests').all();
    expect(rows).toEqual([{ id: 'c1', video_id: 'vid1', text: 'Please make a roguelike version', likes: 3 }]);
    expect(vi.mocked(ytGet).mock.calls[0]).toEqual(['commentThreads', expect.objectContaining({
      part: 'snippet', videoId: 'vid1', order: 'relevance', maxResults: 100, textFormat: 'plainText',
    })]);
  });

  it('skips Shorts', async () => {
    vi.mocked(currentOutliers).mockReturnValue([outlier('s1', true)]);
    await collectCommentRequests(NOW);
    expect(ytGet).not.toHaveBeenCalled();
  });

  it('skips a video fetched in the last 3 days', async () => {
    vi.mocked(ytGet).mockResolvedValue({ items: [] });
    await collectCommentRequests(NOW);
    await collectCommentRequests(later(48));
    expect(ytGet).toHaveBeenCalledTimes(1);
    await collectCommentRequests(later(73));
    expect(ytGet).toHaveBeenCalledTimes(2);
  });

  it('treats comments-off as fetched', async () => {
    vi.mocked(ytGet).mockRejectedValue(new YtHttpError('commentThreads', 403));
    await expect(collectCommentRequests(NOW)).resolves.toBe(0);
    expect(db.prepare('SELECT video_id FROM comment_fetches').all()).toEqual([{ video_id: 'vid1' }]);
    await collectCommentRequests(later(1));
    expect(ytGet).toHaveBeenCalledTimes(1);
  });

  it('marks a video that errors as fetched and moves on to the next', async () => {
    vi.mocked(currentOutliers).mockReturnValue([outlier('bad'), outlier('good')]);
    vi.mocked(ytGet)
      .mockRejectedValueOnce(new YtHttpError('commentThreads', 404))
      .mockResolvedValueOnce({ items: [thread('c1', 'please make more')] });
    expect(await collectCommentRequests(NOW)).toBe(1);
    const fetched = (db.prepare('SELECT video_id FROM comment_fetches ORDER BY video_id').all() as Array<{ video_id: string }>).map((r) => r.video_id);
    expect(fetched).toEqual(['bad', 'good']);
  });

  it('cuts long text to 300 characters', async () => {
    vi.mocked(ytGet).mockResolvedValue({ items: [thread('c1', `Please make ${'x'.repeat(400)}`)] });
    await collectCommentRequests(NOW);
    expect((db.prepare('SELECT text FROM comment_requests').get() as { text: string }).text).toHaveLength(300);
  });
});

describe('recentRequests', () => {
  it('lists the last 14 days, most liked first', async () => {
    vi.mocked(ytGet).mockResolvedValue({ items: [thread('c1', 'please make A', 2), thread('c2', 'please make B', 9)] });
    await collectCommentRequests(NOW);
    expect(recentRequests(NOW).map((r) => r.id)).toEqual(['c2', 'c1']);
    expect(recentRequests(later(15 * 24))).toEqual([]);
  });
});
