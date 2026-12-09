import { getDb } from '../db.js';
import { loadChannels, type ChannelEntry } from '../config.js';
import { ytGet } from './api.js';
import { observePackaging, pickThumbUrl } from './packaging.js';
import { isShort, outlierRatio, parseIsoDuration, viewSpeed } from './outliers.js';

const TRACK_DAYS = 14;
const BASELINE_VIDEOS = 20;
const DAY = 86400_000;

interface YtChannel {
  id: string;
  snippet?: { title?: string };
  statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
}
interface YtPlaylistItem {
  snippet?: { title?: string };
  contentDetails?: { videoId?: string; videoPublishedAt?: string };
}
interface YtVideo {
  id: string;
  snippet?: { title?: string; publishedAt?: string; channelId?: string; thumbnails?: Record<string, { url?: string }> };
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** channels.list for up to 50 ids per call; stores subs, uploads playlist and lifetime avg views. */
export async function upsertChannels(ids: string[], origin: 'watchlist' | 'discovered' | 'network', now: Date): Promise<void> {
  const db = getDb();
  const upsert = db.prepare(`
    INSERT INTO channels (id, title, subs, uploads_playlist, avg_views, origin, added_at)
    VALUES (@id, @title, @subs, @uploads, @avg, @origin, @now)
    ON CONFLICT(id) DO UPDATE SET title = excluded.title, subs = excluded.subs,
      uploads_playlist = excluded.uploads_playlist, avg_views = excluded.avg_views,
      origin = CASE WHEN excluded.origin = 'watchlist' THEN 'watchlist' ELSE channels.origin END`);
  for (const batch of chunk(ids, 50)) {
    const data = await ytGet<{ items?: YtChannel[] }>('channels', {
      part: 'snippet,statistics,contentDetails',
      id: batch.join(','),
      maxResults: 50,
    });
    for (const c of data.items ?? []) {
      const views = Number(c.statistics?.viewCount ?? 0);
      const count = Number(c.statistics?.videoCount ?? 0);
      upsert.run({
        id: c.id,
        title: c.snippet?.title ?? '',
        subs: Number(c.statistics?.subscriberCount ?? 0),
        uploads: c.contentDetails?.relatedPlaylists?.uploads ?? null,
        avg: count > 0 ? Math.round(views / count) : null,
        origin,
        now: now.toISOString(),
      });
    }
  }
}

/** Insert a video row if new. Tracking lasts 14 days from publish. */
export function insertVideo(v: { id: string; channelId: string; title: string; publishedAt: string }): void {
  const trackUntil = new Date(new Date(v.publishedAt).getTime() + TRACK_DAYS * DAY).toISOString();
  getDb()
    .prepare(`INSERT OR IGNORE INTO videos (id, channel_id, title, published_at, track_until) VALUES (?, ?, ?, ?, ?)`)
    .run(v.id, v.channelId, v.title, v.publishedAt, trackUntil);
}

/** Snapshot every video still in its tracking window, plus new ones never snapshotted (baseline). */
export async function snapshotTracked(now: Date): Promise<void> {
  const ids = (
    getDb()
      .prepare(
        `SELECT id FROM videos WHERE gone = 0 AND (track_until > ?
           OR NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.video_id = videos.id))`,
      )
      .all(now.toISOString()) as Array<{ id: string }>
  ).map((r) => r.id);
  await snapshotVideos(ids, now);
}

/** One reading of these videos' views, likes and comments (videos.list, 1 unit per 50). A video YouTube no longer returns is marked gone. */
export async function snapshotVideos(ids: string[], now: Date, opts: { source?: string } = {}): Promise<void> {
  const db = getDb();
  const insertSnap = db.prepare(
    `INSERT OR REPLACE INTO snapshots (video_id, at, views, likes, comments) VALUES (?, ?, ?, ?, ?)`,
  );
  const updateVideo = db.prepare(`UPDATE videos SET title = ?, duration_s = ?, is_short = ? WHERE id = ?`);
  const markGone = db.prepare(`UPDATE videos SET gone = 1 WHERE id = ?`);

  for (const batch of chunk(ids, 50)) {
    const data = await ytGet<{ items?: YtVideo[] }>('videos', {
      part: 'snippet,statistics,contentDetails',
      id: batch.join(','),
      maxResults: 50,
    }, opts);
    const seen = new Set<string>();
    // Before the title is overwritten below: a changed title or thumbnail is recorded for `just wins`. Never blocks the snapshot.
    try {
      await observePackaging((data.items ?? []).map((v) => ({ id: v.id, title: v.snippet?.title ?? '', thumbUrl: pickThumbUrl(v.snippet?.thumbnails) })), now);
    } catch (e) {
      console.error(`[packaging] ${e instanceof Error ? e.message : String(e)}`);
    }
    for (const v of data.items ?? []) {
      seen.add(v.id);
      const dur = parseIsoDuration(v.contentDetails?.duration ?? '');
      updateVideo.run(v.snippet?.title ?? '', dur, isShort(dur) ? 1 : 0, v.id);
      insertSnap.run(
        v.id,
        now.toISOString(),
        Number(v.statistics?.viewCount ?? 0),
        Number(v.statistics?.likeCount ?? 0),
        Number(v.statistics?.commentCount ?? 0),
      );
    }
    for (const id of batch) if (!seen.has(id)) markGone.run(id);
  }
}

/** Reads the watchlist's uploads (latest 20, so new channels get a baseline) and snapshots tracked videos. */
export async function collectWatchlist(now = new Date(), channels: ChannelEntry[] = loadChannels()): Promise<void> {
  const db = getDb();
  if (channels.length) await upsertChannels(channels.map((c) => c.id), 'watchlist', now);

  const rows = db
    .prepare(`SELECT id, uploads_playlist FROM channels WHERE origin = 'watchlist' AND uploads_playlist IS NOT NULL`)
    .all() as Array<{ id: string; uploads_playlist: string }>;
  const wanted = new Set(channels.map((c) => c.id));

  for (const ch of rows) {
    if (!wanted.has(ch.id)) continue;
    const data = await ytGet<{ items?: YtPlaylistItem[] }>('playlistItems', {
      part: 'snippet,contentDetails',
      playlistId: ch.uploads_playlist,
      maxResults: BASELINE_VIDEOS,
    });
    for (const it of data.items ?? []) {
      const id = it.contentDetails?.videoId;
      const publishedAt = it.contentDetails?.videoPublishedAt;
      if (!id || !publishedAt) continue;
      insertVideo({ id, channelId: ch.id, title: it.snippet?.title ?? '', publishedAt });
    }
  }
  await snapshotTracked(now);
}

/**
 * Views of the channel's other videos of the same kind (Short or long): the snapshot nearest
 * the given age when one exists close enough, else latest views when fewer than 3 match.
 */
export function baselineFor(videoId: string, ageHours: number): number[] {
  const db = getDb();
  const v = db.prepare(`SELECT channel_id, is_short FROM videos WHERE id = ?`).get(videoId) as
    | { channel_id: string; is_short: number | null }
    | undefined;
  if (!v) return [];
  const others = db
    .prepare(
      `SELECT id, published_at FROM videos WHERE channel_id = ? AND id != ? AND COALESCE(is_short, 0) = ?
       ORDER BY published_at DESC LIMIT ?`,
    )
    .all(v.channel_id, videoId, v.is_short ?? 0, BASELINE_VIDEOS) as Array<{ id: string; published_at: string }>;

  const snaps = db.prepare(`SELECT at, views FROM snapshots WHERE video_id = ? ORDER BY at`);
  const tolerance = Math.max(3, ageHours * 0.25);
  const aged: number[] = [];
  const latest: number[] = [];
  for (const o of others) {
    const list = snaps.all(o.id) as Array<{ at: string; views: number }>;
    if (!list.length) continue;
    latest.push(list[list.length - 1].views);
    const pub = new Date(o.published_at).getTime();
    let best: { diff: number; views: number } | null = null;
    for (const s of list) {
      const diff = Math.abs((new Date(s.at).getTime() - pub) / 3600_000 - ageHours);
      if (!best || diff < best.diff) best = { diff, views: s.views };
    }
    if (best && best.diff <= tolerance) aged.push(best.views);
  }
  return aged.length >= 3 ? aged : latest;
}

export interface Outlier {
  videoId: string;
  channelId: string;
  channelTitle: string;
  title: string;
  views: number;
  subs: number;
  ratio: number;
  speed: number;
  isShort: boolean;
  publishedAt: string;
}

export function currentOutliers(minRatio: number, now = new Date()): Outlier[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT v.id, v.channel_id, v.title, v.published_at, COALESCE(v.is_short, 0) is_short,
              COALESCE(c.subs, 0) subs, c.avg_views, COALESCE(c.title, '') ctitle
       FROM videos v LEFT JOIN channels c ON c.id = v.channel_id
       WHERE v.gone = 0 AND v.track_until > ?`,
    )
    .all(now.toISOString()) as Array<{
    id: string; channel_id: string; title: string; published_at: string; is_short: number;
    subs: number; avg_views: number | null; ctitle: string;
  }>;
  const lastTwo = db.prepare(`SELECT at, views FROM snapshots WHERE video_id = ? ORDER BY at DESC LIMIT 2`);

  const out: Outlier[] = [];
  for (const r of rows) {
    const snaps = lastTwo.all(r.id) as Array<{ at: string; views: number }>;
    if (!snaps.length) continue;
    const views = snaps[0].views;
    const age = (now.getTime() - new Date(r.published_at).getTime()) / 3600_000;
    let ratio = outlierRatio(views, baselineFor(r.id, age));
    if (ratio === null && r.avg_views) ratio = views / r.avg_views;
    if (ratio === null || ratio < minRatio) continue;
    out.push({
      videoId: r.id,
      channelId: r.channel_id,
      channelTitle: r.ctitle,
      title: r.title,
      views,
      subs: r.subs,
      ratio,
      speed: snaps.length > 1 ? viewSpeed(snaps[1], snaps[0]) : 0,
      isShort: r.is_short === 1,
      publishedAt: r.published_at,
    });
  }
  return out.sort((a, b) => Number(a.isShort) - Number(b.isShort) || b.ratio - a.ratio);
}
