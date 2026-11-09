import { config } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { AuthExpiredError, keychainStore, refreshAccess, type TokenStore } from './oauth.js';
import { parseIsoDuration } from './outliers.js';

/**
 * The channel's private numbers: per-video stats, retention curves and traffic sources from the YouTube Analytics
 * API, and impressions with click rate from the Reporting API's `channel_reach_basic_a1` reports.
 */

const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const REPORTING = 'https://youtubereporting.googleapis.com/v1';
const DATA = 'https://www.googleapis.com/youtube/v3';
export const REACH_REPORT = 'channel_reach_basic_a1';
/** Retention and traffic take one call per video; the newest this many get them. */
const DETAIL_VIDEOS = 10;

export class GoogleHttpError extends Error {
  constructor(path: string, public status: number, detail = '') {
    super(`Google ${path} failed with HTTP ${status}${detail ? `: ${detail}` : ''}`);
  }
}

async function gfetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error(`Google request failed (network or timeout): ${new URL(url).pathname}`);
  }
  if (res.status === 401) throw new AuthExpiredError('was rejected');
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GoogleHttpError(new URL(url).pathname, res.status, body?.error?.message ?? '');
  }
  return res;
}

type Row = Record<string, string | number>;

/** One Analytics API report for the signed-in channel, rows keyed by column name. */
async function query(token: string, params: Record<string, string>): Promise<Row[]> {
  const q = new URLSearchParams({ ids: 'channel==MINE', ...params });
  const body = (await (await gfetch(`${ANALYTICS}?${q}`, token)).json()) as {
    columnHeaders?: Array<{ name: string }>; rows?: Array<Array<string | number>>;
  };
  const names = (body.columnHeaders ?? []).map((h) => h.name);
  return (body.rows ?? []).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i]])));
}

/** A CSV text with a header row, as the Reporting API delivers it. */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [head, ...data] = rows.filter((r) => r.some((f) => f !== ''));
  return head ? data.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) : [];
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function syncVideoStats(token: string, start: string, end: string, now: Date): Promise<void> {
  const rows = await query(token, {
    startDate: start, endDate: end, dimensions: 'video', sort: '-views', maxResults: '200',
    metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost',
  });
  const upsert = getDb().prepare(
    `INSERT INTO own_analytics (video_id, views, minutes, avg_view_s, avg_pct, subs_gained, subs_lost, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(video_id) DO UPDATE SET views = excluded.views, minutes = excluded.minutes, avg_view_s = excluded.avg_view_s,
       avg_pct = excluded.avg_pct, subs_gained = excluded.subs_gained, subs_lost = excluded.subs_lost, updated_at = excluded.updated_at`,
  );
  for (const r of rows) {
    upsert.run(String(r.video), num(r.views), num(r.estimatedMinutesWatched), num(r.averageViewDuration), num(r.averageViewPercentage),
      num(r.subscribersGained), num(r.subscribersLost), now.toISOString());
  }
}

/** One video's retention curve and traffic sources between two days. */
async function fetchVideoDetail(token: string, id: string, start: string, end: string): Promise<{ curve: Row[]; traffic: Row[] }> {
  const curve = await query(token, {
    startDate: start, endDate: end, dimensions: 'elapsedVideoTimeRatio', filters: `video==${id}`,
    metrics: 'audienceWatchRatio,relativeRetentionPerformance',
  });
  const traffic = await query(token, {
    startDate: start, endDate: end, dimensions: 'insightTrafficSourceType', filters: `video==${id}`,
    metrics: 'views,estimatedMinutesWatched',
  });
  return { curve, traffic };
}

function storeVideoDetail(id: string, { curve, traffic }: { curve: Row[]; traffic: Row[] }): void {
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM own_retention WHERE video_id = ?').run(id);
    const r = db.prepare('INSERT INTO own_retention (video_id, ratio, watch_ratio, relative) VALUES (?, ?, ?, ?)');
    for (const p of curve) r.run(id, num(p.elapsedVideoTimeRatio), num(p.audienceWatchRatio), num(p.relativeRetentionPerformance));
    db.prepare('DELETE FROM own_traffic WHERE video_id = ?').run(id);
    const t = db.prepare('INSERT INTO own_traffic (video_id, source, views, minutes) VALUES (?, ?, ?, ?)');
    for (const s of traffic) t.run(id, String(s.insightTrafficSourceType), num(s.views), num(s.estimatedMinutesWatched));
  })();
}

async function syncVideoDetail(token: string, id: string, start: string, end: string): Promise<void> {
  storeVideoDetail(id, await fetchVideoDetail(token, id, start, end));
}

/** The id of our reach job, created when it is missing. Cached in state. */
export async function ensureReachJob(token: string): Promise<string> {
  const cached = getState('reach_job_id');
  if (cached) return cached;
  const list = (await (await gfetch(`${REPORTING}/jobs`, token)).json()) as { jobs?: Array<{ id: string; reportTypeId: string }> };
  let id = list.jobs?.find((j) => j.reportTypeId === REACH_REPORT)?.id;
  if (!id) {
    const job = (await (await gfetch(`${REPORTING}/jobs`, token, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reportTypeId: REACH_REPORT, name: 'scout reach' }),
    })).json()) as { id: string };
    id = job.id;
  }
  setState('reach_job_id', id);
  return id;
}

