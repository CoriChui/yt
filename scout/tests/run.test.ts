import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from './helpers.js';
import type { Db } from '../src/db.js';
import { config } from '../src/config.js';

vi.mock('../src/yt/watchlist.js', async (orig) => {
  const real = await orig<typeof import('../src/yt/watchlist.js')>();
  return { ...real, collectWatchlist: vi.fn(), currentOutliers: vi.fn(() => []) };
});
vi.mock('../src/yt/discovery.js', () => ({ collectDiscovery: vi.fn(), channelsWorthAdding: vi.fn(() => []) }));
vi.mock('../src/yt/own.js', () => ({ syncOwnUploads: vi.fn(async () => 0) }));
vi.mock('../src/yt/analytics.js', () => ({ syncOwnAnalytics: vi.fn(async () => 'not connected') }));
vi.mock('../src/hooks/hn.js', () => ({ collectHn: vi.fn(async () => []) }));
vi.mock('../src/hooks/reddit.js', () => ({ collectReddit: vi.fn(async () => []) }));
vi.mock('../src/hooks/github.js', () => ({ collectGithub: vi.fn(async () => []) }));
vi.mock('../src/hooks/releases.js', () => ({ collectReleases: vi.fn(async () => []) }));
vi.mock('../src/hooks/games.js', () => ({ collectGames: vi.fn(async () => []) }));
vi.mock('../src/hooks/wikipedia.js', () => ({ collectWikipedia: vi.fn(async () => []), WIKI_STATE: 'wikipedia_status' }));
vi.mock('../src/hooks/suggest.js', () => ({ collectSuggestions: vi.fn(async () => 0) }));
vi.mock('../src/yt/comments.js', () => ({ collectCommentRequests: vi.fn(async () => 0) }));
vi.mock('../src/out/telegram.js', async (orig) => {
  const real = await orig<typeof import('../src/out/telegram.js')>();
  const sendTelegram = vi.fn(async (_text: string) => true);
  // sendAll calls sendTelegram inside its own module, so route it through the mock explicitly.
  const sendAll = vi.fn(async (chunks: string[]) => {
    let ok = true;
    for (const c of chunks) ok = (await sendTelegram(c)) && ok;
    return ok;
  });
  return { ...real, sendTelegram, sendAll };
});

import { collectWatchlist, currentOutliers } from '../src/yt/watchlist.js';
import { sendTelegram } from '../src/out/telegram.js';
import { insertPitch, queryPitches, updatePitch } from '../src/pitch/store.js';
import { isSent } from '../src/out/slots.js';
import { addVerdict } from '../src/session/verdicts.js';
import { runPass, runDigest, runWeekly, weeklyDirection } from '../src/run.js';
import type { Pitch } from '../src/pitch/types.js';

const NOW = new Date('2026-11-04T05:00:00Z'); // 10:00 local, Wednesday
let db: Db;

const graded = (id: string, rank: number, over: Partial<Pitch> = {}): Pitch => ({
  id, createdAt: new Date(NOW.getTime() - 3600_000).toISOString(), title: `Pitch ${id}`, build: 'b', whyNow: 'w',
  axes: ['entertaining'], evidence: [{ kind: 'video', ref: `vid-${id}`, url: 'u', label: 'l', ratio: 5 }],
  effortDays: 4, trendLifeDays: 8, strength: 5, status: 'graded', risingAgain: false,
  scores: { entertaining: rank >= 9 ? 4 : 3, useful: 3, trendy: rank - (rank >= 9 ? 7 : 6) }, rank, ...over,
});
function addGraded(p: Pitch) {
  insertPitch({ ...p, status: 'candidate' });
  updatePitch(p.id, { status: 'graded', scores: p.scores, rank: p.rank, sentDailyAt: p.sentDailyAt });
}

beforeEach(() => {
  db = freshDb();
  vi.clearAllMocks();
  Object.assign(config, { dryRun: false, tz: 'Etc/GMT-5', digestMinRank: 9 });
});

