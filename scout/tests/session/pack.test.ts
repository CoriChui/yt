import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { config } from '../../src/config.js';

vi.mock('../../src/yt/watchlist.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/watchlist.js')>();
  return { ...real, currentOutliers: vi.fn(() => []) };
});
vi.mock('../../src/hooks/rising.js', async (orig) => {
  const real = await orig<typeof import('../../src/hooks/rising.js')>();
  return { ...real, risingSignals: vi.fn(() => []) };
});
vi.mock('../../src/yt/discovery.js', () => ({ channelsWorthAdding: vi.fn(() => []) }));
import { channelsWorthAdding } from '../../src/yt/discovery.js';
import { currentOutliers, type Outlier } from '../../src/yt/watchlist.js';
import { risingSignals, type RisingSignal } from '../../src/hooks/rising.js';
import { insertPitch } from '../../src/pitch/store.js';
import { setState } from '../../src/db.js';
import { addVerdict } from '../../src/session/verdicts.js';
import { recordRun } from '../../src/out/health.js';
import { buildPack, oneLine } from '../../src/session/pack.js';
import { importOutliers } from '../../src/session/outliers.js';
import { activeChannel } from '../../src/channel.js';
import { localDateTime } from '../../src/time.js';
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const HEADINGS = ['Themes this week', 'Breakouts on channels under 50k', 'Breakout videos', "On YouTube's charts", 'Channel network', 'Searches added from signals', 'Packaging outliers', 'Packaging changes', 'Rising signals', 'New search suggestions', 'Viewer requests', 'Your videos', 'Recent pitches', 'Channels worth adding'];
let db: Db;

const outlier = (i: number) => ({
  videoId: `vid${i}`, channelId: 'UC1', channelTitle: 'Chan', title: `Video ${i}`, views: 1000 * i, subs: 10, ratio: 3 + i,
  speed: 0, isShort: false, publishedAt: new Date(NOW.getTime() - 86400_000).toISOString(),
}) as Outlier;
const signal = (i: number) => ({ id: `hn:${i}`, source: 'hn', url: 'u', title: `Story ${i}`, score: 100, firstSeen: NOW.toISOString(), multiple: 4 }) as RisingSignal;
const pitch = (id: string, over: Partial<Pitch> = {}): Pitch => ({
  id, createdAt: NOW.toISOString(), title: `Pitch ${id}`, build: 'b', whyNow: 'w', axes: ['trendy'], evidence: [],
  effortDays: 2, trendLifeDays: 4, strength: 3, status: 'graded', risingAgain: false, rank: 11, ...over,
});
const section = (pack: string, h: string) => pack.split(`## ${h}`)[1].split('\n## ')[0];
const items = (pack: string, h: string) => section(pack, h).split('\n').filter((l) => l.startsWith('- '));

function fillEverything() {
  vi.mocked(currentOutliers).mockReturnValue(Array.from({ length: 20 }, (_, i) => outlier(i)));
  vi.mocked(risingSignals).mockReturnValue(Array.from({ length: 25 }, (_, i) => signal(i)));
  const at = NOW.toISOString();
  const old = new Date(NOW.getTime() - 3 * 86400_000).toISOString();
  for (let i = 0; i < 40; i++) {
    db.prepare(`INSERT INTO suggestions VALUES ('q', ?, ?, ?)`).run(`old ${i}`, old, at);
    db.prepare(`INSERT INTO suggestions VALUES ('q', ?, ?, ?)`).run(`new ${i}`, at, at);
    db.prepare(`INSERT INTO comment_requests VALUES (?, 'vid1', ?, ?, ?, ?)`).run(`c${i}`, `please make ${i}`, i, at, at);
    insertPitch(pitch(`p${String(i).padStart(9, '0')}`));
  }
}

beforeEach(() => {
  db = freshDb();
  Object.assign(config, { tz: 'Etc/GMT-5', ytDailyBudget: 5000 });
  vi.mocked(currentOutliers).mockReturnValue([]);
  vi.mocked(risingSignals).mockReturnValue([]);
});