interface ReportRef { id: string; createTime?: string; downloadUrl: string }

async function listReports(token: string, jobId: string): Promise<ReportRef[]> {
  const all: ReportRef[] = [];
  let page = '';
  do {
    const q = page ? `?${new URLSearchParams({ pageToken: page })}` : '';
    const body = (await (await gfetch(`${REPORTING}/jobs/${jobId}/reports${q}`, token)).json()) as {
      reports?: ReportRef[]; nextPageToken?: string;
    };
    all.push(...(body.reports ?? []));
    page = body.nextPageToken ?? '';
  } while (page);
  return all;
}

async function syncReach(token: string, now: Date): Promise<void> {
  const db = getDb();
  let jobId = await ensureReachJob(token);
  let reports: ReportRef[];
  try {
    reports = await listReports(token, jobId);
  } catch (e) {
    // The cached job was deleted or belongs to another sign-in: find or create it again, once.
    if (!(e instanceof GoogleHttpError) || e.status !== 404) throw e;
    setState('reach_job_id', null);
    jobId = await ensureReachJob(token);
    reports = await listReports(token, jobId);
  }
  // When reports cover the same days, the one created later (a backfill) wins: import oldest first.
  reports.sort((x, y) => (x.createTime ?? '').localeCompare(y.createTime ?? ''));
  const seen = db.prepare('SELECT 1 FROM reach_reports WHERE id = ?');
  const upsert = db.prepare(
    `INSERT INTO own_reach (video_id, day, impressions, ctr) VALUES (?, ?, ?, ?)
     ON CONFLICT(video_id, day) DO UPDATE SET impressions = excluded.impressions, ctr = excluded.ctr`,
  );
  for (const r of reports) {
    if (seen.get(r.id)) continue;
    const rows = parseCsv(await (await gfetch(r.downloadUrl, token)).text()).filter((x) => x.video_id);
    // The docs call the click rate a percentage without giving the scale. Decide per file: one value over 1
    // means the file is in percent, so a 0.8% day in it isn't read as 80%.
    const percent = rows.some((x) => num(x.video_thumbnail_impressions_ctr) > 1);
    db.transaction(() => {
      for (const x of rows) {
        const ctr = num(x.video_thumbnail_impressions_ctr);
        upsert.run(x.video_id, x.date, num(x.video_thumbnail_impressions), percent ? ctr / 100 : ctr);
      }
      db.prepare('INSERT INTO reach_reports (id, downloaded_at) VALUES (?, ?)').run(r.id, now.toISOString());
    })();
  }
}

/**
 * Pulls everything for the channel's own videos. Returns 'not connected' (and does nothing) without OAuth
 * settings or a stored sign-in; throws when Google rejects the sign-in, telling the owner to sign in again.
 */
