import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from '../helpers.js';
import { getDb } from '../../src/db.js';
import { loadIdeaConfig, type IdeaConfig } from '../../src/idea/config.js';
import type { Sources } from '../../src/config.js';
import type { FinderRun } from '../../src/idea/sample.js';
import { importOutliers, packagingOutlier } from '../../src/session/outliers.js';
import { latestSweep, pickBreakouts, runSweep, sweepBreakouts, sweepReserve } from '../../src/session/sweep.js';
import { pacificDay } from '../../src/time.js';
import { members } from '../../src/yt/network-store.js';

const NOW = new Date('2026-11-20T12:00:00Z');
let dir: string;
const db_ = () => getDb();
let cfg: IdeaConfig;
const F = () => cfg.sweep;

const row = (id: string, o: Record<string, unknown> = {}) => ({
  id, title: `T ${id}`, channel: `C ${id}`, channel_id: `UC${id}`, followers: 20000, view_count: 50000, channelMedian: 5000,
  score: 10, upload_date: '20261110', duration: 600, queries: ['i made a game in'], ...o,
});

const sources = (sweepQueries: string[]): Sources => ({
  discoveryQueries: [], sweepQueries, subreddits: [], feeds: [], hnMinPoints: 100,
});

/** A stand-in finder: writes the rows given for the config's window into its out folder. */
function fakeRun(byWindow: Record<string, unknown[] | Error>, calls: string[] = [], extra?: FinderRun): FinderRun {
  return async (cfgPath, opts) => {
    const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { window: string; out: string };
    calls.push(c.window);
    if (extra) await extra(cfgPath, opts);
    const rows = byWindow[c.window];
    if (rows instanceof Error) throw rows;
    writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(rows ?? []));
  };
}

beforeEach(() => {
  freshDb();
  dir = mkdtempSync(join(tmpdir(), 'sweep-'));
  cfg = { ...loadIdeaConfig(), reportsDir: dir };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('pickBreakouts', () => {
  it('keeps only rows inside every filter', () => {
    const rows = [
      row('ok'),
      row('old', { upload_date: '20261020' }),
      row('tiny', { followers: 900 }),
      row('big', { followers: 60000 }),
      row('weak', { score: 4.9 }),
      row('few', { view_count: 9999 }),
    ];
    const r = pickBreakouts(rows, F(), NOW);
    expect(r.kept.map((b) => b.videoId)).toEqual(['ok']);
    expect(r.kept[0]).toEqual({
      videoId: 'ok', channelId: 'UCok', title: 'T ok', channel: 'C ok', subs: 20000, views: 50000, score: 10, uploadDate: '2026-11-10',
      queries: ['i made a game in'],
    });
  });

  it('drops rows with no date or no subscribers and counts them', () => {
    const r = pickBreakouts([row('a', { upload_date: null }), row('b', { followers: null }), row('c')], F(), NOW);
    expect(r.kept.map((b) => b.videoId)).toEqual(['c']);
    expect(r.dropped).toEqual({ noDate: 1, noSubs: 1 });
  });

  it('a video found by both windows and two searches is one breakout with both queries', () => {
    const r = pickBreakouts([row('v', { queries: ['i tried'] }), row('v', { queries: ['in 7 days', 'i tried'] })], F(), NOW);
    expect(r.kept.length).toBe(1);
    expect(r.kept[0].queries).toEqual(['i tried', 'in 7 days']);
  });
});

describe('runSweep with searches from signals', () => {
  it('runs the live signal searches with the file searches and does not repeat one the file has', async () => {
    const ins = db_().prepare(`INSERT INTO signal_searches VALUES (?, 'theme:x', ?, ?, NULL)`);
    ins.run('gta 6', NOW.toISOString(), '2026-11-27T00:00:00Z');
    ins.run('for 24 hours', NOW.toISOString(), '2026-11-27T00:00:00Z');
    ins.run('old one', '2026-11-01T00:00:00Z', '2026-11-08T00:00:00Z');
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('w1')], month: [] }), sources: sources(['i made a game in', 'for 24 hours']), cfg, log: () => {} });
    const c = JSON.parse(readFileSync(join(dir, '.sweep', 'week', 'config.json'), 'utf8'));
    expect(c.queries).toEqual(['i made a game in', 'for 24 hours', 'gta 6']);
    expect(s.searches).toBe(6);
  });
});