describe('buildPack', () => {
  it('prints every section on an empty database', () => {
    const pack = buildPack(NOW);
    for (const h of HEADINGS) expect(pack).toContain(`## ${h}`);
    expect(section(pack, 'Your videos')).toContain('none yet');
    expect(section(pack, 'Breakout videos')).toContain('none');
    expect(pack).toContain('YouTube 0/5,000 units');
  });

  it('the header counts the Hugging Face trending signals of the week', () => {
    expect(buildPack(NOW)).toContain('Hugging Face trending: none collected yet');
    const ins = db.prepare(`INSERT INTO signals (id, source, url, title, score, first_seen, last_seen) VALUES (?, 'hf', 'u', 't', 1, ?, ?)`);
    const fresh = new Date(NOW.getTime() - 3600_000).toISOString();
    const older = new Date(NOW.getTime() - 4 * 86400_000).toISOString();
    ins.run('hf:model:a/b', fresh, fresh);
    ins.run('hf:model:c/d', older, fresh);
    ins.run('hf:space:e/f', older, fresh);
    expect(buildPack(NOW)).toContain('Hugging Face trending: 3 this week (2 models, 1 spaces), 1 new in the last 48h');
  });

  it('the header lists upcoming events with days until', () => {
    const header = buildPack(NOW).split('\n').slice(0, 6).join('\n');
    expect(header).toMatch(/Upcoming \(60 days\): .* in \d+d/);
  });

  it('the header shows the UTC offset, not the zone name', () => {
    const first = buildPack(NOW).split('\n')[0];
    expect(first).toMatch(/\(UTC\+5\)$/);
    expect(first).not.toContain('GMT');
  });

  it('the header says how the Wikipedia pass went, and only once it has run', () => {
    expect(buildPack(NOW)).not.toContain('Wikipedia');
    setState('wikipedia_status', JSON.stringify({ pages: 26, flagged: 2, failed: 1 }));
    expect(buildPack(NOW)).toContain('Wikipedia: 25 of 26 pages read, 2 jumped, 1 failed');
  });

  it('caps breakouts at 15 and rising signals at 20', () => {
    fillEverything();
    const pack = buildPack(NOW);
    expect(items(pack, 'Breakout videos')).toHaveLength(15);
    expect(items(pack, 'Rising signals')).toHaveLength(20);
    expect(items(pack, 'Viewer requests')).toHaveLength(15);
    expect(items(pack, 'Recent pitches')).toHaveLength(20);
  });

  it('shows refs and short pitch ids', () => {
    vi.mocked(currentOutliers).mockReturnValue([outlier(1)]);
    insertPitch(pitch('abcdef1234-5678', { title: 'Forge game' }));
    addVerdict('abcdef12', 'liked', 'great hook', NOW);
    const pack = buildPack(NOW);
    expect(items(pack, 'Breakout videos')[0]).toContain('v:vid1');
    const line = items(pack, 'Recent pitches')[0];
    expect(line).toContain('abcdef12');
    expect(line).not.toContain('abcdef1234');
    expect(line).toContain('liked: great hook');
  });

  it('keeps a multi-line comment on one line', () => {
    const at = NOW.toISOString();
    db.prepare(`INSERT INTO comment_requests VALUES ('c1', 'vid1', ?, 3, ?, ?)`).run('please make\nthis | that', at, at);
    const [line] = items(buildPack(NOW), 'Viewer requests');
    expect(line).toContain('please make this / that');
    expect(line).not.toContain('|');
  });

  it('stays under 200 lines when every section is full', () => {
    fillEverything();
    expect(buildPack(NOW).split('\n').length).toBeLessThan(200);
  });
});

