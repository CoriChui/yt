import { loadSources, type Sources, type WikipediaConfig } from '../config.js';
import { setState } from '../db.js';
import { saveAll, UA, type Signal } from './types.js';

/** The state key holding the last pass: pages asked, pages that jumped, pages that failed. The pack header reads it. */
export const WIKI_STATE = 'wikipedia_status';

const API = 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article';
const DAY = 86400_000;
/** A series whose newest day is more than this many days behind now is stale (the API is normally one day behind). */
const MAX_AGE_DAYS = 2;
/** Fewer baseline days than this is too little to say what "usual" is. */
const MIN_BASELINE = 7;
/** Pause between pages. 200 ms got 429s after about 10 calls in a live test; 1 s a page ran 12 in a row clean. */
const PAUSE_MS = 1000;

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');

/** Daily human views (all platforms, no bots) for the baseline days plus the newest one, ending yesterday UTC. */
export function pageViewsUrl(project: string, article: string, baselineDays: number, now: Date): string {
  const end = new Date(now.getTime() - DAY);
  const start = new Date(end.getTime() - baselineDays * DAY);
  return `${API}/${project}/all-access/user/${article}/daily/${ymd(start)}/${ymd(end)}`;
}

export interface Jump { latest: number; mean: number; sd: number; ratio: number; z: number; flagged: boolean }

/**
 * Compares the newest day with the days before it. The spread is never smaller than sqrt(mean), the noise a count
 * has by chance alone, so a very flat page does not flag on a small bump.
 */
export function jump(views: number[], cfg: Pick<WikipediaConfig, 'minViews' | 'minRatio' | 'minZ'>): Jump | null {
  const base = views.slice(0, -1);
  if (base.length < MIN_BASELINE) return null;
  const latest = views[views.length - 1];
  const mean = base.reduce((t, v) => t + v, 0) / base.length;
  const sd = Math.sqrt(base.reduce((t, v) => t + (v - mean) ** 2, 0) / base.length);
  const ratio = mean > 0 ? latest / mean : latest > 0 ? Infinity : 0;
  const z = (latest - mean) / Math.max(sd, Math.sqrt(mean), 1);
  return { latest, mean, sd, ratio, z, flagged: latest >= cfg.minViews && ratio >= cfg.minRatio && z >= cfg.minZ };
}

interface Item { timestamp: string; views: number }

/** The items, or null when the call failed, the page has no data (404) or the series is stale. */
async function fetchSeries(url: string, now: Date, retryMs: number): Promise<Item[] | null> {
  try {
    const get = () => fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    let res = await get();
    if (res.status === 429) {
      // rate limited: wait as long as the server says (at most 30s) and try once more
      const asked = Number(res.headers.get('retry-after'));
      await new Promise((r) => setTimeout(r, retryMs > 0 ? Math.min(Number.isFinite(asked) && asked > 0 ? asked * 1000 : retryMs, 30_000) : 0));
      res = await get();
    }
    if (!res.ok) return null;
    const items = ((await res.json()) as { items?: Item[] }).items ?? [];
    if (!items.length) return null;
    const t = items[items.length - 1].timestamp;
    const newest = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8));
    return now.getTime() - newest > (MAX_AGE_DAYS + 1) * DAY ? null : items;
  } catch {
    return null;
  }
}

/**
 * Daily views for the configured pages. A page whose newest day jumped against its own recent average becomes a
 * signal (score = that day's views). Pages are read one after another with a short pause; a page that fails or has
 * no data is counted, never guessed. Throws only when every page failed.
 */
export async function collectWikipedia(
  sources: Sources = loadSources(),
  now = new Date(),
  opts: { delayMs?: number; retryMs?: number } = {},
): Promise<Signal[]> {
  const cfg = sources.wikipedia;
  if (!cfg || cfg.pages.length === 0) return [];
  const delay = opts.delayMs ?? PAUSE_MS;
  const retryMs = opts.retryMs ?? delay * 5;
  const host = cfg.project.replace(/^(\w+)\.wikipedia$/, '$1.wikipedia.org');
  const out: Signal[] = [];
  let failed = 0;
  for (const [i, page] of cfg.pages.entries()) {
    if (i > 0 && delay > 0) await new Promise((r) => setTimeout(r, delay));
    const items = await fetchSeries(pageViewsUrl(cfg.project, page, cfg.baselineDays, now), now, retryMs);
    const j = items ? jump(items.map((x) => x.views), cfg) : null;
    if (!j) { failed++; continue; }
    if (!j.flagged) continue;
    out.push({ id: `wikipedia:${page}`, source: 'wikipedia', url: `https://${host}/wiki/${page}`, title: page.replace(/_/g, ' '), score: j.latest });
  }
  setState(WIKI_STATE, JSON.stringify({ pages: cfg.pages.length, flagged: out.length, failed }));
  if (failed === cfg.pages.length) throw new Error(`Wikipedia: all ${failed} page requests failed`);
  return saveAll(out, now);
}
