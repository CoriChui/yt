import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configFile } from '../channel.js';
import { config, loadSources, type Sources } from '../config.js';
import { getDb } from '../db.js';
import { loadIdeaConfig, type IdeaConfig } from '../idea/config.js';
import { runFoundationFinder, type FinderRun } from '../idea/sample.js';
import { localDateTime, pacificDay } from '../time.js';
import type { ApiStats } from '../yt/broker.js';
import { WINDOWS } from '../../../tools/outliers/lib/windows.mjs';
import { importOutliers } from './outliers.js';
import { joinNetwork } from '../yt/network-store.js';
import { activeSignalSearches } from '../yt/signal-searches-store.js';

/**
 * `yt scout sweep`: the channel's broad sweep searches, each run for this month's and then this week's uploads, keep the
 * videos that did far better than their channel's usual views on channels under the sweep's size cap. They are stored
 * as packaging outliers (citable as `o:<id>`) and as the sweep's own breakouts, which the pack shows first.
 */

export type SweepStatus = 'running' | 'ok' | 'partial' | 'failed';

export interface Sweep {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: SweepStatus;
  reason: string;
  units: number;
  searches: number;
  kept: number;
}

export interface Breakout {
  videoId: string;
  channelId: string;
  title: string;
  channel: string;
  subs: number;
  views: number;
  score: number;
  uploadDate: string;
  queries: string[];
}

type Filters = IdeaConfig['sweep'];
type Window = keyof typeof WINDOWS;
/** One after the other, month first: the week's channels are mostly in the month's results, so it reuses their cache. */
const WINDOW_NAMES: Window[] = ['month', 'week'];

/** A running row older than this was left by a crashed run: it counts as failed and never blocks a new sweep. */
const STALE_RUNNING_MS = 3 * 3600_000;
/**
 * Wall time per search and window, its details included. The windows run one after the other, so every search of both
 * counts. The first real sweep (2026-11-23, 30 searches, cold cache) ran both windows at once and took 8 minutes, so each
 * window took about 16 s a search. Run in turn, the week reuses the month's channel cache and takes less, so this is an
 * upper bound.
 */
export const SECONDS_PER_SEARCH = 16;
/**
 * API units per search and window with a cold cache, for a channel's first sweep (later ones use the last sweep's
 * units). The first real sweep spent 2481 units on 60 searches, about 41 each: its wide searches reach more channels
 * than an idea's narrow ones (27 each in the 16-search cold pass). Both windows then fetched the same channels at once;
 * run in turn the week reuses the month's, so 41 is now an upper bound.
 */
const UNITS_PER_SEARCH = 41;
const DAY_MS = 86400_000;
/** A partial sweep is reused this long; an ok one for the sweep block's reuseDays. */
const PARTIAL_REUSE_DAYS = 1;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isoDate = (d: string): string | null => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null);

/** Merges rows by video id (one video found by several searches or both windows), then keeps the ones inside every filter. */
export function pickBreakouts(rows: unknown[], f: Filters, now: Date): { kept: Breakout[]; dropped: { noDate: number; noSubs: number } } {
  const byId = new Map<string, Record<string, unknown>>();
  for (const raw of rows) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const id = str(r.id);
    if (!id) continue;
    const queries = Array.isArray(r.queries) ? r.queries.map(str).filter(Boolean) : [];
    const old = byId.get(id);
    if (!old) byId.set(id, { ...r, queries });
    else old.queries = [...new Set([...(old.queries as string[]), ...queries])];
  }
  const kept: Breakout[] = [];
  const dropped = { noDate: 0, noSubs: 0 };
  for (const r of byId.values()) {
    const uploadDate = isoDate(str(r.upload_date));
    const subs = num(r.followers);
    if (!uploadDate) {
      dropped.noDate++;
      continue;
    }
    if (!subs) {
      dropped.noSubs++;
      continue;
    }
    const views = num(r.view_count) ?? 0;
    const score = num(r.score) ?? 0;
    const age = (now.getTime() - Date.parse(`${uploadDate}T00:00:00Z`)) / DAY_MS;
    if (age > f.maxAgeDays || subs < f.minSubs || subs > f.maxSubs || score < f.minScore || views < f.minViews) continue;
    kept.push({ videoId: str(r.id), channelId: str(r.channel_id), title: str(r.title), channel: str(r.channel), subs, views, score, uploadDate, queries: r.queries as string[] });
  }
  return { kept: kept.sort((a, b) => b.score - a.score || b.views - a.views), dropped };
}

interface SweepRow {
  id: number; started_at: string; finished_at: string | null; status: SweepStatus; reason: string | null;
  units: number | null; searches: number | null; kept: number | null;
}

