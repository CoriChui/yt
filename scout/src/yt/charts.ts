import { loadSources, TRENDS_DEFAULTS, type Sources } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { YtHttpError, ytGet } from './api.js';
import { headroom, isStop } from './headroom.js';
import { isShort, outlierRatio, parseIsoDuration, viewsPerDay } from './outliers.js';
import { joinNetwork } from './network-store.js';
import { chunk } from './watchlist.js';

/**
 * YouTube's own most-popular charts, read with no search: `videos.list?chart=mostPopular`, 1 unit per 50 videos. Each chart
 * video is scored against its channel's usual views the way the sweep scores a hit: the hit left out of its own baseline,
 * Shorts dropped, a channel's baseline cached for 14 days. Since July 2025 the chart mixes the Music, Movies and Gaming
 * charts, so it leans to big channels and games; the ratio keeps a big channel's ordinary video from reading as an outlier.
 */

export const CHARTS_STATE = 'charts_status';
const LAST_RUN = 'last_charts';
const BASELINE_DAYS = 14;
const KEEP_DAYS = 3;
const DAY = 86400_000;
/** Units a new channel's baseline costs at most: its uploads list, plus its share of the details and channel batches. */
const BASELINE_UNITS = 3;

interface YtVideo {
  id: string;
  snippet?: { title?: string; publishedAt?: string; channelId?: string; channelTitle?: string };
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string };
}
interface YtChannel {
  id: string;
  statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
}
interface YtPlaylistItem { contentDetails?: { videoId?: string } }

export interface ChartStatus {
  at: string;
  /** Charts that answered, as `US/20` (region/category; category 0 is the chart with no category). */
  answered: string[];
  notes: string[];
  videos: number;
  outliers: number;
  baselines: number;
  units: number;
}

interface Hit {
  id: string; channelId: string; channelTitle: string; title: string; publishedAt: string; views: number; durationS: number;
  charts: Array<{ region: string; category: string; rank: number }>;
}

/** Fetches the chart pages. A chart YouTube does not have (400, `videoChartNotFound`) becomes a note. */
async function readCharts(sources: Sources, notes: string[], answered: string[]): Promise<Map<string, Hit>> {
  const cfg = sources.trends?.charts ?? TRENDS_DEFAULTS.charts;
  const hits = new Map<string, Hit>();
  for (const region of cfg.regions) {
    for (const category of cfg.categories) {
      const label = `${region}/${category}`;
      let items: YtVideo[];
      try {
        const params: Record<string, string | number> = {
          part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: region, maxResults: 50,
        };
        if (category) params.videoCategoryId = category;
        items = (await ytGet<{ items?: YtVideo[] }>('videos', params, { source: 'charts' })).items ?? [];
      } catch (e) {
        if (e instanceof YtHttpError && e.status === 400) {
          notes.push(`chart ${label} not available (400)`);
          continue;
        }
        if (isStop(e)) {
          notes.push(`chart ${label} and the rest skipped: ${e instanceof Error ? e.message : String(e)}`);
          return hits;
        }
        throw e;
      }
      answered.push(label);
      items.forEach((v, i) => {
        const channelId = v.snippet?.channelId;
        if (!channelId || !v.snippet?.publishedAt) return;
        const hit = hits.get(v.id) ?? {
          id: v.id, channelId, channelTitle: v.snippet.channelTitle ?? '', title: v.snippet.title ?? '', publishedAt: v.snippet.publishedAt,
          views: Number(v.statistics?.viewCount ?? 0), durationS: parseIsoDuration(v.contentDetails?.duration ?? ''), charts: [],
        };
        hit.charts.push({ region, category: String(category), rank: i + 1 });
        hits.set(v.id, hit);
      });
    }
  }
  return hits;
}

