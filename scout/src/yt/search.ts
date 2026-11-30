import { spawnSync } from 'node:child_process';
import { isBlock, runYtdlp, type Spawn } from '../../../tools/outliers/lib/ytdlp.mjs';
import { WINDOWS } from '../../../tools/outliers/lib/windows.mjs';
import { BudgetExceededError, QuotaExceededError, ytGet } from './api.js';

/**
 * Video search that goes free first, the way tools/outliers does: yt-dlp (one retry with the android_vr client when
 * YouTube refuses it), then search.list (100 units) only when yt-dlp was refused and the day's budget has room. What yt-dlp's
 * flat listing lacks (channel, date, views) is filled with videos.list, 1 unit for 50 videos.
 */

export interface SearchHit {
  id: string;
  title: string;
  channelId: string | null;
  channelTitle: string | null;
  publishedAt: string | null;
  views: number | null;
}

/** YouTube's own "sort by view count, type video" search filters, for an upload date window. Shared with the outlier finder. */
export const WEEK = WINDOWS.week;
export const MONTH = WINDOWS.month;
export type Window = { days: number; sp: string };

export interface SearchOpts {
  max: number;
  /** Only videos uploaded within the window, most viewed first unless `relevance`. Without it the order is YouTube's relevance. */
  window?: Window;
  now?: Date;
  /** With a window: keep YouTube's relevance order instead of most viewed first. */
  relevance?: boolean;
  /** Tags the API calls in quota_log, so a run can count its own units. */
  source?: string;
}

export interface SearchDeps {
  spawn?: Spawn;
  bin?: string;
  log?: (line: string) => void;
}

interface Entry {
  id?: unknown;
  title?: unknown;
  channel_id?: unknown;
  channel?: unknown;
  view_count?: unknown;
  ie_key?: unknown;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function ytdlpHits(q: string, opts: SearchOpts, deps: SearchDeps): { hits: SearchHit[] } | { refused: boolean } {
  const target = opts.window
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${opts.window.sp}`
    : `ytsearch${opts.max}:${q}`;
  const args = ['--flat-playlist', '-J', ...(opts.window ? ['--playlist-end', String(opts.max)] : [])];
  const r = runYtdlp(deps.bin ?? process.env.YT_DLP ?? 'yt-dlp', args, target, {
    spawn: deps.spawn ?? (spawnSync as unknown as Spawn),
    spawnOpts: { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
    log: deps.log ?? ((l) => console.warn(l)),
  });
  if (r.error || r.status !== 0) return { refused: !r.error && isBlock(r.stderr) };
  let list: Entry[] = [];
  try {
    list = (JSON.parse(String(r.stdout)) as { entries?: Entry[] }).entries ?? [];
  } catch {
    return { refused: false };
  }
  const hits: SearchHit[] = [];
  for (const e of list) {
    const id = str(e.id);
    if (!id || (e.ie_key !== undefined && e.ie_key !== 'Youtube')) continue;
    hits.push({ id, title: str(e.title) ?? '', channelId: str(e.channel_id), channelTitle: str(e.channel), publishedAt: null, views: num(e.view_count) });
  }
  return { hits: hits.slice(0, opts.max) };
}

interface VideoItem {
  id: string;
  snippet?: { channelId?: string; channelTitle?: string; title?: string; publishedAt?: string };
  statistics?: { viewCount?: string };
}

/** Fills channel, date and views from videos.list (1 unit per 50). A refusal for budget or quota leaves the hits as they were. */
async function fill(hits: SearchHit[], source?: string): Promise<void> {
  for (let i = 0; i < hits.length; i += 50) {
    const batch = hits.slice(i, i + 50);
    let items: VideoItem[] = [];
    try {
      items = (await ytGet<{ items?: VideoItem[] }>('videos', { part: 'snippet,statistics', id: batch.map((h) => h.id).join(',') }, { source })).items ?? [];
    } catch (e) {
      if (e instanceof BudgetExceededError || e instanceof QuotaExceededError) return;
      throw e;
    }
    const byId = new Map(items.map((v) => [v.id, v]));
    for (const h of batch) {
      const v = byId.get(h.id);
      if (!v) continue;
      h.channelId ??= v.snippet?.channelId ?? null;
      h.channelTitle ??= v.snippet?.channelTitle ?? null;
      h.publishedAt = v.snippet?.publishedAt ?? h.publishedAt;
      if (h.views === null && v.statistics?.viewCount !== undefined) h.views = Number(v.statistics.viewCount);
    }
  }
}

/** The search.list path, kept for a refused yt-dlp. 100 units; ytGet throws BudgetExceededError when the day has no room. */
async function apiHits(q: string, opts: SearchOpts, now: Date): Promise<SearchHit[]> {
  const params: Record<string, string | number> = { part: 'id', type: 'video', maxResults: opts.max, q };
  if (opts.window) {
    params.order = opts.relevance ? 'relevance' : 'viewCount';
    params.publishedAfter = new Date(now.getTime() - opts.window.days * 86400_000).toISOString();
  }
  const data = await ytGet<{ items?: Array<{ id?: { videoId?: string } }> }>('search', params, { source: opts.source });
  return (data.items ?? [])
    .map((i) => i.id?.videoId)
    .filter((id): id is string => Boolean(id))
    .map((id) => ({ id, title: '', channelId: null, channelTitle: null, publishedAt: null, views: null }));
}

export async function searchVideos(q: string, opts: SearchOpts, deps: SearchDeps = {}): Promise<SearchHit[]> {
  const now = opts.now ?? new Date();
  const dlp = ytdlpHits(q, opts, deps);
  let hits: SearchHit[];
  if ('hits' in dlp) hits = dlp.hits;
  else if (dlp.refused) hits = await apiHits(q, opts, now);
  else return [];
  if (!hits.length) return [];
  await fill(hits, opts.source);
  if (opts.window) {
    const from = now.getTime() - opts.window.days * 86400_000;
    hits = hits.filter((h) => h.publishedAt === null || new Date(h.publishedAt).getTime() >= from);
    if (!opts.relevance) hits.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  }
  return hits;
}
