import { MONTH, searchVideos, type SearchHit, type Window } from './search.js';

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
  return hits.map(toRecent).sort((a, b) => b.views - a.views);
}

const toRecent = (h: SearchHit): RecentVideo => ({
  url: `https://www.youtube.com/watch?v=${h.id}`,
  title: h.title,
  channel: h.channelTitle ?? '',
  views: h.views ?? 0,
});

/** YouTube's "this year, type video" filter in relevance order: the closest videos come first, not the biggest ones. */
const YEAR: Window = { days: 365, sp: 'EgQIBRAB' };
/** Rivals looked at per idea, over all its rival searches. */
const MAX_RIVALS = 50;

type Search = typeof searchVideos;

/**
 * The videos from the last 12 months closest to the idea: each query searched by relevance, the results taken in turn
 * (first of each, then second of each), each video once, at most 50. Each query costs 1 unit (views), or 101 when yt-dlp
 * is refused and the search goes to the API.
 */
export async function searchRivals(queries: string[], now: Date, source?: string, search: Search = searchVideos): Promise<RecentVideo[]> {
  const lists: RecentVideo[][] = [];
  for (const q of queries) {
    lists.push((await search(coreQuery(q), { max: MAX_RIVALS, window: YEAR, relevance: true, now, source })).map(toRecent));
  }
  const out = new Map<string, RecentVideo>();
  for (let i = 0; i < MAX_RIVALS; i++) {
    for (const l of lists) if (l[i] && out.size < MAX_RIVALS && !out.has(l[i].url)) out.set(l[i].url, l[i]);
  }
  return [...out.values()];
}
