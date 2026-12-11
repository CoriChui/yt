// The public counts at reading time. YouTube Analytics only covers fully processed days, so its view count lags the
// real one by one to three days. The number a reading ranks on is the live public count from the Data API
// (videos.list statistics, read with the channel's own login, the same client as yt youtube; keys come from the Keychain
// and are never printed). The analytics numbers stay in the reading, with the last day they cover. Nothing here guesses:
// no live count, no answer, and the analytics view count is never a stand-in.
import { getVideo } from '../../youtube/lib/reads.mjs';

const count = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** { views, likes, comments, readAt } from videos.list statistics, or throws saying why not. likes and comments are null when hidden. */
export async function liveCountsFromApi(client, id, now = new Date()) {
  const v = await getVideo(client, id, 'statistics');
  const views = count(v.statistics?.viewCount);
  if (views === null) throw new Error(`YouTube gave no public view count for ${id}`);
  return { views, likes: count(v.statistics?.likeCount), comments: count(v.statistics?.commentCount), readAt: now.toISOString() };
}

/** The last day the Analytics API has views for this video, as YYYY-MM-DD, or null when it cannot be read. */
export async function analyticsThroughFromApi(client, id, publishedAt, now = new Date()) {
  const r = await client.analytics({
    ids: 'channel==MINE', startDate: String(publishedAt).slice(0, 10), endDate: now.toISOString().slice(0, 10), // utc-date: calendar math or an API day, not an owner stamp
    dimensions: 'day', metrics: 'views', filters: `video==${id}`, sort: 'day',
  });
  const days = (r.rows ?? []).map((row) => String(row[0])).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return days.at(-1) ?? null;
}
