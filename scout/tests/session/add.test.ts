import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';

vi.mock('../../src/yt/watchlist.js', async (orig) => {
  const real = await orig<typeof import('../../src/yt/watchlist.js')>();
  return { ...real, currentOutliers: vi.fn(() => []) };
});
import { currentOutliers, type Outlier } from '../../src/yt/watchlist.js';
import { insertPitch, queryPitches } from '../../src/pitch/store.js';
import { addPitches } from '../../src/session/add.js';
import { resolveRef } from '../../src/session/evidence.js';
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const DAY = 86400_000;
let db: Db;

function seedVideo(id: string, trackUntil = new Date(NOW.getTime() + 5 * DAY)) {
  db.prepare(`INSERT INTO channels (id, title, subs) VALUES ('UC1', 'Chan', 1000) ON CONFLICT DO NOTHING`).run();
  db.prepare(`INSERT INTO videos (id, channel_id, title, published_at, is_short, track_until) VALUES (?, 'UC1', ?, ?, 0, ?)`)
    .run(id, `Video ${id}`, new Date(NOW.getTime() - 2 * DAY).toISOString(), trackUntil.toISOString());
  db.prepare(`INSERT INTO snapshots (video_id, at, views) VALUES (?, ?, 50000)`).run(id, NOW.toISOString());
}
const outlier = (videoId: string, ratio: number) => ({
  videoId, channelId: 'UC1', channelTitle: 'Chan', title: `Video ${videoId}`, views: 50000, subs: 1000, ratio,
  speed: 0, isShort: false, publishedAt: NOW.toISOString(),
}) as Outlier;
function seedSuggestion(text: string) {
  db.prepare(`INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES ('q', ?, ?, ?)`).run(text, NOW.toISOString(), NOW.toISOString());
}
const good = (over: Record<string, unknown> = {}) => ({
  title: 'AI agents build a roguelike', build: 'Agents build it on camera.', whyNow: 'Roguelikes are hot.',
  axes: ['entertaining', 'trendy'], evidence: ['v:vid1', 'q:ai builds roguelike'],
  scores: { entertaining: 4, useful: 3, trendy: 5 }, effortDays: 4, trendLifeDays: 7, risk: 'r',
  short: 'The boss fight', promote: ['itch.io', 'Show HN'], duplicateOf: null,
  packaging: { title: 'AI Agents Built a Roguelike', thumbnail: 'Three robots around one dungeon', query: 'ai roguelike', outliers: ['o:pk1', 'o:pk2'] }, ...over,
});
function seedFinderOutliers() {
  for (const id of ['pk1', 'pk2']) {
    db.prepare(`INSERT INTO packaging_outliers (id, title, channel, views, channel_median, score, queries, imported_at, source)
                VALUES (?, 'T', 'C', 100000, 1000, 10, '["ai roguelike"]', ?, 'test')`).run(id, NOW.toISOString());
  }
}
const existing = (over: Partial<Pitch>): Pitch => ({
  id: 'abcdef12-0000', createdAt: new Date(NOW.getTime() - 3 * DAY).toISOString(), title: 'AI agents build a roguelike',
  build: 'b', whyNow: 'w', axes: ['trendy'], evidence: [], effortDays: 3, trendLifeDays: 5, strength: 2,
  status: 'graded', risingAgain: false, ...over,
});

beforeEach(() => {
  db = freshDb();
  vi.mocked(currentOutliers).mockReturnValue([]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  seedVideo('vid1');
  seedSuggestion('ai builds roguelike');
  seedFinderOutliers();
});

describe('addPitches', () => {
  it('saves a valid pitch with rank and strength', () => {
    vi.mocked(currentOutliers).mockReturnValue([outlier('vid1', 5)]);
    const [r] = addPitches([good()], NOW);
    expect(r.status).toBe('saved');
    expect(r.rank).toBe(12);
    const p = queryPitches(`id = ?`, [r.id])[0];
    expect(p.status).toBe('graded');
    expect(p.strength).toBe(5);
    expect(p.short).toBe('The boss fight');
    expect(p.promote).toEqual(['itch.io', 'Show HN']);
    expect(p.evidence.map((e) => [e.kind, e.ratio])).toEqual([['video', 5], ['search', undefined]]);
  });

  it('rejects a pitch without short, promote or scores', () => {
    const res = addPitches([good({ short: '' }), good({ promote: [] }), good({ scores: { entertaining: 4, useful: 3 } })], NOW);
    expect(res.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(res[0].reason).toMatch(/short/);
    expect(res[1].reason).toMatch(/promote/);
    expect(res[2].reason).toMatch(/scores/);
    expect(queryPitches('1=1')).toEqual([]);
  });

  it('rejects a pitch whose refs all fail to resolve', () => {
    const [r] = addPitches([good({ evidence: ['v:nope', 'q:nothing'] })], NOW);
    expect(r.status).toBe('rejected');
    expect(r.reason).toMatch(/evidence/);
  });

  it('drops an unknown ref but keeps the pitch', () => {
    const [r] = addPitches([good({ evidence: ['v:vid1', 'hn:missing'] })], NOW);
    expect(r.status).toBe('saved');
    expect(queryPitches(`id = ?`, [r.id])[0].evidence).toHaveLength(1);
  });

  it('accepts a ref to an old video that is no longer tracked', () => {
    seedVideo('old1', new Date(NOW.getTime() - DAY));
    const e = resolveRef('v:old1', NOW);
    expect(e).toMatchObject({ kind: 'video', ref: 'old1', url: 'https://www.youtube.com/watch?v=old1' });
    expect(e?.ratio).toBeUndefined();
  });

  it('resolves a comment ref to its video', () => {
    db.prepare(`INSERT INTO comment_requests (id, video_id, text, likes, published_at, fetched_at) VALUES ('c1', 'vid1', 'please make it', 4, ?, ?)`)
      .run(NOW.toISOString(), NOW.toISOString());
    expect(resolveRef('c:c1', NOW)).toMatchObject({ kind: 'request', url: 'https://www.youtube.com/watch?v=vid1&lc=c1', label: 'request: please make it' });
  });

  it('treats a same-title pitch within 30 days as a duplicate', () => {
    insertPitch(existing({ strength: 4 }));
    const [r] = addPitches([good({ title: 'ai AGENTS build a roguelike' })], NOW);
    expect(r.status).toBe('duplicate');
    expect(queryPitches('1=1')).toHaveLength(1);
  });

  it('marks a repeat with doubled strength as rising again', () => {
    insertPitch(existing({ strength: 2 }));
    vi.mocked(currentOutliers).mockReturnValue([outlier('vid1', 6)]);
    const [r] = addPitches([good()], NOW);
    expect(r.status).toBe('rising-again');
    expect(queryPitches(`id = ?`, [r.id])[0].risingAgain).toBe(true);
  });

  it('uses duplicateOf by id prefix', () => {
    insertPitch(existing({ title: 'Something else', strength: 4 }));
    const [r] = addPitches([good({ duplicateOf: 'abcdef12' })], NOW);
    expect(r.status).toBe('duplicate');
  });

  it('throws on input that is not an array', () => {
    expect(() => addPitches({ title: 'x' }, NOW)).toThrow('pitch file must be a JSON array');
  });
});
