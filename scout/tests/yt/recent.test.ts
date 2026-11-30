import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/yt/search.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/search.js')>();
  return { ...real, searchVideos: vi.fn() };
});
import { searchVideos, MONTH } from '../../src/yt/search.js';
import { searchRecent, searchRivals } from '../../src/yt/recent.js';

const NOW = new Date('2026-11-19T12:00:00Z');

describe('searchRecent', () => {
  it('searches the last month by yt-dlp first, with the core words of the title, and sorts by views', async () => {
    vi.mocked(searchVideos).mockResolvedValue([
      { id: 'a', title: 'A', channelId: 'C', channelTitle: 'Chan', publishedAt: null, views: 5 },
      { id: 'b', title: 'B', channelId: 'C', channelTitle: null, publishedAt: null, views: null },
      { id: 'c', title: 'C', channelId: 'C', channelTitle: 'Chan', publishedAt: null, views: 90 },
    ]);
    const out = await searchRecent('Why "AI" agents fail!! (a story)', NOW, 3);
    expect(vi.mocked(searchVideos).mock.calls[0][0]).toBe('Why AI agents fail a story');
    expect(vi.mocked(searchVideos).mock.calls[0][1]).toMatchObject({ max: 3, window: MONTH, now: NOW });
    expect(out.map((v) => [v.url, v.views, v.channel])).toEqual([
      ['https://www.youtube.com/watch?v=c', 90, 'Chan'],
      ['https://www.youtube.com/watch?v=a', 5, 'Chan'],
      ['https://www.youtube.com/watch?v=b', 0, ''],
    ]);
  });
});

describe('searchRivals', () => {
  it('searches each query over the last year by relevance, takes the results in turn and keeps each video once', async () => {
    const hit = (id: string, views: number) => ({ id, title: id, channelId: 'C', channelTitle: 'Chan', publishedAt: null, views });
    const search = vi.fn()
      .mockResolvedValueOnce([hit('a', 1), hit('b', 900)])
      .mockResolvedValueOnce([hit('b', 900), hit('c', 2)]);
    const out = await searchRivals(['one title', 'another name'], NOW, 'gather:x', search);
    expect(search.mock.calls.map((c) => c[0])).toEqual(['one title', 'another name']);
    expect(search.mock.calls[0][1]).toMatchObject({ window: { days: 365, sp: 'EgQIBRAB' }, relevance: true, source: 'gather:x' });
    expect(out.map((v) => v.title)).toEqual(['a', 'b', 'c']);
  });
});
