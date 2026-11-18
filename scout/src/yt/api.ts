import { config } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { pacificDay } from '../time.js';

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
    super('YouTube quota exhausted for today (pool shared with product-ideas)');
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

export function unitsUsedToday(now = new Date()): number {
  const row = getDb()
    .prepare(`SELECT COALESCE(SUM(units), 0) AS u FROM quota_log WHERE pacific_day = ?`)
    .get(pacificDay(now)) as { u: number };
  return row.u;
}

/** Adds one call's units to the day's quota log (for a call made outside ytGet, such as the sign-in check). */
export const recordUnits = (method: YtMethod, now = new Date()): void => logUnits(method, now);

function logUnits(method: YtMethod, now: Date): void {
  getDb()
    .prepare(`INSERT INTO quota_log (at, pacific_day, method, units) VALUES (?, ?, ?, ?)`)
    .run(now.toISOString(), pacificDay(now), method, UNIT_COST[method]);
}

/** GET a YouTube Data API v3 resource, with quota accounting and the daily budget guard. */
export async function ytGet<T>(method: YtMethod, params: Record<string, string | number>): Promise<T> {
  const now = new Date();
  const today = pacificDay(now);
  if (getState(QUOTA_FLAG) === today) throw new QuotaExceededError();
  const limit = method === 'search' ? config.ytDailyBudget - SEARCH_RESERVE : config.ytDailyBudget;
  if (unitsUsedToday(now) + UNIT_COST[method] > limit) throw new BudgetExceededError(method);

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
  logUnits(method, now);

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