export async function syncOwnAnalytics(now: Date, store: TokenStore = keychainStore()): Promise<'ok' | 'not connected'> {
  try {
    if (!config.googleClientId || !config.googleClientSecret || !store.get()) {
      setState('analytics_status', 'not connected');
      return 'not connected';
    }
    const token = await refreshAccess(store);
    const videos = getDb()
      .prepare('SELECT id, published_at FROM own_videos WHERE published_at IS NOT NULL ORDER BY published_at DESC')
      .all() as Array<{ id: string; published_at: string }>;
    if (videos.length) {
      const start = videos[videos.length - 1].published_at.slice(0, 10);
      const end = day(now);
      await syncVideoStats(token, start, end, now);
      for (const v of videos.slice(0, DETAIL_VIDEOS)) {
        try {
          await syncVideoDetail(token, v.id, start, end);
        } catch (e) {
          if (e instanceof AuthExpiredError) throw e;
          console.warn(`[analytics] ${v.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    await syncReach(token, now);
    setState('analytics_status', 'ok');
    return 'ok';
  } catch (e) {
    setState('analytics_status', e instanceof Error ? e.message : String(e));
    throw e;
  }
}

export interface OwnAnalytics {
  views: number;
  avgPct: number;
  subsGained: number;
  impressions: number;
  /** Impression-weighted click rate as a fraction, null without impressions. */
  ctr: number | null;
  /** Share of viewers still watching at 30 seconds, null without a curve or length. */
  at30: number | null;
  /** Top 3 traffic sources by share of views, names in lower case without the YT_ prefix. */
  traffic: Array<[source: string, share: number]>;
}

/** What the pack shows for one of our videos; null when nothing has been pulled for it. */
export function ownAnalytics(videoId: string): OwnAnalytics | null {
  const db = getDb();
  const a = db.prepare('SELECT views, avg_pct, subs_gained FROM own_analytics WHERE video_id = ?').get(videoId) as
    | { views: number; avg_pct: number; subs_gained: number } | undefined;
  const reach = db.prepare('SELECT SUM(impressions) imp, SUM(impressions * ctr) clicks FROM own_reach WHERE video_id = ?').get(videoId) as
    { imp: number | null; clicks: number | null };
  if (!a && !reach.imp) return null;
  const dur = (db.prepare('SELECT duration_s FROM own_videos WHERE id = ?').get(videoId) as { duration_s: number | null } | undefined)?.duration_s;
  const point = dur
    ? (db.prepare('SELECT watch_ratio FROM own_retention WHERE video_id = ? AND ratio >= ? ORDER BY ratio LIMIT 1').get(videoId, 30 / dur) as
        { watch_ratio: number } | undefined)
    : undefined;
  const traffic = db.prepare('SELECT source, views FROM own_traffic WHERE video_id = ? ORDER BY views DESC').all(videoId) as
    Array<{ source: string; views: number }>;
  const total = traffic.reduce((s, t) => s + t.views, 0);
  return {
    views: a?.views ?? 0,
    avgPct: a?.avg_pct ?? 0,
    subsGained: a?.subs_gained ?? 0,
    impressions: reach.imp ?? 0,
    ctr: reach.imp ? (reach.clicks ?? 0) / reach.imp : null,
    at30: point ? point.watch_ratio : null,
    traffic: total
      ? traffic.slice(0, 3).map((t) => [t.source.replace(/^YT_/, '').toLowerCase().replace(/_/g, ' '), t.views / total])
      : [],
  };
}

export interface VideoDetail {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  fetchedAt: string;
  views: number;
  averageViewDuration: number;
  averageViewPercentage: number;
  /** The share of viewers watching at each point, ratio 0..1 of the video's length. */
  retention: Array<{ ratio: number; watchRatio: number; relative: number }>;
  traffic: Array<{ source: string; views: number; minutes: number }>;
  /** From the reach reports, which arrive about 2 days late. ctr is impression-weighted, null without impressions. */
  reach: { impressions: number; ctr: number | null; days: number; lastDay: string | null; error?: string };
}

/**
 * One named video's numbers, from its publish day to today: length and title (Data API), stats, the retention
 * curve and traffic (Analytics API, also kept in own_retention and own_traffic), and impressions with click rate
 * from the reach reports downloaded so far. A failing reach report is named, not fatal. It reads only, with one
 * exception: syncReach creates the reach reporting job on Google's side (a POST) when none exists yet.
 */
export async function videoDetail(id: string, now: Date, store: TokenStore = keychainStore()): Promise<VideoDetail> {
  if (!config.googleClientId || !config.googleClientSecret || !store.get()) {
    throw new Error('analytics is not connected: run just auth-youtube (yt scout auth-youtube) first');
  }
  const token = await refreshAccess(store);
  const q = new URLSearchParams({ part: 'snippet,contentDetails', id });
  const meta = (await (await gfetch(`${DATA}/videos?${q}`, token)).json()) as {
    items?: Array<{ id: string; snippet?: { title?: string; publishedAt?: string }; contentDetails?: { duration?: string } }>;
  };
  const v = meta.items?.find((x) => x.id === id);
  if (!v?.snippet?.publishedAt) throw new Error(`${id} is not a video on this channel (or it is not public yet)`);
  const start = v.snippet.publishedAt.slice(0, 10);
  const end = day(now);
  const detail = await fetchVideoDetail(token, id, start, end);
  storeVideoDetail(id, detail);
  const [stats] = await query(token, {
    startDate: start, endDate: end, filters: `video==${id}`, metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage',
  });
  let error: string | undefined;
  try {
    await syncReach(token, now);
  } catch (e) {
    if (e instanceof AuthExpiredError) throw e;
    error = e instanceof Error ? e.message : String(e);
  }
  const reach = getDb()
    .prepare('SELECT SUM(impressions) imp, SUM(impressions * ctr) clicks, COUNT(*) days, MAX(day) last FROM own_reach WHERE video_id = ?')
    .get(id) as { imp: number | null; clicks: number | null; days: number; last: string | null };
  return {
    videoId: id,
    title: v.snippet.title ?? '',
    publishedAt: v.snippet.publishedAt,
    durationSec: parseIsoDuration(v.contentDetails?.duration ?? ''),
    fetchedAt: now.toISOString(),
    views: num(stats?.views),
    averageViewDuration: num(stats?.averageViewDuration),
    averageViewPercentage: num(stats?.averageViewPercentage),
    retention: detail.curve.map((p) => ({ ratio: num(p.elapsedVideoTimeRatio), watchRatio: num(p.audienceWatchRatio), relative: num(p.relativeRetentionPerformance) })),
    traffic: detail.traffic.map((t) => ({ source: String(t.insightTrafficSourceType), views: num(t.views), minutes: num(t.estimatedMinutesWatched) })),
    reach: { impressions: reach.imp ?? 0, ctr: reach.imp ? (reach.clicks ?? 0) / reach.imp : null, days: reach.days, lastDay: reach.last, ...(error ? { error } : {}) },
  };
}
