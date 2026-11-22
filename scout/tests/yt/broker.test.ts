import { describe, it, expect, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { config } from '../../src/config.js';
import { unitsUsedToday } from '../../src/yt/api.js';
import { answer, ensureKey, serveApi, type ApiStats } from '../../src/yt/broker.js';
import { getDb } from '../../src/db.js';
import { pacificDay } from '../../src/time.js';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KEY = 'test-key-SECRET123';

beforeEach(() => {
  freshDb();
  config.ytKey = KEY;
  config.ytDailyBudget = 5000;
});

describe('the finder API broker', () => {
  it('answers a videos call through ytGet, so it lands in quota_log', async () => {
    const f = stubFetch(jsonResponse({ items: [{ id: 'a' }] }));
    const r = await answer({ id: 7, method: 'videos', params: { part: 'snippet', id: 'a' } });
    expect(r).toEqual({ type: 'yt-api-reply', id: 7, ok: true, data: { items: [{ id: 'a' }] } });
    expect(unitsUsedToday()).toBe(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('counts channels and playlistItems at 1 unit each', async () => {
    stubFetch(jsonResponse({}), jsonResponse({}));
    await answer({ id: 1, method: 'channels', params: { id: 'c' } });
    await answer({ id: 2, method: 'playlistItems', params: { playlistId: 'p' } });
    expect(unitsUsedToday()).toBe(2);
  });

  it('refuses search: it costs 100 units and stays on yt-dlp', async () => {
    const f = stubFetch(jsonResponse({}));
    const r = await answer({ id: 1, method: 'search', params: { q: 'x' } });
    expect(r).toMatchObject({ ok: false, reason: 'refused' });
    expect(f).not.toHaveBeenCalled();
    expect(unitsUsedToday()).toBe(0);
  });

  it('says budget when the day is spent, and makes no call', async () => {
    config.ytDailyBudget = 3;
    stubFetch(jsonResponse({}), jsonResponse({}), jsonResponse({}));
    for (let i = 0; i < 3; i++) await answer({ id: i, method: 'videos', params: { id: 'a' } });
    const f = stubFetch(jsonResponse({}));
    const r = await answer({ id: 9, method: 'videos', params: { id: 'a' } });
    expect(r).toMatchObject({ ok: false, reason: 'budget' });
    expect(f).not.toHaveBeenCalled();
  });

  it('says quota on a quotaExceeded 403 and http on other failures', async () => {
    stubFetch(new Response('boom', { status: 404 }));
    expect(await answer({ id: 1, method: 'playlistItems', params: {} })).toMatchObject({ ok: false, reason: 'http' });
    stubFetch(jsonResponse({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403));
    expect(await answer({ id: 2, method: 'videos', params: {} })).toMatchObject({ ok: false, reason: 'quota' });
  });

  it('reads the key from the Keychain when YOUTUBE_API_KEY is empty, and says nokey when there is none', async () => {
    config.ytKey = '';
    expect(ensureKey(() => 'from-keychain')).toBe(true);
    expect(config.ytKey).toBe('from-keychain');
    config.ytKey = '';
    expect(ensureKey(() => { throw new Error('missing'); })).toBe(false);
    const f = stubFetch(jsonResponse({}));
    const r = await answer({ id: 1, method: 'videos', params: {} }, () => { throw new Error('missing'); });
    expect(r).toMatchObject({ ok: false, reason: 'nokey' });
    expect(f).not.toHaveBeenCalled();
  });

  it('never puts the key in a reply', async () => {
    stubFetch(new Response('boom', { status: 500 }));
    const r = await answer({ id: 1, method: 'videos', params: {} });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('serveApi replies on the child channel', async () => {
    stubFetch(jsonResponse({ items: [] }));
    const sent: unknown[] = [];
    const child = Object.assign(new EventEmitter(), { connected: true, send: (m: unknown) => { sent.push(m); return true; } });
    serveApi(child as unknown as ChildProcess);
    child.emit('message', { type: 'other' });
    child.emit('message', { type: 'yt-api', id: 3, method: 'videos', params: { id: 'a' } });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toEqual([{ type: 'yt-api-reply', id: 3, ok: true, data: { items: [] } }]);
  });
});

describe('the idea-gather reserve', () => {
  const logged = (units: number) =>
    getDb().prepare(`INSERT INTO quota_log (at, pacific_day, method, units) VALUES (?, ?, 'videos', ?)`).run(new Date().toISOString(), pacificDay(new Date()), units);

  it('answer refuses a call that would eat into the reserve', async () => {
    config.ytDailyBudget = 10000;
    logged(9000);
    const f = stubFetch(jsonResponse({ items: [] }));
    const r = await answer({ id: 1, method: 'videos', params: { id: 'a' } }, undefined, { reserve: 600 });
    expect(r).toMatchObject({ ok: false, reason: 'budget', message: expect.stringContaining('kept back for idea-gather') });
    expect(f).not.toHaveBeenCalled();
    expect(await answer({ id: 2, method: 'videos', params: { id: 'a' } }, undefined, { reserve: 0 })).toMatchObject({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('answer counts refusals into stats', async () => {
    config.ytDailyBudget = 10000;
    logged(9000);
    stubFetch(jsonResponse({ items: [] }));
    const stats: ApiStats = { calls: 0, refused: {} };
    await answer({ id: 1, method: 'videos', params: {} }, undefined, { reserve: 600, stats });
    await answer({ id: 2, method: 'videos', params: {} }, undefined, { reserve: 600, stats });
    await answer({ id: 3, method: 'search', params: {} }, undefined, { stats });
    await answer({ id: 4, method: 'videos', params: {} }, undefined, { stats });
    expect(stats).toEqual({ calls: 4, refused: { budget: 2, refused: 1 } });
  });
});

describe('the source tag', () => {
  it('a call answered with a source writes that source into quota_log, and one without writes none', async () => {
    stubFetch(jsonResponse({ items: [] }), jsonResponse({ items: [] }));
    await answer({ id: 1, method: 'videos', params: {} }, undefined, { source: 'sweep' });
    await answer({ id: 2, method: 'channels', params: {} });
    expect(getDb().prepare('SELECT method, source FROM quota_log ORDER BY rowid').all()).toEqual([
      { method: 'videos', source: 'sweep' },
      { method: 'channels', source: null },
    ]);
  });
});

describe('search through the broker (a hand run only)', () => {
  it('is allowed when asked for, and costs 100 units in quota_log', async () => {
    const f = stubFetch(jsonResponse({ items: [] }));
    const r = await answer({ id: 1, method: 'search', params: { q: 'x' } }, undefined, { allowSearch: true });
    expect(r).toMatchObject({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
    expect(unitsUsedToday()).toBe(100);
  });

  it('keeps the search reserve: no search when less than 500 units of the day are left', async () => {
    config.ytDailyBudget = 550;
    const f = stubFetch(jsonResponse({}));
    const r = await answer({ id: 1, method: 'search', params: { q: 'x' } }, undefined, { allowSearch: true });
    expect(r).toMatchObject({ ok: false, reason: 'budget' });
    expect(f).not.toHaveBeenCalled();
  });

  it('still refuses other methods, and search without allowSearch', async () => {
    stubFetch(jsonResponse({}));
    expect(await answer({ id: 1, method: 'commentThreads', params: {} }, undefined, { allowSearch: true })).toMatchObject({ reason: 'refused' });
    expect(await answer({ id: 2, method: 'search', params: {} }, undefined, {})).toMatchObject({ reason: 'refused' });
  });
});

describe('--api-broker as a child process', () => {
  const ROOT = resolve(__dirname, '..', '..');
  it('says ready, answers over IPC, and with no key says nokey without any network call', async () => {
    const data = mkdtempSync(join(tmpdir(), 'scout-broker-'));
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts', '--channel', 'story', '--api-broker'], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { ...process.env, DATA_DIR: data, SCOUT_DATA_ROOT: data, SCOUT_KEYCHAIN: 'off', YOUTUBE_API_KEY: '' },
    });
    try {
      const messages: Array<Record<string, unknown>> = [];
      const next = (type: string) =>
        new Promise<Record<string, unknown>>((ok, bad) => {
          const t = setTimeout(() => bad(new Error(`no ${type} from the broker`)), 20000);
          const look = () => {
            const m = messages.find((x) => x.type === type);
            if (m) { clearTimeout(t); ok(m); } else setTimeout(look, 25);
          };
          look();
        });
      child.on('message', (m) => messages.push(m as Record<string, unknown>));
      await next('yt-api-ready');
      child.send({ type: 'yt-api', id: 9, method: 'videos', params: { id: 'a' } });
      expect(await next('yt-api-reply')).toMatchObject({ id: 9, ok: false, reason: 'nokey' });
      const exited = new Promise((ok) => child.on('exit', ok));
      child.disconnect();
      await exited;
    } finally {
      child.kill();
      rmSync(data, { recursive: true, force: true });
    }
  }, 40000);
});