describe('runPass', () => {
  it('keeps going when the watchlist collector throws, and records the failure', async () => {
    vi.mocked(collectWatchlist).mockRejectedValueOnce(new Error('yt down'));
    await runPass(NOW, { catchUp: false });
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM runs WHERE ok = 1`).get() as { n: number };
    expect(n).toBeGreaterThan(0);
    const row = db.prepare(`SELECT ok, error FROM runs WHERE collector = 'watchlist'`).get();
    expect(row).toEqual({ ok: 0, error: 'yt down' });
  });
});

describe('runDigest', () => {
  it('sends only pitches that pass the bar and marks the slot', async () => {
    addGraded(graded('good', 11));
    addGraded(graded('weak', 7));
    expect(await runDigest(NOW)).toBe(true);
    const text = vi.mocked(sendTelegram).mock.calls.map((c) => c[0]).join('\n');
    expect(text).toContain('Pitch good');
    expect(text).not.toContain('Pitch weak');
    expect(isSent('daily', '2026-11-04')).toBe(true);
    expect(queryPitches(`id = 'good'`)[0].sentDailyAt).toBeTruthy();
  });

  it('leaves the slot unsent when Telegram fails', async () => {
    addGraded(graded('good', 11));
    vi.mocked(sendTelegram).mockResolvedValue(false);
    expect(await runDigest(NOW)).toBe(false);
    expect(isSent('daily', '2026-11-04')).toBe(false);
    expect(queryPitches(`id = 'good'`)[0].sentDailyAt).toBeUndefined();
  });

  it('digest leaves out a skipped pitch', async () => {
    addGraded(graded('good-skip-0', 11));
    addVerdict('good-skip-0', 'skipped', 'meh', NOW);
    await runDigest(NOW);
    const text = vi.mocked(sendTelegram).mock.calls.map((c) => c[0]).join('\n');
    expect(text).not.toContain('Pitch good-skip-0');
  });

  it('dry-run marks nothing', async () => {
    config.dryRun = true;
    addGraded(graded('good', 11));
    await runDigest(NOW);
    expect(isSent('daily', '2026-11-04')).toBe(false);
  });
});

describe('weekly', () => {
  it('keeps the already-made video a pitch already has', async () => {
    const made = { found: true, url: 'https://www.youtube.com/watch?v=x', channel: 'C', views: 9 };
    addGraded(graded('sent-1', 11, { sentDailyAt: NOW.toISOString() }));
    updatePitch('sent-1', { alreadyMade: made });
    await runWeekly(new Date('2026-11-08T05:00:00Z'));
    expect(queryPitches(`id = 'sent-1'`)[0].alreadyMade).toEqual(made);
  });

  it('weekly adds a liked pitch that was never sent and leaves out a skipped one', async () => {
    const SUN = new Date('2026-11-08T05:00:00Z');
    addGraded(graded('liked-unsent', 10));
    addVerdict('liked-un', 'liked', 'want this', new Date(SUN.getTime() - 3600_000));
    addGraded(graded('skipped-sent', 12, { sentDailyAt: NOW.toISOString() }));
    addVerdict('skipped-', 'skipped', 'no', new Date(SUN.getTime() - 3600_000));
    await runWeekly(SUN);
    const text = vi.mocked(sendTelegram).mock.calls.map((c) => c[0]).join('\n');
    expect(text).toContain('Pitch liked-unsent');
    expect(text).not.toContain('Pitch skipped-sent');
  });

  it('labels direction by current versus stored strength', () => {
    const p = graded('a', 11);
    expect(weeklyDirection(p, 7)).toBe('rising');
    expect(weeklyDirection(p, 3)).toBe('fading');
    expect(weeklyDirection(p, 5.5)).toBe('flat');
  });

  it('uses the current outlier ratio and sorts fading pitches last', async () => {
    addGraded(graded('up', 10, { sentDailyAt: NOW.toISOString() }));
    addGraded(graded('down', 12, { sentDailyAt: NOW.toISOString() }));
    vi.mocked(currentOutliers).mockReturnValue([
      { videoId: 'vid-up', ratio: 7 } as never,
      { videoId: 'vid-down', ratio: 3 } as never,
    ]);
    expect(await runWeekly(new Date('2026-11-08T05:00:00Z'))).toBe(true);
    const text = vi.mocked(sendTelegram).mock.calls.map((c) => c[0]).join('\n');
    expect(text.indexOf('Pitch up')).toBeLessThan(text.indexOf('Pitch down'));
    expect(text).toContain('↑ rising');
    expect(text).toContain('↓ fading');
    expect(isSent('weekly', '2026-W45')).toBe(true);
  });
});
