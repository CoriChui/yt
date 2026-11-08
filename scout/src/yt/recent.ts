import { ytGet } from './api.js';

interface SearchItem { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }

/** The core words of a title, for the YouTube search. */
function coreQuery(title: string): string {
  return title.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 10).join(' ');
}

export interface RecentVideo {
  url: string;
  title: string;
  channel: string;
  views: number;
}

/** The most viewed videos from the last 30 days for a topic (one 100-unit search plus one videos call). */
export async function searchRecent(topic: string, now: Date, max = 5): Promise<RecentVideo[]> {
  const search = await ytGet<{ items?: SearchItem[] }>('search', {
    part: 'snippet', type: 'video', order: 'viewCount', maxResults: max,
    publishedAfter: new Date(now.getTime() - 30 * 86400_000).toISOString(),
    q: coreQuery(topic),
  });
  const hits = (search.items ?? []).filter((i) => i.id?.videoId);
  if (!hits.length) return [];
  const stats = await ytGet<{ items?: Array<{ id: string; statistics?: { viewCount?: string } }> }>('videos', {
    part: 'statistics', id: hits.map((h) => h.id!.videoId!).join(','),
  });
  const views = new Map((stats.items ?? []).map((v) => [v.id, Number(v.statistics?.viewCount ?? 0)]));
  return hits
    .map((h) => ({
      url: `https://www.youtube.com/watch?v=${h.id!.videoId!}`,
      title: h.snippet?.title ?? '',
      channel: h.snippet?.channelTitle ?? '',
      views: views.get(h.id!.videoId!) ?? 0,
    }))
    .sort((a, b) => b.views - a.views);
}
