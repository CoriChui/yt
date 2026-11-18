import { describe, it, expect, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { config } from '../../src/config.js';
import { unitsUsedToday } from '../../src/yt/api.js';
import { answer, ensureKey, serveApi } from '../../src/yt/broker.js';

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