/** One channel's last 20 uploads that are not Shorts, stored with its subscribers and lifetime average views. */
async function fetchBaselines(channelIds: string[], now: Date, notes: string[]): Promise<number> {
  const db = getDb();
  const save = db.prepare(
    `INSERT OR REPLACE INTO channel_baselines (channel_id, subs, avg_views, videos, fetched_at) VALUES (?, ?, ?, ?, ?)`,
  );
  let done = 0;
  try {
    for (const batch of chunk(channelIds, 50)) {
      const data = await ytGet<{ items?: YtChannel[] }>('channels', { part: 'statistics', id: batch.join(','), maxResults: 50 }, { source: 'charts' });
      const info = new Map((data.items ?? []).map((c) => [c.id, c]));
      for (const id of batch) {
        const c = info.get(id);
        const count = Number(c?.statistics?.videoCount ?? 0);
        const avg = count > 0 ? Math.round(Number(c?.statistics?.viewCount ?? 0) / count) : null;
        let videos: Array<{ id: string; views: number }> = [];
        try {
          // the uploads playlist id is the channel id with UC swapped for UU
          const list = await ytGet<{ items?: YtPlaylistItem[] }>('playlistItems', { part: 'contentDetails', playlistId: `UU${id.slice(2)}`, maxResults: 20 }, { source: 'charts' });
          const ids = (list.items ?? []).map((i) => i.contentDetails?.videoId).filter((x): x is string => !!x);
          if (ids.length) {
            const det = await ytGet<{ items?: YtVideo[] }>('videos', { part: 'contentDetails,statistics', id: ids.join(','), maxResults: 50 }, { source: 'charts' });
            videos = (det.items ?? [])
              .filter((v) => !isShort(parseIsoDuration(v.contentDetails?.duration ?? '')))
              .map((v) => ({ id: v.id, views: Number(v.statistics?.viewCount ?? 0) }));
          }
        } catch (e) {
          if (!(e instanceof YtHttpError)) throw e;
          // a channel with no readable uploads keeps its lifetime average and is not tried again for 14 days
        }
        save.run(id, Number(c?.statistics?.subscriberCount ?? 0), avg, JSON.stringify(videos), now.toISOString());
        done++;
      }
    }
  } catch (e) {
    if (!isStop(e)) throw e;
    notes.push(`baselines stopped after ${done} of ${channelIds.length} channels: ${e instanceof Error ? e.message : String(e)}`);
  }
  return done;
}

/** The hit's views over the channel's usual: other long videos of the channel, else the lifetime average. Null with no baseline. */
export function chartRatio(views: number, videoId: string, baseline: { videos: Array<{ id: string; views: number }>; avg: number | null } | undefined): number | null {
  if (!baseline) return null;
  const r = outlierRatio(views, baseline.videos.filter((v) => v.id !== videoId).map((v) => v.views));
  if (r !== null) return r;
  return baseline.avg ? views / baseline.avg : null;
}

