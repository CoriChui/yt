import type { ChildProcess } from 'node:child_process';
import { config, loadApiKey } from '../config.js';
import { BudgetExceededError, QuotaExceededError, SEARCH_RESERVE, UNIT_COST, YtHttpError, projectUnitsToday, ytGet, type YtMethod } from './api.js';

/**
 * Answers the YouTube Data API calls of a child process (the outlier finder) over its IPC channel. The child never
 * holds a key and never counts quota: each call goes through ytGet, so it is checked against ytDailyBudget and written
 * to quota_log like any other. Search costs 100 units and stays on yt-dlp, so it is refused unless the broker was
 * started for a hand run (`just api-broker`, allowSearch), where it is the fallback for a search yt-dlp was refused.
 * ytGet keeps SEARCH_RESERVE units back, so a search can never spend the day's last cheap calls. A `reserve` keeps that many
 * more units back (the sweep keeps the largest day the rest of the scout spent lately), so a long run cannot leave the next
 * gather without budget.
 */

const ALLOWED: ReadonlySet<string> = new Set(['channels', 'playlistItems', 'videos']);

export type KeyLookup = () => string;

/** True when a key is set, from YOUTUBE_API_KEY or else the channel's Keychain item. The key stays in memory and is never printed. */
export function ensureKey(lookup?: KeyLookup): boolean {
  if (config.ytKey) return true;
  return loadApiKey(config, lookup ? () => lookup() : undefined);
}

interface Request {
  type?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

export type Why = 'nokey' | 'budget' | 'quota' | 'http' | 'network' | 'refused';
type Reply =
  | { type: 'yt-api-reply'; id: number; ok: true; data: unknown }
  | { type: 'yt-api-reply'; id: number; ok: false; reason: Why; message: string };

/** What a run's calls came to: every answer, and the refusals by reason. */
export interface ApiStats {
  calls: number;
  refused: Partial<Record<Why, number>>;
}

export interface AnswerOptions {
  allowSearch?: boolean;
  /** Units kept back on top of SEARCH_RESERVE: a call that would reach into them is answered `budget`. */
  reserve?: number;
  stats?: ApiStats;
  /** Tags each call's quota_log row (the sweep sets 'sweep'). */
  source?: string;
}

export async function answer(m: Request, lookup?: KeyLookup, opts: AnswerOptions = {}): Promise<Reply> {
  const r = await reply(m, lookup, opts);
  if (opts.stats) {
    opts.stats.calls++;
    if (!r.ok) opts.stats.refused[r.reason] = (opts.stats.refused[r.reason] ?? 0) + 1;
  }
  return r;
}

async function reply(m: Request, lookup: KeyLookup | undefined, opts: AnswerOptions): Promise<Reply> {
  const id = typeof m.id === 'number' ? m.id : 0;
  const no = (reason: Why, message: string): Reply => ({ type: 'yt-api-reply', id, ok: false, reason, message });
  const allowed = typeof m.method === 'string' && (ALLOWED.has(m.method) || (opts.allowSearch === true && m.method === 'search'));
  if (typeof m.method !== 'string' || !allowed) return no('refused', `the finder may not call ${String(m.method)}`);
  const params = m.params && typeof m.params === 'object' ? (m.params as Record<string, string | number>) : {};
  const method = m.method as YtMethod;
  if (opts.reserve !== undefined && projectUnitsToday(new Date()) + UNIT_COST[method] > config.ytDailyBudget - SEARCH_RESERVE - opts.reserve) {
    return no('budget', `${opts.reserve} units of the daily YouTube budget are kept back for idea-gather`);
  }
  if (!ensureKey(lookup)) return no('nokey', 'no YouTube API key');
  try {
    return { type: 'yt-api-reply', id, ok: true, data: await ytGet(method, params, { source: opts.source }) };
  } catch (e) {
    if (e instanceof BudgetExceededError) return no('budget', e.message);
    if (e instanceof QuotaExceededError) return no('quota', e.message);
    if (e instanceof YtHttpError) return no('http', e.message);
    return no('network', e instanceof Error ? e.message : 'the YouTube call failed');
  }
}

/** Starts answering the child's calls. The child must have been spawned with an 'ipc' stdio entry. */
export function serveApi(child: ChildProcess, lookup?: KeyLookup, opts: AnswerOptions = {}): void {
  child.on('message', (m) => {
    const req = m as Request;
    if (!req || req.type !== 'yt-api') return;
    void answer(req, lookup, opts).then((r) => {
      if (child.connected) child.send(r);
    });
  });
}

/**
 * Answers the calls of the parent process over this process's own IPC channel (`just api-broker`, started by a hand run
 * of `yt outliers`). Says `yt-api-ready` once it listens, and resolves when the parent lets go. Needs an IPC channel.
 */
export function serveParent(lookup?: KeyLookup): Promise<void> {
  if (typeof process.send !== 'function') throw new Error('api-broker needs an IPC channel: it is started by `yt outliers`, not by hand');
  return new Promise((done) => {
    process.on('message', (m) => {
      const req = m as Request;
      if (!req || req.type !== 'yt-api') return;
      void answer(req, lookup, { allowSearch: true }).then((r) => {
        if (process.connected) process.send?.(r);
      });
    });
    process.on('disconnect', done);
    process.send?.({ type: 'yt-api-ready' });
  });
}
