import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { config } from '../../src/config.js';
import { ytGet, unitsUsedToday, projectUnitsToday, projectLedger, BudgetExceededError, QuotaExceededError } from '../../src/yt/api.js';
import { ledgerAdd, ledgerUsed } from '../../src/yt/ledger.js';

const KEY = 'test-key-SECRET123';

beforeEach(() => {
  freshDb();
  config.ytKey = KEY;
  config.ytDailyBudget = 5000;
});

describe('ytGet', () => {
  it('logs 1 unit for videos and 100 for search', async () => {
    stubFetch(jsonResponse({ items: [] }), jsonResponse({ items: [] }));
    await ytGet('videos', { id: 'a' });
    await ytGet('search', { q: 'x' });
    expect(unitsUsedToday()).toBe(101);
  });

  it('refuses search when it would cross the budget', async () => {
    config.ytDailyBudget = 700; // 500 of it is reserved for cheap calls
    const f = stubFetch(jsonResponse({}), jsonResponse({}));
    await ytGet('videos', { id: 'a' });
    await ytGet('search', { q: 'x' });
    await expect(ytGet('search', { q: 'y' })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('keeps 500 units in reserve: search stops early, cheap calls still go through', async () => {
    config.ytDailyBudget = 1000;
    const f = stubFetch(...Array.from({ length: 6 }, () => jsonResponse({})));
    for (let i = 0; i < 5; i++) await ytGet('search', { q: String(i) });
    await expect(ytGet('search', { q: 'x' })).rejects.toBeInstanceOf(BudgetExceededError);
    await ytGet('videos', { id: 'a' });
    expect(unitsUsedToday()).toBe(501);
    expect(f).toHaveBeenCalledTimes(6);
  });

  it('quotaExceeded 403 trips the day flag', async () => {
    const f = stubFetch(jsonResponse({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403));
    await expect(ytGet('videos', { id: 'a' })).rejects.toBeInstanceOf(QuotaExceededError);
    await expect(ytGet('videos', { id: 'b' })).rejects.toBeInstanceOf(QuotaExceededError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('key never appears in thrown messages', async () => {
    stubFetch(new Response('boom', { status: 500 }));
    const err = await ytGet('videos', { id: 'a' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).not.toContain(KEY);
  });
});

describe('one count per project', () => {
  it('writes every call to the project ledger as well as quota_log', async () => {
    stubFetch(jsonResponse({}), jsonResponse({}));
    await ytGet('videos', { id: 'a' });
    await ytGet('search', { q: 'x' });
    expect(ledgerUsed(projectLedger())).toBe(101);
    expect(projectUnitsToday()).toBe(101);
  });

  it('units another program spent on the project count against the budget', async () => {
    config.ytDailyBudget = 1000;
    ledgerAdd(projectLedger(), 'videos.update', 980); // yt youtube spent these
    const f = stubFetch(jsonResponse({}), jsonResponse({}));
    await ytGet('videos', { id: 'a' });
    await ytGet('videos', { id: 'b' });
    await expect(ytGet('search', { q: 'x' })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(f).toHaveBeenCalledTimes(2);
    expect(unitsUsedToday()).toBe(2); // the scout's own log still holds only its own calls
    expect(projectUnitsToday()).toBe(982);
  });

  it('refuses a cheap call when the project is at the budget, and sends nothing', async () => {
    config.ytDailyBudget = 10000;
    ledgerAdd(projectLedger(), 'channels.list', 10000);
    const f = stubFetch(jsonResponse({}));
    await expect(ytGet('videos', { id: 'a' })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps the search reserve against the project total', async () => {
    config.ytDailyBudget = 10000;
    ledgerAdd(projectLedger(), 'videos.update', 9401);
    const f = stubFetch(jsonResponse({}));
    await expect(ytGet('search', { q: 'x' })).rejects.toBeInstanceOf(BudgetExceededError); // 9401 + 100 > 9500
    await ytGet('videos', { id: 'a' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('on the day of the change, the scout log alone still counts when the ledger is empty', async () => {
    config.ytDailyBudget = 1000;
    const { getDb } = await import('../../src/db.js');
    const { pacificDay } = await import('../../src/time.js');
    getDb().prepare('INSERT INTO quota_log (at, pacific_day, method, units) VALUES (?, ?, ?, ?)').run(new Date().toISOString(), pacificDay(new Date()), 'search', 900);
    expect(projectUnitsToday()).toBe(900);
    await expect(ytGet('search', { q: 'x' })).rejects.toBeInstanceOf(BudgetExceededError); // 900 + 100 > 1000 - 500
  });
});
