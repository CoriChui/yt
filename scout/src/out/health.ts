import { config } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { pacificDay } from '../time.js';
import { projectUnitsToday } from '../yt/api.js';

/** One collector result; every collector of one pass shares the pass start time. */
export function recordRun(passAt: Date, collector: string, ok: boolean, error?: string): void {
  getDb()
    .prepare('INSERT INTO runs (at, collector, ok, error) VALUES (?, ?, ?, ?)')
    .run(passAt.toISOString(), collector, ok ? 1 : 0, error ? error.slice(0, 300) : null);
}

interface PassResult {
  at: string;
  ok: number;
  total: number;
  watchlistFailed: boolean;
  errors: string[];
}

function lastPasses(n: number, upTo: Date): PassResult[] {
  const db = getDb();
  const ats = (
    db.prepare('SELECT DISTINCT at FROM runs WHERE at <= ? ORDER BY at DESC LIMIT ?').all(upTo.toISOString(), n) as Array<{
      at: string;
    }>
  ).map((r) => r.at);
  return ats.map((at) => {
    const rows = db.prepare('SELECT collector, ok, error FROM runs WHERE at = ?').all(at) as Array<{
      collector: string;
      ok: number;
      error: string | null;
    }>;
    return {
      at,
      ok: rows.filter((r) => r.ok).length,
      total: rows.length,
      watchlistFailed: rows.some((r) => r.collector === 'watchlist' && !r.ok),
      errors: rows.filter((r) => !r.ok).map((r) => `${r.collector}: ${r.error ?? 'failed'}`),
    };
  });
}

/** A pass fails when the watchlist failed or at least half the collectors failed. */
const failed = (p: PassResult) => p.watchlistFailed || p.ok * 2 <= p.total;

export function healthLine(now: Date): string {
  const [last] = lastPasses(1, now);
  const collectors = last ? `collectors ${last.ok}/${last.total} ok` : 'no pass yet';
  const units = projectUnitsToday(now).toLocaleString('en-US');
  const budget = config.ytDailyBudget.toLocaleString('en-US');
  return `${collectors} · YouTube ${units}/${budget} units`;
}

/** Text for a health message, or null. Each problem alerts once until it clears. */
export function healthAlertText(now: Date): string | null {
  const parts: string[] = [];
  const today = pacificDay(now);
  const quotaOut = getState('yt_quota_exhausted') === today;
  const passes = lastPasses(2, now);
  if (passes[0] && !failed(passes[0])) setState('collect_alerted', null);
  // On a quota-exhausted day the watchlist fails for that known reason; the quota alert covers it.
  if (!quotaOut && passes.length === 2 && passes.every(failed) && !getState('collect_alerted')) {
    setState('collect_alerted', passes[0].at);
    parts.push(`Collection failed two passes in a row.\n${passes[0].errors.join('\n')}`);
  }
  if (quotaOut && getState('quota_alerted') !== today) {
    setState('quota_alerted', today);
    parts.push(
      'YouTube quota is exhausted for today. The key is shared with product-ideas, so either tool may have used it up. It resets at midnight Pacific.',
    );
  }
  return parts.length ? parts.join('\n\n') : null;
}
