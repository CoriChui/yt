import { activeChannel } from '../channel.js';
import { config } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { secretItems } from '../secrets.js';
import { pacificDay } from '../time.js';
import { ledgerAdd, ledgerDirFor, ledgerUsed } from './ledger.js';

export type YtMethod = 'search' | 'videos' | 'channels' | 'playlistItems' | 'commentThreads';

export const UNIT_COST: Record<YtMethod, number> = {
  search: 100,
  videos: 1,
  channels: 1,
  playlistItems: 1,
  commentThreads: 1,
};

export class BudgetExceededError extends Error {
  constructor(method: YtMethod) {
    super(`YouTube daily budget would be exceeded by ${method}`);
  }
}

export class QuotaExceededError extends Error {
  constructor() {
    super('YouTube quota exhausted for today (units of the whole project are spent)');
  }
}

export class YtHttpError extends Error {
  constructor(method: YtMethod, public status: number) {
    super(`YouTube ${method} failed with HTTP ${status}`);
  }
}

const QUOTA_FLAG = 'yt_quota_exhausted';
/** Units kept back for cheap list calls, so searches can never starve the watchlist. */
export const SEARCH_RESERVE = 500;

/** The folder of this channel's Google Cloud project in the shared quota ledger (named by the channel's API key item). */
export const projectLedger = (): string => ledgerDirFor(secretItems(activeChannel()).key);

/**
 * Units the whole project spent today: the ledger every program on it writes to (this scout and yt youtube). The scout's
 * own quota_log is a floor, so a day that began before the ledger existed is not undercounted.
 */
export function projectUnitsToday(now = new Date()): number {
  return Math.max(ledgerUsed(projectLedger(), now), unitsUsedToday(now));
}

/** This scout's own units today (quota_log). The budget guard uses projectUnitsToday. */
export function unitsUsedToday(now = new Date()): number {
  const row = getDb()
    .prepare(`SELECT COALESCE(SUM(units), 0) AS u FROM quota_log WHERE pacific_day = ?`)
    .get(pacificDay(now)) as { u: number };
  return row.u;
}

/** Adds one call's units to the day's quota log (for a call made outside ytGet, such as the sign-in check). */
export const recordUnits = (method: YtMethod, now = new Date()): void => logUnits(method, now);

function logUnits(method: YtMethod, now: Date, source: string | null = null): void {
  ledgerAdd(projectLedger(), `${method}.list`, UNIT_COST[method], now);
  getDb()
    .prepare(`INSERT INTO quota_log (at, pacific_day, method, units, source) VALUES (?, ?, ?, ?, ?)`)
    .run(now.toISOString(), pacificDay(now), method, UNIT_COST[method], source);
}

/**
 * GET a YouTube Data API v3 resource, with quota accounting and the daily budget guard. `source` tags the call's
 * quota_log row (the sweep's are 'sweep'), so a run can count its own units while others spend at the same time.
 */
export async function ytGet<T>(method: YtMethod, params: Record<string, string | number>, opts: { source?: string } = {}): Promise<T> {
  const now = new Date();
  const today = pacificDay(now);
  if (getState(QUOTA_FLAG) === today) throw new QuotaExceededError();
  const limit = method === 'search' ? config.ytDailyBudget - SEARCH_RESERVE : config.ytDailyBudget;
  if (projectUnitsToday(now) + UNIT_COST[method] > limit) throw new BudgetExceededError(method);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  qs.set('key', config.ytKey);

  let res: Response;
  try {
    res = await fetch(`https://www.googleapis.com/youtube/v3/${method}?${qs}`, {
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error(`YouTube ${method} request failed (network or timeout)`);
  }
  logUnits(method, now, opts.source ?? null);

  if (res.ok) return (await res.json()) as T;

  if (res.status === 403) {
    const body = (await res.json().catch(() => null)) as {
      error?: { errors?: Array<{ reason?: string }> };
    } | null;
    if (body?.error?.errors?.some((e) => e.reason === 'quotaExceeded')) {
      setState(QUOTA_FLAG, today);
      throw new QuotaExceededError();
    }
  }
  throw new YtHttpError(method, res.status);
}

export function isQuotaExhaustedToday(now = new Date()): boolean {
  return getState(QUOTA_FLAG) === pacificDay(now);
}
