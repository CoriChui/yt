import { getDb } from '../db.js';
import { ytGet, YtHttpError } from './api.js';
import { currentOutliers } from './watchlist.js';

/** Comments that ask for something: the viewer requests worth pitching from. */
export const REQUEST_PATTERNS: RegExp[] = [
  /can (you|someone) (make|build|do)/i,
  /please (make|build|do)/i,
  /someone should/i,
  /do .* next/i,
  /next video/i,
  /how (do|can) i/i,
  /tutorial/i,
  /would love to see/i,
  /i wish/i,
];

const REFETCH_DAYS = 3;
const RECENT_DAYS = 14;
const MAX_TEXT = 300;

export function isRequest(text: string): boolean {
  return REQUEST_PATTERNS.some((re) => re.test(text));
}

interface ThreadList {
  items?: Array<{
    id?: string;
    snippet?: { topLevelComment?: { snippet?: { textDisplay?: string; likeCount?: number; publishedAt?: string } } };
  }>;
}

/**
 * Reads the top comments of the strongest long-form outliers (1 unit per video) and keeps the requests.
 * A video is read at most once per 3 days; comments turned off (403) count as read.
 */
export async function collectCommentRequests(now: Date, maxVideos = 10): Promise<number> {
  const db = getDb();
  const since = new Date(now.getTime() - REFETCH_DAYS * 86400_000).toISOString();
  const fetchedAt = db.prepare('SELECT fetched_at FROM comment_fetches WHERE video_id = ?');
  const markFetched = db.prepare(
    `INSERT INTO comment_fetches (video_id, fetched_at) VALUES (?, ?)
     ON CONFLICT(video_id) DO UPDATE SET fetched_at = excluded.fetched_at`,
  );
  const insert = db.prepare(
    `INSERT INTO comment_requests (id, video_id, text, likes, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET likes = excluded.likes, fetched_at = excluded.fetched_at`,
  );

  const videos = currentOutliers(3, now)
    .filter((o) => !o.isShort)
    .filter((o) => {
      const row = fetchedAt.get(o.videoId) as { fetched_at: string } | undefined;
      return !row || row.fetched_at < since;
    })
    .slice(0, maxVideos);

  let n = 0;
  for (const v of videos) {
    let data: ThreadList;
    try {
      data = await ytGet<ThreadList>('commentThreads', {
        part: 'snippet', videoId: v.videoId, order: 'relevance', maxResults: 100, textFormat: 'plainText',
      });
    } catch (e) {
      // Comments off (403) or a video that vanished (404): count it as read so it is not retried every pass.
      // Quota and budget errors propagate and stop the loop.
      if (e instanceof YtHttpError) {
        markFetched.run(v.videoId, now.toISOString());
        continue;
      }
      throw e;
    }
    for (const t of data.items ?? []) {
      const c = t.snippet?.topLevelComment?.snippet;
      if (!t.id || !c?.textDisplay || !isRequest(c.textDisplay)) continue;
      insert.run(t.id, v.videoId, c.textDisplay.slice(0, MAX_TEXT), c.likeCount ?? 0, c.publishedAt ?? now.toISOString(), now.toISOString());
      n++;
    }
    markFetched.run(v.videoId, now.toISOString());
  }
  return n;
}

/** Requests published in the last 14 days, most liked first. */
export function recentRequests(now: Date, limit = 15): Array<{ id: string; videoId: string; text: string; likes: number }> {
  const since = new Date(now.getTime() - RECENT_DAYS * 86400_000).toISOString();
  return getDb()
    .prepare(
      `SELECT id, video_id AS videoId, text, likes FROM comment_requests
       WHERE published_at >= ? ORDER BY likes DESC, published_at DESC LIMIT ?`,
    )
    .all(since, limit) as Array<{ id: string; videoId: string; text: string; likes: number }>;
}