describe('runSweep', () => {
  it('stores breakouts that resolve as o: refs', async () => {
    const calls: string[] = [];
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('w1')], month: [row('m1', { score: 20 }), row('x', { followers: 90000 })] }, calls), sources: sources(['i made a game in']), cfg, log: () => {} });
    expect(calls).toEqual(['month', 'week']);
    expect(s.status).toBe('ok');
    expect(s.kept).toBe(2);
    expect(s.searches).toBe(2);
    expect(sweepBreakouts(s.id).map((b) => b.videoId)).toEqual(['m1', 'w1']);
    expect(sweepBreakouts(s.id).map((b) => b.channelId)).toEqual(['UCm1', 'UCw1']);
    // the breakouts' channels join the channel network, with the video that brought each in
    expect(members().map((m) => [m.channelId, m.videoId]).sort()).toEqual([['UCm1', 'm1'], ['UCw1', 'w1']]);
    expect(packagingOutlier('w1')?.queries).toContain('i made a game in');
    expect(packagingOutlier('x')).toBeNull();
    const c = JSON.parse(readFileSync(join(dir, '.sweep', 'week', 'config.json'), 'utf8'));
    expect(c).toMatchObject({
      queries: ['i made a game in'], window: 'week', perQuery: 40, minViews: 10000, minDurationSec: 180, maxFollowers: 50000,
      top: 1000, thumbs: false, baselineExcludesHit: true, stopAtBudget: true, cache: join(dir, '.finder-cache'),
    });
  });

  it('a later idea import keeps the sweep rows', async () => {
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('v')], month: [] }), sources: sources(['i made a game in']), cfg, log: () => {} });
    const before = sweepBreakouts(s.id);
    importOutliers([row('v', { queries: ['ai game jam'], score: 3 })], 'idea', NOW);
    expect(sweepBreakouts(s.id)).toEqual(before);
    expect(packagingOutlier('v')?.queries).toEqual(['i made a game in', 'ai game jam']);
  });

  it('a sweep younger than reuseDays is reused, --fresh runs again', async () => {
    const opts = { sources: sources(['i tried']), cfg, log: () => {} };
    await runSweep(NOW, { ...opts, run: fakeRun({ week: [row('a')], month: [] }) });
    const calls: string[] = [];
    const lines: string[] = [];
    const later = new Date(NOW.getTime() + 2 * 86400_000);
    const again = await runSweep(later, { ...opts, run: fakeRun({ week: [], month: [] }, calls), log: (l) => lines.push(l) });
    expect(calls.length).toBe(0);
    expect(again.kept).toBe(1);
    expect(lines.join('\n')).toContain('--fresh to sweep again');
    await runSweep(later, { ...opts, fresh: true, run: fakeRun({ week: [row('b')], month: [] }, calls) });
    expect(calls.length).toBe(2);
  });

  it('a partial sweep is reused for 1 day only', async () => {
    const opts = { sources: sources(['i tried']), cfg, log: () => {} };
    const first = await runSweep(NOW, { ...opts, run: fakeRun({ week: new Error('blocked'), month: [row('a')] }) });
    expect(first.status).toBe('partial');
    const calls: string[] = [];
    await runSweep(new Date(NOW.getTime() + 12 * 3600_000), { ...opts, run: fakeRun({ week: [], month: [] }, calls) });
    expect(calls.length).toBe(0);
    await runSweep(new Date(NOW.getTime() + 25 * 3600_000), { ...opts, run: fakeRun({ week: [], month: [row('b')] }, calls) });
    expect(calls).toEqual(['month', 'week']);
  });

  it('--fresh tells the finder to fetch searches and details again from the sweep start, and a plain sweep does not', async () => {
    const opts = { sources: sources(['i tried']), cfg, log: () => {} };
    await runSweep(NOW, { ...opts, run: fakeRun({ week: [row('a')], month: [] }) });
    const plain = JSON.parse(readFileSync(join(dir, '.sweep', 'month', 'config.json'), 'utf8'));
    expect(plain.freshSince).toBeUndefined();
    const before = Date.now();
    await runSweep(NOW, { ...opts, fresh: true, run: fakeRun({ week: [row('b')], month: [] }) });
    for (const w of ['week', 'month']) {
      const c = JSON.parse(readFileSync(join(dir, '.sweep', w, 'config.json'), 'utf8'));
      expect(Date.parse(c.freshSince)).toBeGreaterThanOrEqual(before - 1000);
      expect(Date.parse(c.freshSince)).toBeLessThanOrEqual(Date.now());
    }
  });

  it('runs the month window to the end before the week window starts', async () => {
    const events: string[] = [];
    const slow: FinderRun = async (cfgPath) => {
      const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { window: string };
      events.push(`start ${c.window}`);
      await new Promise((r) => setTimeout(r, 20));
      events.push(`end ${c.window}`);
    };
    await runSweep(NOW, { run: fakeRun({ week: [], month: [row('a')] }, [], slow), sources: sources(['i tried']), cfg, log: () => {} });
    expect(events).toEqual(['start month', 'end month', 'start week', 'end week']);
  });

  it('prints the time for every search of both windows, one after the other', async () => {
    const lines: string[] = [];
    const qs = Array.from({ length: 15 }, (_, i) => `q${i}`);
    await runSweep(NOW, { run: fakeRun({ week: [], month: [row('a')] }), sources: sources(qs), cfg, log: (l) => lines.push(l) });
    expect(lines[0]).toContain('15 searches x 2 windows, about 8 min');
  });

  it('a running sweep that is not stale blocks a new one, --fresh too', async () => {
    const started = new Date(NOW.getTime() - 3600_000);
    getDb().prepare(`INSERT INTO sweeps (started_at, status, reason, units, searches, kept) VALUES (?, 'running', '', 0, 2, 0)`).run(started.toISOString());
    const calls: string[] = [];
    const opts = { run: fakeRun({ week: [], month: [row('a')] }, calls), sources: sources(['i tried']), cfg, log: () => {} };
    await expect(runSweep(NOW, opts)).rejects.toThrow(/a sweep is running since \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    await expect(runSweep(NOW, { ...opts, fresh: true })).rejects.toThrow('a sweep is running since');
    expect(calls.length).toBe(0);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sweeps').get()).toEqual({ n: 1 });
  });

  it('a stale running row does not block', async () => {
    getDb().prepare(`INSERT INTO sweeps (started_at, status, reason, units, searches, kept) VALUES (?, 'running', '', 0, 0, 0)`)
      .run(new Date(NOW.getTime() - 4 * 3600_000).toISOString());
    const s = latestSweep(NOW);
    expect(s?.status).toBe('failed');
    expect(s?.reason).toBe('did not finish');
    const calls: string[] = [];
    await runSweep(NOW, { run: fakeRun({ week: [], month: [row('a')] }, calls), sources: sources(['i tried']), cfg, log: () => {} });
    expect(calls.length).toBe(2);
  });

  it('a failed window makes the sweep partial with the reason', async () => {
    const s = await runSweep(NOW, { run: fakeRun({ week: new Error('outlier finder exited with code 1'), month: [row('a')] }), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('week search failed');
    expect(s.kept).toBe(1);
  });

  it('both windows failing makes the sweep failed', async () => {
    const err = new Error('outlier finder exited with code 1');
    const s = await runSweep(NOW, { run: fakeRun({ week: err, month: err }), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.status).toBe('failed');
  });

  it('counts only its own tagged units, not what other runs spent meanwhile', async () => {
    const log = (units: number, source: string | null, ago = 0) =>
      getDb().prepare('INSERT INTO quota_log (at, pacific_day, method, units, source) VALUES (?, ?, ?, ?, ?)')
        .run(new Date(Date.now() - ago).toISOString(), pacificDay(new Date()), 'videos', units, source);
    log(50, 'sweep', 1000); // an earlier sweep today
    const spend: FinderRun = async (_p, opts) => {
      expect(opts?.source).toBe('sweep');
      log(7, 'sweep');
      log(30, null); // an idea-gather running at the same time
    };
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }, [], spend), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.units).toBe(14);
  });

  it('budget refusals make the sweep partial', async () => {
    const bump: FinderRun = async (_p, opts) => {
      if (opts?.stats) opts.stats.refused.budget = (opts.stats.refused.budget ?? 0) + 3;
      expect(opts?.reserve).toBeGreaterThan(0);
    };
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }, [], bump), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('API calls refused: budget');
  });

  it('searches the finder could not run make the sweep partial and say how many of all', async () => {
    const failWeek: FinderRun = async (cfgPath) => {
      const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { window: string; out: string };
      if (c.window === 'week') writeFileSync(join(c.out, 'search-problems.json'), JSON.stringify({ failed: 2, total: 3, reason: 'HTTP Error 429', queries: ['a', 'b'] }));
    };
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }, [], failWeek), sources: sources(['a', 'b', 'c']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('2 of 6 searches failed: HTTP Error 429');
  });

  it('a budget stop in the finder makes the sweep partial and counts the dropped hits', async () => {
    const stop: FinderRun = async (cfgPath) => {
      const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { window: string; out: string };
      writeFileSync(join(c.out, 'budget-stop.json'), JSON.stringify({ channelsSkipped: 3, hitsDropped: 4, detailsSkipped: 1, reason: 'the daily YouTube API budget is spent' }));
    };
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }, [], stop), sources: sources(['a']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('API budget reached: 8 hits dropped with no baseline, 2 videos without details');
  });

  it('a search left over from an earlier run is not counted', async () => {
    const out = join(dir, '.sweep', 'week');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'search-problems.json'), JSON.stringify({ failed: 1, total: 1, reason: 'old' }));
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }), sources: sources(['a']), cfg, log: () => {} });
    expect(s.status).toBe('ok');
  });

  it('calls the broker refused make the sweep partial', async () => {
    const bump: FinderRun = async (_p, opts) => {
      if (opts?.stats) opts.stats.refused.refused = (opts.stats.refused.refused ?? 0) + 1;
    };
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a')], month: [] }, [], bump), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('2 API calls refused: refused');
  });

  it('hits with no date or subscribers make the sweep partial and say how many', async () => {
    const s = await runSweep(NOW, { run: fakeRun({ week: [row('a'), row('b', { upload_date: null })], month: [] }), sources: sources(['i tried']), cfg, log: () => {} });
    expect(s.status).toBe('partial');
    expect(s.reason).toContain('1 hits had no date, 0 no subscriber count');
  });

  it('no sweepQueries fails with the file path', async () => {
    await expect(runSweep(NOW, { run: fakeRun({}), sources: sources([]), sourcesFile: '/x/sources.yaml', cfg, log: () => {} }))
      .rejects.toThrow('no sweepQueries in /x/sources.yaml');
    expect(getDb().prepare(`SELECT COUNT(*) AS n FROM sweeps WHERE status = 'ok'`).get()).toEqual({ n: 0 });
  });
});

