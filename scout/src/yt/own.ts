import { config } from '../config.js';
import { getDb } from '../db.js';
import { ytGet, YtHttpError } from './api.js';
import { chunk } from './watchlist.js';
import { parseIsoDuration } from './outliers.js';

/** Pulls the channel's own uploads into own_videos so pitches never repeat finished work. */
export async function syncOwnUploads(): Promise<number> {
  if (!config.ownChannelId) return 0;
  const ch = await ytGet<{ items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }> }>('channels', {
    part: 'contentDetails',
    id: config.ownChannelId,
  });
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return 0;
  type Items = { items?: Array<{ snippet?: { title?: string }; contentDetails?: { videoId?: string; videoPublishedAt?: string } }> };
  let data: Items;
  try {
    data = await ytGet<Items>('playlistItems', { part: 'snippet,contentDetails', playlistId: uploads, maxResults: 50 });
  } catch (e) {
    // A channel with no uploads yet has no uploads playlist: YouTube answers 404.
    if (e instanceof YtHttpError && e.status === 404) return 0;
    throw e;
  }
  const upsert = getDb().prepare(
    `INSERT INTO own_videos (id, title, published_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title`,
  );
  const ids: string[] = [];
  for (const it of data.items ?? []) {
    const id = it.contentDetails?.videoId;
    if (!id) continue;
    upsert.run(id, it.snippet?.title ?? '', it.contentDetails?.videoPublishedAt ?? null);
    ids.push(id);
  }
  await syncOwnStats(ids);
  return ids.length;
}

/** View, like and comment counts and the length of the channel's own videos (1 unit per 50). */
async function syncOwnStats(ids: string[]): Promise<void> {
  const update = getDb().prepare('UPDATE own_videos SET views = ?, likes = ?, comments = ?, duration_s = ? WHERE id = ?');
  for (const batch of chunk(ids, 50)) {
    const res = await ytGet<{ items?: Array<{
      id: string; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string }; contentDetails?: { duration?: string };
    }> }>('videos', { part: 'statistics,contentDetails', id: batch.join(',') });
    for (const v of res?.items ?? []) {
      const st = v.statistics ?? {};
      const dur = parseIsoDuration(v.contentDetails?.duration ?? '');
      update.run(Number(st.viewCount ?? 0), Number(st.likeCount ?? 0), Number(st.commentCount ?? 0), dur || null, v.id);
    }
  }
}