describe('trends sections', () => {
  const ago = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString();
  const chart = (id: string, ch: string, title: string, views: number, ratio: number | null, rank = 1, cat = '0', seen = NOW.toISOString()) =>
    db.prepare(`INSERT INTO chart_videos VALUES (?, 'US', ?, ?, ?, ?, ?, ?, ?, 600, 0, ?, ?)`).run(id, cat, rank, ch, `Chan ${ch}`, title, ago(2), views, ratio, seen);

  it('puts the themes first, before the flat lists', () => {
    chart('c1', 'UCa', 'Dragonquest speedrun record', 60000, 9);
    chart('c2', 'UCb', 'Dragonquest hidden ending', 40000, 6);
    const pack = buildPack(NOW);
    expect(pack.indexOf('## Themes this week')).toBeLessThan(pack.indexOf('## Breakouts on channels under 50k'));
    const [line] = items(pack, 'Themes this week');
    expect(line).toContain('dragonquest');
    expect(line).toContain('2 channels');
    expect(line).toContain('best v:c1');
    expect(line).toContain('30,000/day');
    expect(line).toContain('50,000/day together');
  });

  it('says what a theme needs when there is none', () => {
    expect(section(buildPack(NOW), 'Themes this week')).toContain('a theme needs 2 separate channels');
  });

  it('shows the chart outliers first, then the rest, with the chart each came from and views per day', () => {
    db.prepare(`INSERT INTO health_state VALUES ('charts_status', ?)`).run(JSON.stringify({ at: NOW.toISOString(), answered: ['US/0', 'US/20'], notes: ['chart US/1 not available (400)'], videos: 3, outliers: 1, baselines: 2, units: 14 }));
    chart('big', 'UCbig', 'Ordinary big upload', 900000, 1.2, 1);
    chart('hit', 'UChit', 'Small channel hit', 200000, 8.4, 5);
    chart('hit', 'UChit', 'Small channel hit', 200000, 8.4, 2, '20');
    chart('nobase', 'UCnew', 'No baseline yet', 50000, null, 9);
    const text = section(buildPack(NOW), "On YouTube's charts");
    expect(text).toContain('charts read 2026-11-06: US/0, US/20 answered, 3 videos, 1 outliers, 14 units. Notes: chart US/1 not available (400)');
    const lines = text.split('\n').filter((l) => l.startsWith('- '));
    expect(lines[0]).toBe('- v:hit · Chan UChit: Small channel hit · 200,000 views · 100,000/day · 8.4x usual · US/20 #2, US/all #5');
    expect(lines[1]).toContain('v:big');
    expect(lines[1]).toContain('1.2x usual');
    expect(lines[2]).toContain('no baseline yet');
    expect(text.indexOf('Outliers')).toBeLessThan(text.indexOf('On the charts, not outliers'));
  });

  it('says when there is no chart reading', () => {
    expect(section(buildPack(NOW), "On YouTube's charts")).toContain('no chart reading yet');
  });

  it('lists network flags with views per day and the video that brought the channel in, and counts the channels', () => {
    db.prepare(`INSERT INTO network_meta VALUES ('UC1', 'old', 'The first hit', ?, NULL, ?)`).run(ago(5), ago(0.1));
    db.prepare(`INSERT INTO network_meta VALUES ('UC2', 'old2', 'Another', ?, NULL, ?)`).run(ago(5), ago(3));
    vi.mocked(currentOutliers).mockReturnValue([{ ...outlier(1), channelId: 'UC1', views: 90000, ratio: 12, speed: 420, publishedAt: ago(3) }]);
    const text = section(buildPack(NOW), 'Channel network');
    expect(text).toContain('2 channels tracked, 1 checked in the last day');
    db.prepare(`INSERT INTO health_state VALUES ('network_status', ?)`).run(JSON.stringify({ at: NOW.toISOString(), members: 2, checked: 1, newVideos: 3, flagged: 1, units: 5 }));
    expect(section(buildPack(NOW), 'Channel network')).toContain('last run 2026-11-06 checked 1, 5 units');
    const [line] = text.split('\n').filter((l) => l.startsWith('- '));
    expect(line).toContain('v:vid1');
    expect(line).toContain('30,000/day · now +420/h');
    expect(line).toContain('12.0x usual');
    expect(line).toContain('joined via "The first hit"');
  });

  it('lists the searches added from signals with their end date', () => {
    db.prepare(`INSERT INTO signal_searches VALUES ('gta 6', 'theme:gta 6', ?, ?, NULL)`).run(ago(1), new Date(NOW.getTime() + 6 * 86400_000).toISOString());
    db.prepare(`INSERT INTO signal_searches VALUES ('old', 'signal:hn:1', ?, ?, NULL)`).run(ago(9), ago(2));
    expect(items(buildPack(NOW), 'Searches added from signals')).toEqual(['- gta 6 · from theme:gta 6 · until 2026-11-12 · discovery not yet']);
  });

  it('breakout videos rank by views per day, so a 3 day climber sits above a 30 day hit with the same ratio', () => {
    vi.mocked(currentOutliers).mockReturnValue([
      { ...outlier(1), videoId: 'slow', views: 90000, ratio: 20, publishedAt: ago(30) },
      { ...outlier(2), videoId: 'fast', views: 90000, ratio: 20, publishedAt: ago(3) },
    ]);
    expect(items(buildPack(NOW), 'Breakout videos').map((l) => l.split(' ')[1])).toEqual(['v:fast', 'v:slow']);
  });

  it('sweep breakouts sort within a search by views per day and show it', () => {
    const id = Number(db.prepare(`INSERT INTO sweeps (started_at, finished_at, status, reason, units, searches, kept) VALUES (?, ?, 'ok', '', 0, 2, 2)`).run(ago(1), ago(1)).lastInsertRowid);
    const ins = db.prepare(`INSERT INTO sweep_breakouts VALUES (?, ?, 't', 'C', 100, ?, ?, ?, '["same search"]', 'UCx')`);
    ins.run(id, 'old', 90000, 9, '2026-10-12');
    ins.run(id, 'young', 90000, 8, '2026-11-03');
    const lines = items(buildPack(NOW), 'Breakouts on channels under 50k');
    expect(lines.map((l) => l.split(' ')[1])).toEqual(['o:young', 'o:old']);
    expect(lines[0]).toContain('25,714/day');
  });

  it('stays under 200 lines with the new sections full', () => {
    fillEverything();
    for (let i = 0; i < 40; i++) chart(`c${i}`, `UC${i}`, `Chart video ${i}`, 50000 + i, i % 2 ? 6 : 1.1, i + 1);
    for (let i = 0; i < 12; i++) db.prepare(`INSERT INTO signal_searches VALUES (?, 's', ?, ?, NULL)`).run(`s${i}`, ago(1), new Date(NOW.getTime() + 86400_000).toISOString());
    const pack = buildPack(NOW);
    expect(items(pack, "On YouTube's charts").length).toBeLessThanOrEqual(20);
    expect(pack.split('\n').length).toBeLessThan(200);
  });
});

