import { MONTH, searchVideos } from './search.js';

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

/**
 * The most viewed videos from the last 30 days for a topic: yt-dlp finds them, one videos call (1 unit per 50) fills the
 * views. `source` tags those calls in quota_log.
 */
export async function searchRecent(topic: string, now: Date, max = 5, source?: string): Promise<RecentVideo[]> {
  const hits = await searchVideos(coreQuery(topic), { max, window: MONTH, now, source });
  return hits
    .map((h) => ({
      url: `https://www.youtube.com/watch?v=${h.id}`,
      title: h.title,
      channel: h.channelTitle ?? '',
      views: h.views ?? 0,
    }))
    .sort((a, b) => b.views - a.views);
}
