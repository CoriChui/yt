import { getDb } from '../db.js';

/** A video from an outlier-finder run, citable in a pitch's packaging as `o:<id>`. */
export interface PackagingOutlier {
  id: string;
  title: string;
  channel: string;
  views: number;
  channelMedian: number;
  score: number;
  uploadDate: string | null;
  queries: string[];
  importedAt: string;
  source: string;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Earlier searches first, then new ones; the same search in another case or spacing counts once. */
function mergeQueries(earlier: string[], added: string[]): string[] {
  const key = (q: string) => q.toLowerCase().replace(/\s+/g, ' ').trim();
  const out = [...earlier];
  for (const q of added) if (!out.some((o) => key(o) === key(q))) out.push(q);
  return out;
}

/**
 * Stores the rows of an outlier finder's `outliers.json` (nes-rebuild `tools/bin/outliers search`) by video
 * id; a later import overwrites the numbers but keeps every search that found the video (the packaging fit
 * check reads them). A row the sweep stored keeps its score, channel median, upload date and source when another
 * run imports it: the sweep scored it against a baseline without the hit, a gather does not. No import replaces a
 * known upload date with none. Returns how many rows were stored.
 */
export function importOutliers(input: unknown, source: string, now: Date): number {
  if (!Array.isArray(input)) throw new Error('outliers file must be a JSON array');
  const upsert = getDb().prepare(
    `INSERT INTO packaging_outliers (id, title, channel, views, channel_median, score, upload_date, queries, imported_at, source)
     VALUES (@id, @title, @channel, @views, @median, @score, @date, @queries, @at, @source)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, channel = excluded.channel, views = excluded.views,
       channel_median = excluded.channel_median, score = excluded.score, upload_date = excluded.upload_date,
       queries = excluded.queries, imported_at = excluded.imported_at, source = excluded.source`,
  );
  const prior = getDb().prepare('SELECT queries, source, score, channel_median, upload_date FROM packaging_outliers WHERE id = ?');
  let n = 0;
  for (const raw of input) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const id = str(r.id).trim();
    if (!id) continue;
    const d = str(r.upload_date);
    const old = prior.get(id) as
      | { queries: string | null; source: string | null; score: number; channel_median: number; upload_date: string | null }
      | undefined;
    const added = Array.isArray(r.queries) ? r.queries.map(str).filter(Boolean) : [];
    const date = /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null;
    const keepSweep = old?.source === 'sweep' && source !== 'sweep';
    upsert.run({
      id, title: str(r.title), channel: str(r.channel), views: num(r.view_count),
      median: keepSweep ? old.channel_median : num(r.channelMedian), score: keepSweep ? old.score : num(r.score),
      date: keepSweep ? (old.upload_date ?? date) : (date ?? old?.upload_date ?? null),
      queries: JSON.stringify(mergeQueries(old?.queries ? (JSON.parse(old.queries) as string[]) : [], added)),
      at: now.toISOString(), source: keepSweep ? 'sweep' : source,
    });
    n++;
  }
  return n;
}

interface Row {
  id: string; title: string; channel: string; views: number; channel_median: number; score: number;
  upload_date: string | null; queries: string | null; imported_at: string; source: string;
}

const toOutlier = (r: Row): PackagingOutlier => ({
  id: r.id, title: r.title, channel: r.channel, views: r.views, channelMedian: r.channel_median, score: r.score,
  uploadDate: r.upload_date, queries: r.queries ? (JSON.parse(r.queries) as string[]) : [], importedAt: r.imported_at,
  source: r.source,
});

/**
 * Imported outliers, best score first. With `maxAgeDays`, a video with no upload date or an older one is left out
 * (the pack hides old hits; `packagingOutlier` still resolves any stored row, so old `o:` refs keep working).
 */
export function packagingOutliers(limit: number, o: { now?: Date; maxAgeDays?: number } = {}): PackagingOutlier[] {
  if (o.maxAgeDays === undefined) {
    return (getDb().prepare('SELECT * FROM packaging_outliers ORDER BY score DESC LIMIT ?').all(limit) as Row[]).map(toOutlier);
  }
  const since = new Date((o.now ?? new Date()).getTime() - o.maxAgeDays * 86400_000).toISOString().slice(0, 10);
  return (getDb().prepare('SELECT * FROM packaging_outliers WHERE upload_date >= ? ORDER BY score DESC LIMIT ?').all(since, limit) as Row[])
    .map(toOutlier);
}

export function packagingOutlier(id: string): PackagingOutlier | null {
  const r = getDb().prepare('SELECT * FROM packaging_outliers WHERE id = ?').get(id) as Row | undefined;
  return r ? toOutlier(r) : null;
}