describe('packaging', () => {
  const pkg = { title: 'I Made AI Rebuild an NES Game', thumbnail: 'Split screen', outliers: [] };

  it('lists imported outliers best first with their o: refs, 15 at most', () => {
    importOutliers(Array.from({ length: 20 }, (_, i) => ({ id: `o${i}`, title: `Finder ${i}`, channel: 'C', view_count: 90000, channelMedian: 1000, score: i + 1, upload_date: '20260301', queries: ['nes'] })), 'run', NOW);
    const lines = items(buildPack(NOW), 'Packaging outliers');
    expect(lines).toHaveLength(15);
    expect(lines[0]).toBe('- o:o19 · C: Finder 19 · 90,000 views · 20.0x usual · 2026-03-01 · from "nes"');
  });

  it('leaves packaging outliers older than 12 months or undated out of the pack', () => {
    importOutliers([
      { id: 'y2022', title: 'Old', channel: 'C', view_count: 9e6, channelMedian: 1000, score: 900, upload_date: '20220601', queries: ['nes'] },
      { id: 'nodate', title: 'Undated', channel: 'C', view_count: 9e6, channelMedian: 1000, score: 800, queries: ['nes'] },
      { id: 'fresh', title: 'Fresh', channel: 'C', view_count: 90000, channelMedian: 1000, score: 2, upload_date: '20261010', queries: ['nes'] },
    ], 'run', NOW);
    const lines = items(buildPack(NOW), 'Packaging outliers');
    expect(lines.map((l) => l.split(' ')[1])).toEqual(['o:fresh']);
  });

  it('shows the packaging title of a recent pitch', () => {
    insertPitch(pitch('abcdef1234-5678', { title: 'Forge game', packaging: pkg }));
    expect(items(buildPack(NOW), 'Recent pitches')[0]).toContain('packaged as "I Made AI Rebuild an NES Game"');
  });

  it('shows the planned title next to the shipped one', () => {
    db.prepare(`INSERT INTO own_videos (id, title, published_at, views) VALUES ('abcDEF12345', 'AI Rebuilt an NES Game Frame for Frame', ?, 900)`).run(NOW.toISOString());
    insertPitch(pitch('abcdef1234-5678', { packaging: pkg, videoId: 'abcDEF12345' }));
    const [line] = items(buildPack(NOW), 'Your videos');
    expect(line).toContain('AI Rebuilt an NES Game Frame for Frame');
    expect(line).toContain('planned "I Made AI Rebuild an NES Game" with "Split screen"');
  });
});