const toSweep = (r: SweepRow, now: Date): Sweep => {
  const stale = r.status === 'running' && now.getTime() - Date.parse(r.started_at) > STALE_RUNNING_MS;
  return {
    id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, status: stale ? 'failed' : r.status,
    reason: stale ? 'did not finish' : (r.reason ?? ''), units: r.units ?? 0, searches: r.searches ?? 0, kept: r.kept ?? 0,
  };
};

/** With nothing else logged: a cold idea-gather of 16 searches (docs/how-to/find-outlier-videos.md). */
const RESERVE_FLOOR = 430;

/**
 * Units the sweep leaves for one idea-gather: the most any single gather run spent in the last 30 Pacific days, and never
 * less than one cold gather. Each gather tags its calls 'gather:<run id>' in quota_log; untagged rows do not count.
 */
export function sweepReserve(now = new Date()): number {
  const since = pacificDay(new Date(now.getTime() - 29 * DAY_MS));
  const r = getDb().prepare(
    `SELECT COALESCE(MAX(u), 0) AS u FROM (SELECT SUM(units) AS u FROM quota_log
     WHERE pacific_day >= ? AND source LIKE 'gather:%' GROUP BY source)`,
  ).get(since) as { u: number };
  return Math.max(RESERVE_FLOOR, r.u);
}

/** Units this sweep's own calls spent: its tagged quota_log rows since it started. */
function sweepUnits(sinceIso: string): number {
  const r = getDb().prepare(`SELECT COALESCE(SUM(units), 0) AS u FROM quota_log WHERE source = 'sweep' AND at >= ?`).get(sinceIso) as { u: number };
  return r.u;
}

/** The newest running sweep younger than 3 hours, if any: it blocks a new one. */
function runningSweep(now: Date): Sweep | null {
  const r = getDb().prepare(`SELECT * FROM sweeps WHERE status = 'running' ORDER BY id DESC LIMIT 1`).get() as SweepRow | undefined;
  const s = r ? toSweep(r, now) : null;
  return s?.status === 'running' ? s : null;
}

const runningError = (s: Sweep) =>
  new Error(`a sweep is running since ${localDateTime(new Date(s.startedAt), config.tz)}; wait for it to exit (one that started over 3 h ago counts as failed)`);

/** The newest sweep. A running row older than 3 hours is reported as failed ("did not finish"). */
export function latestSweep(now: Date): Sweep | null {
  const r = getDb().prepare('SELECT * FROM sweeps ORDER BY id DESC LIMIT 1').get() as SweepRow | undefined;
  return r ? toSweep(r, now) : null;
}

/** The newest sweep's breakouts if it finished (ok or partial) in the last maxAgeDays, the window the pack shows; else none. */
export function recentBreakouts(now: Date, maxAgeDays: number): Breakout[] {
  const s = latestSweep(now);
  if (!s || (s.status !== 'ok' && s.status !== 'partial')) return [];
  return now.getTime() - Date.parse(s.startedAt) > maxAgeDays * DAY_MS ? [] : sweepBreakouts(s.id);
}

/** One sweep's breakouts, best score first. */
export function sweepBreakouts(id: number): Breakout[] {
  const rows = getDb().prepare('SELECT * FROM sweep_breakouts WHERE sweep_id = ? ORDER BY score DESC, views DESC').all(id) as Array<{
    video_id: string; title: string; channel: string; subs: number; views: number; score: number; upload_date: string; queries: string; channel_id: string | null;
  }>;
  return rows.map((r) => ({
    videoId: r.video_id, channelId: r.channel_id ?? '', title: r.title, channel: r.channel, subs: r.subs, views: r.views, score: r.score,
    uploadDate: r.upload_date, queries: JSON.parse(r.queries) as string[],
  }));
}

