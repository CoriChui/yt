import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { config, TRENDS_DEFAULTS, type Sources } from '../../src/config.js';

vi.mock('../../src/yt/api.js', async (orig) => ({ ...(await orig<typeof import('../../src/yt/api.js')>()), ytGet: vi.fn() }));
import { ytGet, BudgetExceededError } from '../../src/yt/api.js';
import { joinNetwork, members, pruneNetwork } from '../../src/yt/network-store.js';
import { collectNetwork, networkFlags, networkStatus } from '../../src/yt/network.js';

const NOW = new Date('2026-11-20T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString();
const cfg = TRENDS_DEFAULTS.network;
let db: Db;

const sources = (network: Partial<typeof cfg> = {}): Sources => ({
  discoveryQueries: [], sweepQueries: [], subreddits: [], feeds: [], hnMinPoints: 100,
  trends: { ...TRENDS_DEFAULTS, network: { ...cfg, ...network } },
});
const join = (id: string, at = NOW, video = `v-${id}`) => joinNetwork([{ channelId: id, videoId: video, title: `via ${id}` }], at, { ...cfg, cap: 1000 });

describe('network set', () => {
  beforeEach(() => { db = freshDb(); });

  it('keeps the first video that brought a channel in', () => {
    join('UC1', NOW, 'first');
    join('UC1', new Date(NOW.getTime() + 1000), 'second');
    expect(members().map((m) => [m.channelId, m.videoId])).toEqual([['UC1', 'first']]);
  });

  it('a watchlist channel is already tracked and does not join', () => {
    db.prepare(`INSERT INTO channels (id, origin) VALUES ('UCw', 'watchlist')`).run();
    expect(join('UCw')).toBe(0);
    expect(members()).toEqual([]);
  });

  it('a channel leaves after 60 days with no flagged upload, and a flagged one stays', () => {
    join('UCold', new Date(NOW.getTime() - 61 * 86400_000));
    join('UCflag', new Date(NOW.getTime() - 100 * 86400_000));
    db.prepare(`UPDATE network_meta SET last_flag_at = ? WHERE channel_id = 'UCflag'`).run(daysAgo(10));
    join('UCnew', new Date(NOW.getTime() - 5 * 86400_000));
    const left = pruneNetwork(NOW, cfg);
    expect(left).toEqual(['UCold']);
    expect(members().map((m) => m.channelId).sort()).toEqual(['UCflag', 'UCnew']);
  });

  it('over the cap the oldest-quiet leave first', () => {
    join('UCa', new Date(NOW.getTime() - 30 * 86400_000));
    join('UCb', new Date(NOW.getTime() - 20 * 86400_000));
    join('UCc', new Date(NOW.getTime() - 10 * 86400_000));
    db.prepare(`UPDATE network_meta SET last_flag_at = ? WHERE channel_id = 'UCa'`).run(daysAgo(1));
    const left = pruneNetwork(NOW, { ...cfg, cap: 2 });
    expect(left).toEqual(['UCb']);
    expect(members().map((m) => m.channelId).sort()).toEqual(['UCa', 'UCc']);
  });

  it('joining past the cap prunes at once, and a leaving channel takes its network channels row', () => {
    db.prepare(`INSERT INTO channels (id, origin) VALUES ('UCa', 'network'), ('UCb', 'discovered')`).run();
    joinNetwork([{ channelId: 'UCa', videoId: 'x', title: 't' }], new Date(NOW.getTime() - 5 * 86400_000), { ...cfg, cap: 1 });
    joinNetwork([{ channelId: 'UCb', videoId: 'y', title: 't' }], NOW, { ...cfg, cap: 1 });
    expect(members().map((m) => m.channelId)).toEqual(['UCb']);
    expect(db.prepare(`SELECT id FROM channels ORDER BY id`).all()).toEqual([{ id: 'UCb' }]);
  });
});

describe('collectNetwork', () => {
  let uploads: Record<string, Array<{ id: string; at: string; views: number }>>;
  let calls: Array<{ method: string; params: Record<string, string | number> }>;

  beforeEach(() => {
    db = freshDb();
    Object.assign(config, { ytDailyBudget: 10000 });
    vi.mocked(ytGet).mockReset();
    calls = [];
    uploads = {
      UC1: [
        { id: 'new1', at: daysAgo(1), views: 90000 },
        { id: 'a', at: daysAgo(10), views: 3000 },
        { id: 'b', at: daysAgo(20), views: 3000 },
        { id: 'c', at: daysAgo(30), views: 3000 },
        { id: 'd', at: daysAgo(40), views: 3000 },
      ],
    };
    vi.mocked(ytGet).mockImplementation((async (method: string, params: Record<string, string | number>) => {
      calls.push({ method, params });
      if (method === 'channels') {
        return { items: String(params.id).split(',').map((id) => ({ id, snippet: { title: id }, statistics: { subscriberCount: '500', viewCount: '0', videoCount: '0' }, contentDetails: { relatedPlaylists: { uploads: `UU${id}` } } })) };
      }
      if (method === 'playlistItems') {
        const ch = String(params.playlistId).slice(2);
        return { items: (uploads[ch] ?? []).map((u) => ({ snippet: { title: `t-${u.id}` }, contentDetails: { videoId: u.id, videoPublishedAt: u.at } })) };
      }
      if (method === 'videos') {
        const all = Object.values(uploads).flat();
        return { items: String(params.id).split(',').map((id) => all.find((u) => u.id === id)).filter(Boolean).map((u) => ({ id: u!.id, snippet: { title: `t-${u!.id}`, publishedAt: u!.at }, contentDetails: { duration: 'PT10M' }, statistics: { viewCount: String(u!.views) } })) };
      }
      throw new Error(`unexpected ${method}`);
    }) as never);
  });

  it('reads a new channel, checks its last 20 uploads, takes first readings and flags the upload that beat the usual', async () => {
    join('UC1', NOW, 'old-hit');
    const run = await collectNetwork(NOW, sources());
    expect(run).toMatchObject({ members: 1, checked: 1, newVideos: 5, flagged: 1 });
    expect(calls.map((c) => c.method)).toEqual(['channels', 'playlistItems', 'videos']);
    expect(calls[1].params).toMatchObject({ playlistId: 'UUUC1', maxResults: 20 });
    const flags = networkFlags(NOW);
    expect(flags.map((f) => f.videoId)).toEqual(['new1']);
    expect(flags[0].ratio).toBeCloseTo(30);
    expect(db.prepare(`SELECT origin FROM channels WHERE id = 'UC1'`).get()).toEqual({ origin: 'network' });
    expect(members()[0].lastFlagAt).toBe(NOW.toISOString());
    expect(members()[0].lastCheckedAt).toBe(NOW.toISOString());
    expect(networkStatus()).toMatchObject({ at: NOW.toISOString(), checked: 1, newVideos: 5 });
  });

  it('does not flag the video that brought the channel in', async () => {
    join('UC1', NOW, 'new1');
    await collectNetwork(NOW, sources());
    expect(networkFlags(NOW)).toEqual([]);
    expect(members()[0].lastFlagAt).toBeNull();
  });

  it('checks a channel at most once in checkEveryHours', async () => {
    join('UC1');
    await collectNetwork(NOW, sources());
    calls = [];
    const again = await collectNetwork(new Date(NOW.getTime() + 3 * 3600_000), sources());
    expect(again.checked).toBe(0);
    expect(calls).toEqual([]);
    const next = await collectNetwork(new Date(NOW.getTime() + 25 * 3600_000), sources());
    expect(next.checked).toBe(1);
    expect(calls.map((c) => c.method)).toContain('playlistItems');
    // the second check finds nothing new, so it reads no views
    expect(calls.map((c) => c.method)).not.toContain('videos');
  });

  it('tags its calls so a run reports its own units', async () => {
    join('UC1');
    const run = await collectNetwork(NOW, sources());
    expect(run.units).toBe(0);
    expect(vi.mocked(ytGet).mock.calls.find((c) => c[0] === 'playlistItems')![2]).toEqual({ source: 'network' });
  });

  it('stops at the budget reserve, notes it, and keeps the channels it checked', async () => {
    for (const id of ['UC1', 'UC2', 'UC3']) { join(id); uploads[id] ??= []; }
    config.ytDailyBudget = 100;
    const notes: string[] = [];
    const run = await collectNetwork(NOW, sources(), (n) => notes.push(n));
    expect(run.checked).toBe(0);
    expect(notes.join()).toMatch(/budget reserve was reached/);
  });

  it('a budget refusal mid-run is a note, not a failure', async () => {
    join('UC1');
    const real = vi.mocked(ytGet).getMockImplementation()!;
    vi.mocked(ytGet).mockImplementation((async (m: string, p: Record<string, string | number>) => {
      if (m === 'playlistItems') throw new BudgetExceededError('playlistItems');
      return real(m as never, p as never);
    }) as never);
    const notes: string[] = [];
    const run = await collectNetwork(NOW, sources(), (n) => notes.push(n));
    expect(run.checked).toBe(0);
    expect(notes.join()).toMatch(/checked 0 of 1 due channels/);
  });
});