describe('own analytics', () => {
  beforeEach(() => {
    db.prepare(`INSERT INTO own_videos (id, title, published_at, views, likes, comments, duration_s) VALUES ('e1', 'Ep 1', ?, 900, 80, 15, 600)`).run(NOW.toISOString());
  });

  it('adds reach, retention, subscribers and traffic to the video line', () => {
    db.prepare(`INSERT INTO own_analytics VALUES ('e1', 900, 2700, 180, 30.4, 12, 1, ?)`).run(NOW.toISOString());
    db.prepare(`INSERT INTO own_reach VALUES ('e1', '20261105', 1000, 0.05), ('e1', '20261106', 3000, 0.03)`).run();
    for (let i = 1; i <= 100; i++) db.prepare('INSERT INTO own_retention VALUES (?, ?, ?, 0.5)').run('e1', i / 100, 1 - (i - 1) / 200);
    db.prepare(`INSERT INTO own_traffic VALUES ('e1', 'YT_SUGGESTED', 500, 1), ('e1', 'BROWSE', 300, 1), ('e1', 'YT_SEARCH', 130, 1), ('e1', 'EXT_URL', 70, 1)`).run();
    setState('analytics_status', 'ok');
    const pack = buildPack(NOW);
    expect(items(pack, 'Your videos')[0]).toContain(
      '4,000 impressions · 3.5% click rate · 30% viewed · 98% still watching at 0:30 · +12 subs · suggested 50%, browse 30%, search 13%');
    expect(section(pack, 'Your videos')).not.toContain('analytics');
  });

  it('says when analytics is not connected or failed', () => {
    setState('analytics_status', 'not connected');
    expect(section(buildPack(NOW), 'Your videos')).toContain('Analytics not connected: see docs/how-to/connect-youtube-analytics.md');
    setState('analytics_status', 'YouTube analytics sign-in expired or was revoked: run just auth-youtube to sign in again');
    expect(section(buildPack(NOW), 'Your videos')).toContain('Analytics failed: YouTube analytics sign-in expired');
  });
});

describe('pack balance', () => {
  it('limits release signals to 6 so other sources show', () => {
    const release = (i: number) => ({ ...signal(i), id: `release:${i}`, source: 'release', tier: 'top', multiple: null }) as RisingSignal;
    vi.mocked(risingSignals).mockReturnValue([...Array.from({ length: 30 }, (_, i) => release(i)), signal(1), signal(2)]);
    const lines = items(buildPack(NOW), 'Rising signals');
    expect(lines.filter((l) => l.startsWith('- release:'))).toHaveLength(6);
    expect(lines.filter((l) => l.startsWith('- hn:'))).toHaveLength(2);
  });

  it('caps channels worth adding at 10', () => {
    vi.mocked(channelsWorthAdding).mockReturnValue(Array.from({ length: 22 }, (_, i) => ({ channelId: `UC${i}`, title: `C${i}`, bestRatio: 6 })));
    expect(items(buildPack(NOW), 'Channels worth adding')).toHaveLength(10);
  });

  it('shows identical request text once', () => {
    const at = NOW.toISOString();
    for (const id of ['c1', 'c2', 'c3']) {
      db.prepare(`INSERT INTO comment_requests VALUES (?, 'vid1', 'We need the full tutorial', 1, ?, ?)`).run(id, at, at);
    }
    expect(items(buildPack(NOW), 'Viewer requests')).toHaveLength(1);
  });
});

describe('oneLine', () => {
  it('collapses whitespace, replaces pipes and cuts', () => {
    expect(oneLine('a\n  b | c', 50)).toBe('a b / c');
    expect(oneLine('abcdefghij', 5)).toBe('abcd…');
  });

  it('header says when a collector is partly down and why', () => {
    recordRun(NOW, 'reddit', true, 'no posts from r/gamedev');
    recordRun(NOW, 'hn', false, 'Reddit rate limited (429), one request per minute per IP');
    const head = buildPack(NOW).split('\n').find((l) => l.startsWith('YouTube'))!;
    expect(head).toContain('reddit partial (no posts from r/gamedev)');
    expect(head).toContain('hn failed (Reddit rate limited (429), one request per minute per IP)');
  });
});