const ageText = (ms: number): string => {
  const h = Math.floor(ms / 3600_000);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`;
};

/**
 * Each window's own finder config: recent uploads only, every hit kept so the filters here decide. `freshSince` (--fresh)
 * makes the finder fetch searches and video details again that were cached before it; channel listings keep their cache.
 */
export function sweepConfig(queries: string[], window: Window, out: string, cache: string, f: Filters, freshSince?: string): Record<string, unknown> {
  return {
    queries, out, cache, window, perQuery: 40, minViews: f.minViews, minDurationSec: 180, maxFollowers: f.maxSubs, top: 1000,
    thumbs: false, baselineExcludesHit: true, stopAtBudget: true, ...(freshSince ? { freshSince } : {}),
  };
}

interface WindowResult {
  window: Window;
  rows: unknown[];
  error?: string;
  problems?: { failed: number; reason: string };
  searchProblems?: { failed: number; reason: string };
  budgetStop?: { hitsDropped: number; detailsSkipped: number };
}

/** A finder note left next to its results (detail-problems.json, search-problems.json), or undefined when none. */
function readNote(file: string): { failed: number; reason: string } | undefined {
  if (!existsSync(file)) return undefined;
  const p = JSON.parse(readFileSync(file, 'utf8')) as { failed?: unknown; reason?: unknown };
  return { failed: num(p.failed) ?? 0, reason: str(p.reason) || 'no reason given' };
}

async function runWindow(window: Window, queries: string[], cfg: IdeaConfig, run: FinderRun, stats: ApiStats, reserve: number, freshSince?: string): Promise<WindowResult> {
  const out = join(cfg.reportsDir, '.sweep', window);
  mkdirSync(out, { recursive: true });
  const result = join(out, 'outliers.json');
  const problemsFile = join(out, 'detail-problems.json');
  const searchFile = join(out, 'search-problems.json');
  // a failed run must not count what an earlier run left behind
  const stopFile = join(out, 'budget-stop.json');
  for (const f of [result, problemsFile, searchFile, stopFile]) rmSync(f, { force: true });
  const file = join(out, 'config.json');
  writeFileSync(file, `${JSON.stringify(sweepConfig(queries, window, out, join(cfg.reportsDir, '.finder-cache'), cfg.sweep, freshSince), null, 2)}\n`);
  try {
    await run(file, { reserve, stats, source: 'sweep' });
    const rows = JSON.parse(readFileSync(result, 'utf8')) as unknown;
    if (!Array.isArray(rows)) throw new Error('the finder wrote no list of videos');
    let budgetStop: WindowResult['budgetStop'];
    if (existsSync(stopFile)) {
      const b = JSON.parse(readFileSync(stopFile, 'utf8')) as { hitsDropped?: unknown; detailsSkipped?: unknown };
      budgetStop = { hitsDropped: num(b.hitsDropped) ?? 0, detailsSkipped: num(b.detailsSkipped) ?? 0 };
    }
    return { window, rows, problems: readNote(problemsFile), searchProblems: readNote(searchFile), budgetStop };
  } catch (e) {
    return { window, rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** Closes the sweep's row; it ends no earlier than it started, so a run given a later `now` still reads in order. */
function finish(id: number, started: Date, searches: number, s: Pick<Sweep, 'status' | 'reason' | 'units' | 'kept'>): Sweep {
  const end = new Date(Math.max(Date.now(), started.getTime())).toISOString();
  getDb().prepare('UPDATE sweeps SET finished_at = ?, status = ?, reason = ?, units = ?, kept = ? WHERE id = ?')
    .run(end, s.status, s.reason, s.units, s.kept, id);
  return { id, startedAt: started.toISOString(), finishedAt: end, searches, ...s };
}

export async function runSweep(
  now: Date,
  o: { fresh?: boolean; run?: FinderRun; sources?: Sources; sourcesFile?: string; cfg?: IdeaConfig; log?: (l: string) => void } = {},
): Promise<Sweep> {
  const log = o.log ?? ((l: string) => console.error(l));
  const cfg = o.cfg ?? loadIdeaConfig();
  const f = cfg.sweep;
  // --fresh does not get past a running sweep: two at once would fetch the same channels twice
  const running = runningSweep(now);
  if (running) throw runningError(running);
  const last = latestSweep(now);
  if (!o.fresh && last && (last.status === 'ok' || last.status === 'partial')) {
    const age = now.getTime() - Date.parse(last.startedAt);
    // a partial sweep missed part of YouTube: try again the next day, not a week later
    const reuse = last.status === 'ok' ? f.reuseDays : PARTIAL_REUSE_DAYS;
    if (age < reuse * DAY_MS) {
      log(`sweep from ${last.startedAt.slice(0, 10)}, ${ageText(age)} old, ${last.kept} breakouts; --fresh to sweep again`);
      return last;
    }
  }
  const sourcesFile = o.sourcesFile ?? configFile('sources');
  const sources = o.sources ?? loadSources(sourcesFile);
  if (!sources.sweepQueries.length) throw new Error(`no sweepQueries in ${sourcesFile}`);
  // the searches built from rising signals run with the file's own (src/yt/signal-searches.ts); the file is not edited
  const fixed = new Set(sources.sweepQueries.map((q) => q.toLowerCase().trim()));
  const queries = [...sources.sweepQueries, ...activeSignalSearches(now).map((s) => s.query).filter((q) => !fixed.has(q))];

  const searches = queries.length * WINDOW_NAMES.length;
  const lastUnits = last && last.status !== 'running' && last.units > 0 ? last.units : 0;
  const units = lastUnits || searches * UNITS_PER_SEARCH;
  const minutes = Math.ceil((searches * SECONDS_PER_SEARCH) / 60);
  const reserve = sweepReserve(new Date());
  const extra = queries.length - sources.sweepQueries.length;
  log(`${queries.length} searches${extra ? ` (${extra} from signals)` : ''} x ${WINDOW_NAMES.length} windows, about ${minutes} min and up to ${units} API units; ${reserve} units kept back for idea-gather`);

  // checked again under a write lock, so two sweeps started at the same moment cannot both get a row
  const id = getDb().transaction(() => {
    const other = runningSweep(now);
    if (other) throw runningError(other);
    return Number(
      getDb().prepare(`INSERT INTO sweeps (started_at, status, reason, units, searches, kept) VALUES (?, 'running', '', 0, ?, 0)`)
        .run(now.toISOString(), searches).lastInsertRowid,
    );
  }).immediate();
  // the finder's cache files carry real times, so --fresh counts from the real start
  const freshSince = o.fresh ? new Date().toISOString() : undefined;
  // quota_log is kept in real time; only the sweep's own tagged rows count, so a gather meanwhile is not added in
  const startedIso = new Date().toISOString();
  const spent = () => sweepUnits(startedIso);
  try {
    const stats: ApiStats = { calls: 0, refused: {} };
    const run = o.run ?? runFoundationFinder;
    const results: WindowResult[] = [];
    for (const w of WINDOW_NAMES) results.push(await runWindow(w, queries, cfg, run, stats, reserve, freshSince));
    const rows = results.flatMap((r) => r.rows);
    const { kept, dropped } = pickBreakouts(rows, f, now);

    const ins = getDb().prepare(
      `INSERT INTO sweep_breakouts (sweep_id, video_id, title, channel, subs, views, score, upload_date, queries, channel_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    getDb().transaction(() => {
      for (const b of kept) ins.run(id, b.videoId, b.title, b.channel, b.subs, b.views, b.score, b.uploadDate, JSON.stringify(b.queries), b.channelId || null);
    })();
    // the kept rows only, each with every query that found it, so a pitch's own sweep search backs its o: ref
    const byId = new Map(kept.map((b) => [b.videoId, b]));
    const forImport = new Map<string, Record<string, unknown>>();
    for (const raw of rows) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const b = byId.get(str(r.id));
      if (b && !forImport.has(b.videoId)) forImport.set(b.videoId, { ...r, queries: b.queries });
    }
    importOutliers([...forImport.values()], 'sweep', now);
    // each breakout's channel joins the channel network, which then watches its uploads (no API calls here)
    joinNetwork(kept.map((b) => ({ channelId: b.channelId, videoId: b.videoId, title: b.title })), now, sources.trends?.network);

    const causes: string[] = [];
    for (const r of results) if (r.error) causes.push(`${r.window} search failed: ${r.error}`);
    const failedSearches = results.reduce((a, r) => a + (r.searchProblems?.failed ?? 0), 0);
    if (failedSearches) {
      const why = [...new Set(results.filter((r) => r.searchProblems?.failed).map((r) => r.searchProblems!.reason))].join('; ');
      causes.push(`${failedSearches} of ${searches} searches failed: ${why}`);
    }
    for (const why of ['budget', 'quota', 'refused'] as const) {
      const n = stats.refused[why] ?? 0;
      if (n) causes.push(`${n} API calls refused: ${why}`);
    }
    const stops = results.filter((r) => r.budgetStop);
    if (stops.length) {
      const dropped = stops.reduce((a, r) => a + r.budgetStop!.hitsDropped, 0);
      const noDetails = stops.reduce((a, r) => a + r.budgetStop!.detailsSkipped, 0);
      causes.push(`API budget reached: ${dropped} hits dropped with no baseline, ${noDetails} videos without details (yt-dlp is not used instead)`);
    }
    const problems = results.filter((r) => r.problems?.failed);
    if (problems.length) {
      causes.push(`no details for ${problems.reduce((a, r) => a + r.problems!.failed, 0)} videos: ${problems.map((r) => r.problems!.reason).join('; ')}`);
    }
    if (dropped.noDate || dropped.noSubs) causes.push(`${dropped.noDate} hits had no date, ${dropped.noSubs} no subscriber count`);

    const allFailed = results.every((r) => r.error);
    const nothing = !allFailed && rows.length === 0;
    if (nothing) causes.push('the finder found no videos (yt-dlp offline or blocked?)');
    const status: SweepStatus = allFailed || nothing ? 'failed' : causes.length ? 'partial' : 'ok';
    return finish(id, now, searches, { status, reason: causes.join('; '), units: spent(), kept: kept.length });
  } catch (e) {
    return finish(id, now, searches, { status: 'failed', reason: e instanceof Error ? e.message : String(e), units: spent(), kept: 0 });
  }
}
