import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importOutliers } from '../session/outliers.js';
import { serveApi, type AnswerOptions } from '../yt/broker.js';
import type { NicheVideo } from './types.js';

/**
 * The fair sample: one run of the foundation's outlier finder with no view floor returns every result with its
 * channel's usual views, so it holds both the winners and the videos that did not break out.
 */

export type FinderRun = (configPath: string, opts?: AnswerOptions) => Promise<void>;

/** The old finder filter (scout/src/session/finder.ts): what gets imported as citable packaging outliers. */
const IMPORT_MIN_VIEWS = 20000;
const IMPORT_TOP = 40;

/**
 * 40 results a search: small-channel videos are a minority of search results, and 20 rarely gave enough of them.
 * `cache` is a folder shared by every idea, so a recheck within 7 days reuses the searches.
 */
export function sampleConfig(queries: string[], out: string, cache?: string): Record<string, unknown> {
  return { queries, out, ...(cache ? { cache } : {}), perQuery: 40, minViews: 0, minDurationSec: 180, top: 1000, thumbs: false };
}

const FINDER = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tools', 'outliers', 'outliers.mjs');

/**
 * Runs the foundation's own finder. Searches go through yt-dlp. Channel baselines and video details use the YouTube
 * Data API, answered here over IPC so every call counts against ytDailyBudget; with no key or no budget the finder
 * falls back to yt-dlp and says which path ran. `opts` go to the broker (a reserve to keep back, stats to count into).
 */
export const runFoundationFinder: FinderRun = (configPath, opts = {}) =>
  new Promise((ok, fail) => {
    const p = spawn(process.execPath, [FINDER, 'search', configPath], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    serveApi(p, undefined, opts);
    p.on('error', (e) => fail(new Error(`outlier finder did not start: ${e.message}`)));
    p.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`outlier finder exited with code ${code}`))));
  });

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function toNicheVideo(row: Record<string, unknown>): NicheVideo | null {
  const id = str(row.id);
  const views = num(row.view_count);
  const median = num(row.channelMedian);
  if (!id || views === null || !median) return null;
  const subs = num(row.followers);
  const d = str(row.upload_date);
  return {
    id, title: str(row.title), channel: str(row.channel), channelId: str(row.channel_id),
    subs: subs && subs > 0 ? subs : null, views, durationS: num(row.duration) ?? 0,
    uploadDate: /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null,
    likes: num(row.like_count), comments: num(row.comment_count), channelMedian: median,
    score: num(row.score) ?? views / median, queries: Array.isArray(row.queries) ? row.queries.map(str).filter(Boolean) : [],
  };
}

export function winnersForImport(rows: unknown[]): unknown[] {
  return rows.filter((r) => (num((r as Record<string, unknown>)?.view_count) ?? 0) >= IMPORT_MIN_VIEWS).slice(0, IMPORT_TOP);
}

/** More undated videos than this share and the demand step has nothing to work from: the sample fails. */
const MAX_UNDATED = 0.5;

/** Why the finder got no dates, from the note it leaves next to its results. */
function undatedCause(file: string): string {
  try {
    const p = JSON.parse(readFileSync(file, 'utf8')) as { reason?: unknown };
    const reason = typeof p.reason === 'string' && p.reason ? p.reason : 'yt-dlp gave no reason';
    const bot = /bot|sign in|429|too many/i.test(reason);
    return `${reason}${bot ? ' (YouTube is limiting this connection; wait and run idea-gather again, cached videos are kept)' : ' (run idea-gather again; cached videos are kept)'}`;
  } catch {
    return 'the finder gave no reason (run idea-gather again)';
  }
}

/** One finder run for all of an idea's searches, in <dir>/finder. */
export async function runSample(
  queries: string[],
  dir: string,
  now: Date,
  run: FinderRun = runFoundationFinder,
  cache?: string,
  source?: string,
): Promise<{ videos: NicheVideo[]; error?: string }> {
  const out = join(dir, 'finder');
  mkdirSync(out, { recursive: true });
  const result = join(out, 'outliers.json');
  rmSync(result, { force: true });
  const cfg = join(out, 'config.json');
  writeFileSync(cfg, `${JSON.stringify(sampleConfig(queries, out, cache), null, 2)}\n`);
  try {
    await run(cfg, source ? { source } : undefined);
    const rows = JSON.parse(readFileSync(result, 'utf8')) as unknown;
    if (!Array.isArray(rows)) throw new Error('the finder wrote no list of videos');
    // the finder writes an empty list when yt-dlp cannot reach YouTube: that is a failure, not an empty niche
    if (!rows.length) throw new Error('the finder found no videos (yt-dlp offline or blocked?)');
    const videos = rows.map((r) => toNicheVideo(r as Record<string, unknown>)).filter((v): v is NicheVideo => v !== null);
    const undated = videos.filter((v) => !v.uploadDate).length;
    if (videos.length && undated / videos.length > MAX_UNDATED) {
      throw new Error(`${undated} of ${videos.length} videos have no upload date: ${undatedCause(join(out, 'detail-problems.json'))}`);
    }
    importOutliers(winnersForImport(rows), 'idea', now);
    return { videos };
  } catch (e) {
    return { videos: [], error: e instanceof Error ? e.message : String(e) };
  }
}