describe('sweepReserve', () => {
  const at = new Date('2026-11-20T20:00:00Z');
  const log = (day: string, units: number, source: string | null) =>
    getDb().prepare('INSERT INTO quota_log (at, pacific_day, method, units, source) VALUES (?, ?, ?, ?, ?)')
      .run(`${day}T20:00:00Z`, day, 'videos', units, source);

  it('is 430 with nothing logged, and when no gather run went over 430', () => {
    expect(sweepReserve(at)).toBe(430);
    log('2026-11-19', 200, 'gather:a');
    expect(sweepReserve(at)).toBe(430);
  });

  it('is the most units one gather run spent in the last 30 days; untagged and sweep rows never count', () => {
    log('2026-11-18', 4988, null); // a heavy untagged test day
    log('2026-11-18', 5000, 'sweep');
    log('2026-11-19', 120, 'gather:a');
    log('2026-11-19', 80, 'gather:a');
    log('2026-11-19', 350, 'gather:b');
    expect(sweepReserve(at)).toBe(430);
    getDb().prepare("UPDATE quota_log SET units = 600 WHERE source = 'gather:b'").run();
    expect(sweepReserve(at)).toBe(600);
    getDb().prepare("UPDATE quota_log SET units = 350 WHERE source = 'gather:b'").run();
    log('2026-11-20', 400, 'gather:a'); // the same run, still going: 600 in all
    expect(sweepReserve(at)).toBe(600);
  });

  it('forgets gather runs older than 30 Pacific days', () => {
    log('2026-10-22', 700, 'gather:old'); // today and the 29 days before it count
    expect(sweepReserve(at)).toBe(700);
    getDb().prepare("UPDATE quota_log SET pacific_day = '2026-10-21' WHERE source = 'gather:old'").run();
    expect(sweepReserve(at)).toBe(430);
  });
});
