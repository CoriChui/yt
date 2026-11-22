import { describe, it, expect } from 'vitest';
import { openDb, applySchema } from '../src/db.js';

const TABLES = [
  'channels', 'videos', 'snapshots', 'signals', 'pitches', 'own_videos',
  'quota_log', 'sends', 'runs', 'health_state',
];

describe('openDb', () => {
  it('creates every table', () => {
    const db = openDb(':memory:');
    const names = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all()
      .map((r) => (r as { name: string }).name);
    for (const t of TABLES) expect(names).toContain(t);
  });

  it('applying the schema twice does not throw', () => {
    const db = openDb(':memory:');
    expect(() => applySchema(db)).not.toThrow();
  });
});

describe('migrate', () => {
  it('adds the new columns to an old database', async () => {
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE pitches (
      id TEXT PRIMARY KEY, created_at TEXT, title TEXT, build TEXT, why_now TEXT, axes TEXT,
      evidence TEXT, effort_days REAL, trend_life_days REAL, strength REAL, status TEXT,
      scores TEXT, rank REAL, already_made TEXT, risk TEXT, rising_again INTEGER DEFAULT 0,
      sent_daily_at TEXT, sent_alert_at TEXT, sent_weekly_at TEXT);
      CREATE TABLE own_videos (id TEXT PRIMARY KEY, title TEXT, published_at TEXT);
      CREATE TABLE quota_log (at TEXT, pacific_day TEXT, method TEXT, units INTEGER);
      INSERT INTO quota_log VALUES ('2026-11-01T00:00:00Z', '2026-10-31', 'videos', 1);`);
    applySchema(db);
    const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols('pitches')).toEqual(expect.arrayContaining(['short', 'promote']));
    expect(cols('own_videos')).toEqual(expect.arrayContaining(['views', 'likes', 'comments']));
    expect(cols('quota_log')).toContain('source');
    expect(db.prepare('SELECT source FROM quota_log').get()).toEqual({ source: null });
    expect(() => applySchema(db)).not.toThrow();
  });

  it('creates the session tables', () => {
    const db = openDb(':memory:');
    const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((r) => r.name);
    for (const t of ['suggestions', 'comment_requests', 'comment_fetches', 'verdicts']) expect(names).toContain(t);
  });
});