describe('the sweep section', () => {
  const sweep = (status: string, reason: string, startedAt: Date) =>
    Number(db.prepare(`INSERT INTO sweeps (started_at, finished_at, status, reason, units, searches, kept) VALUES (?, ?, ?, ?, 300, 60, 2)`)
      .run(startedAt.toISOString(), startedAt.toISOString(), status, reason, ).lastInsertRowid);
  const breakout = (id: number, vid: string, score: number, queries: string[]) =>
    db.prepare(`INSERT INTO sweep_breakouts (sweep_id, video_id, title, channel, subs, views, score, upload_date, queries) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, vid, `Title ${vid}`, `Chan ${vid}`, 12000, 80000, score, '2026-11-01', JSON.stringify(queries));

  it('the sweep breakouts come right after the themes', () => {
    const old = sweep('ok', '', new Date(NOW.getTime() - 20 * 86400_000));
    breakout(old, 'gone', 50, ['i tried']);
    const id = sweep('ok', '', new Date(NOW.getTime() - 86400_000));
    breakout(id, 'b1', 8, ['in 7 days', 'i tried']);
    breakout(id, 'b2', 12.5, ['i tried']);
    const pack = buildPack(NOW);
    expect(pack.split('\n').filter((l) => l.startsWith('## ')).slice(0, 2)).toEqual(['## Themes this week', '## Breakouts on channels under 50k']);
    const s = section(pack, 'Breakouts on channels under 50k');
    expect(s).toContain('sweep 2026-11-05, ok, 2 breakouts');
    expect(s).not.toContain('gone');
    expect(s.indexOf('### i tried')).toBeLessThan(s.indexOf('### in 7 days'));
    expect(s.split('### in 7 days')[1]).toContain('- o:b1 · Chan b1 (12,000 subs): Title b1 · 80,000 views · 14,545/day · 8.0x usual · 2026-11-01');
    expect(s.split('### i tried')[1].split('###')[0]).toContain('- o:b2 · Chan b2 (12,000 subs): Title b2 · 80,000 views · 14,545/day · 12.5x usual · 2026-11-01');
    expect(s.split('### i tried')[1].split('###')[0]).not.toContain('o:b1');
  });

  it('with no sweep in reuseDays the section says so and names the command', () => {
    sweep('ok', '', new Date(NOW.getTime() - 9 * 86400_000));
    const s = section(buildPack(NOW), 'Breakouts on channels under 50k');
    expect(s).toContain(`no sweep in the last 7 days (run yt scout --channel ${activeChannel().id} sweep)`);
  });

  it('a running sweep says so, with its start and the command to run once it exits', () => {
    const started = new Date(NOW.getTime() - 3600_000);
    sweep('running', '', started);
    const s = section(buildPack(NOW), 'Breakouts on channels under 50k');
    const id = activeChannel().id;
    expect(s).toContain(`sweep running since ${localDateTime(started, config.tz)}; wait for it to exit, then run yt scout --channel ${id} pack`);
    expect(s).not.toContain('no sweep in the last');
  });

  it('a running sweep left over 3 hours ago shows as failed, not as running', () => {
    sweep('running', '', new Date(NOW.getTime() - 4 * 3600_000));
    const s = section(buildPack(NOW), 'Breakouts on channels under 50k');
    expect(s).toContain('failed');
    expect(s).not.toContain('sweep running since');
  });

  it('a partial sweep shows its reason in the status line', () => {
    const id = sweep('partial', 'week search failed: blocked', new Date(NOW.getTime() - 3600_000));
    breakout(id, 'b1', 8, ['i tried']);
    expect(section(buildPack(NOW), 'Breakouts on channels under 50k')).toContain('sweep 2026-11-06, partial, 2 breakouts, week search failed: blocked');
  });

  it('caps the section at 40 rows', () => {
    const id = sweep('ok', '', new Date(NOW.getTime() - 3600_000));
    for (let i = 0; i < 50; i++) breakout(id, `v${i}`, 50 - i, [`q${i % 3}`]);
    expect(items(buildPack(NOW), 'Breakouts on channels under 50k')).toHaveLength(40);
  });
});