/** Reads the charts, scores their videos, stores them. At most once per `everyHours`; a failed chart is a note, not a failure. */
export async function collectCharts(now = new Date(), sources: Sources = loadSources(), onNote: (n: string) => void = () => {}): Promise<ChartStatus | null> {
  const cfg = sources.trends?.charts ?? TRENDS_DEFAULTS.charts;
  const last = getState(LAST_RUN);
  if (last && now.getTime() - Date.parse(last) < cfg.everyHours * 3600_000) return null;
  const db = getDb();
  const started = new Date().toISOString();
  const notes: string[] = [];
  const answered: string[] = [];
  const hits = await readCharts(sources, notes, answered);

  // channels that need a baseline: none cached in the last 14 days, best chart position first, at most maxBaselines
  const fresh = new Set(
    (db.prepare(`SELECT channel_id FROM channel_baselines WHERE fetched_at >= ?`).all(new Date(now.getTime() - BASELINE_DAYS * DAY).toISOString()) as Array<{ channel_id: string }>).map((r) => r.channel_id),
  );
  const best = new Map<string, number>();
  for (const h of hits.values()) {
    if (isShort(h.durationS) || fresh.has(h.channelId)) continue;
    best.set(h.channelId, Math.min(best.get(h.channelId) ?? Infinity, ...h.charts.map((c) => c.rank)));
  }
  const wanted = [...best.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const room = Math.max(0, Math.floor(headroom(now) / BASELINE_UNITS));
  const take = Math.min(cfg.maxBaselines, room);
  if (wanted.length > take) notes.push(`${wanted.length - take} chart channels left without a baseline this run (${take === room ? 'budget reserve' : `cap of ${cfg.maxBaselines}`})`);
  const baselines = take ? await fetchBaselines(wanted.slice(0, take), now, notes) : 0;

  const base = new Map(
    (db.prepare(`SELECT channel_id, avg_views, videos FROM channel_baselines`).all() as Array<{ channel_id: string; avg_views: number | null; videos: string }>)
      .map((r) => [r.channel_id, { avg: r.avg_views, videos: JSON.parse(r.videos) as Array<{ id: string; views: number }> }]),
  );
  const insert = db.prepare(
    `INSERT OR REPLACE INTO chart_videos (video_id, region, category, rank, channel_id, channel_title, title, published_at, views, duration_s, is_short, ratio, seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let outliers = 0;
  const joining: Array<{ channelId: string; videoId: string; title: string }> = [];
  db.transaction(() => {
    for (const h of hits.values()) {
      const short = isShort(h.durationS);
      const ratio = short ? null : chartRatio(h.views, h.id, base.get(h.channelId));
      if (ratio !== null && ratio >= cfg.minRatio) {
        outliers++;
        joining.push({ channelId: h.channelId, videoId: h.id, title: h.title });
      }
      for (const c of h.charts) {
        insert.run(h.id, c.region, c.category, c.rank, h.channelId, h.channelTitle, h.title, h.publishedAt, h.views, h.durationS, short ? 1 : 0, ratio, now.toISOString());
      }
    }
    db.prepare(`DELETE FROM chart_videos WHERE seen_at < ?`).run(new Date(now.getTime() - KEEP_DAYS * DAY).toISOString());
  })();

  // a chart outlier's channel joins the network, which then watches its uploads
  joinNetwork(joining, now, sources.trends?.network);

  const units = (db.prepare(`SELECT COALESCE(SUM(units), 0) AS u FROM quota_log WHERE source = 'charts' AND at >= ?`).get(started) as { u: number }).u;
  const status: ChartStatus = { at: now.toISOString(), answered, notes, videos: hits.size, outliers, baselines, units };
  setState(CHARTS_STATE, JSON.stringify(status));
  // a run that reached no chart at all is a failure; one that only lost some is a note
  if (!answered.length && notes.length) throw new Error(notes.join('; '));
  setState(LAST_RUN, now.toISOString());
  for (const n of notes) onNote(n);
  return status;
}

export interface ChartRow {
  videoId: string; channelId: string; channelTitle: string; title: string; publishedAt: string; views: number; perDay: number;
  ratio: number | null; isOutlier: boolean; charts: string[];
}

/** The newest chart reading's videos, one row each with every chart it was on, outliers first, then by views per day. */
export function chartRows(now: Date, minRatio = TRENDS_DEFAULTS.charts.minRatio): ChartRow[] {
  const rows = getDb().prepare(
    `SELECT * FROM chart_videos WHERE seen_at = (SELECT MAX(seen_at) FROM chart_videos) AND is_short = 0 ORDER BY rank`,
  ).all() as Array<{ video_id: string; region: string; category: string; rank: number; channel_id: string; channel_title: string; title: string; published_at: string; views: number; ratio: number | null }>;
  const byId = new Map<string, ChartRow>();
  for (const r of rows) {
    const row = byId.get(r.video_id) ?? {
      videoId: r.video_id, channelId: r.channel_id, channelTitle: r.channel_title, title: r.title, publishedAt: r.published_at, views: r.views,
      perDay: viewsPerDay(r.views, r.published_at, now), ratio: r.ratio, isOutlier: r.ratio !== null && r.ratio >= minRatio, charts: [],
    };
    row.charts.push(`${r.region}/${r.category === '0' ? 'all' : r.category} #${r.rank}`);
    byId.set(r.video_id, row);
  }
  return [...byId.values()].sort((a, b) => Number(b.isOutlier) - Number(a.isOutlier) || b.perDay - a.perDay);
}

export function chartStatus(): ChartStatus | null {
  const raw = getState(CHARTS_STATE);
  try {
    return raw ? (JSON.parse(raw) as ChartStatus) : null;
  } catch {
    return null;
  }
}

/** One chart video by id, from the last 3 days of chart readings (best chart position kept), so a `v:<id>` ref to it resolves. */
export function chartVideo(id: string): { videoId: string; channelTitle: string; title: string; views: number; ratio: number | null } | null {
  const r = getDb().prepare(`SELECT video_id, channel_title, title, views, ratio FROM chart_videos WHERE video_id = ? ORDER BY seen_at DESC LIMIT 1`).get(id) as
    | { video_id: string; channel_title: string; title: string; views: number; ratio: number | null } | undefined;
  return r ? { videoId: r.video_id, channelTitle: r.channel_title, title: r.title, views: r.views, ratio: r.ratio } : null;
}
