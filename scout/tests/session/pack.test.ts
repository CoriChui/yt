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
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const HEADINGS = ['Breakout videos', 'Packaging outliers', 'Rising signals', 'New search suggestions', 'Viewer requests', 'Your videos', 'Recent pitches', 'Channels worth adding'];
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

describe('packaging', () => {
  const pkg = { title: 'I Made AI Rebuild an NES Game', thumbnail: 'Split screen', outliers: [] };

  it('lists imported outliers best first with their o: refs, 15 at most', () => {
    importOutliers(Array.from({ length: 20 }, (_, i) => ({ id: `o${i}`, title: `Finder ${i}`, channel: 'C', view_count: 90000, channelMedian: 1000, score: i + 1, upload_date: '20260301', queries: ['nes'] })), 'run', NOW);
    const lines = items(buildPack(NOW), 'Packaging outliers');
    expect(lines).toHaveLength(15);
    expect(lines[0]).toBe('- o:o19 · C: Finder 19 · 90,000 views · 20.0x usual · 2026-03-01 · from "nes"');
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
