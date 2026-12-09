import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dataDir } from './channel.js';

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY, title TEXT, subs INTEGER, uploads_playlist TEXT, avg_views INTEGER,
  origin TEXT CHECK(origin IN ('watchlist','discovered','network')), added_at TEXT
);
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY, channel_id TEXT, title TEXT, published_at TEXT,
  duration_s INTEGER, is_short INTEGER, track_until TEXT, gone INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS videos_channel ON videos(channel_id);
CREATE TABLE IF NOT EXISTS snapshots (
  video_id TEXT, at TEXT, views INTEGER, likes INTEGER, comments INTEGER,
  PRIMARY KEY(video_id, at)
);
-- One row each time a tracked video's title or thumbnail changed. prev_at is the last snapshot before the change was seen, so the
-- change happened between prev_at and at. Written only on a change (src/yt/packaging.ts).
CREATE TABLE IF NOT EXISTS packaging_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT, at TEXT, prev_at TEXT,
  kind TEXT CHECK(kind IN ('title','thumbnail','both')),
  old_title TEXT, new_title TEXT, old_thumb_url TEXT, new_thumb_url TEXT,
  old_thumb_hash TEXT, new_thumb_hash TEXT, thumb_distance INTEGER
);
CREATE INDEX IF NOT EXISTS packaging_changes_video ON packaging_changes(video_id, at);
CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY, source TEXT, url TEXT, title TEXT, score REAL, tier TEXT,
  first_seen TEXT, last_seen TEXT
);
CREATE INDEX IF NOT EXISTS signals_source ON signals(source, last_seen);
CREATE TABLE IF NOT EXISTS pitches (
  id TEXT PRIMARY KEY, created_at TEXT, title TEXT, build TEXT, why_now TEXT, axes TEXT,
  evidence TEXT, effort_days REAL, trend_life_days REAL, strength REAL, status TEXT,
  scores TEXT, rank REAL, already_made TEXT, risk TEXT, rising_again INTEGER DEFAULT 0,
  sent_daily_at TEXT, sent_alert_at TEXT, sent_weekly_at TEXT
);
CREATE TABLE IF NOT EXISTS own_videos (id TEXT PRIMARY KEY, title TEXT, published_at TEXT);
CREATE TABLE IF NOT EXISTS quota_log (at TEXT, pacific_day TEXT, method TEXT, units INTEGER);
CREATE INDEX IF NOT EXISTS quota_day ON quota_log(pacific_day);
CREATE TABLE IF NOT EXISTS sends (kind TEXT, slot TEXT, sent_at TEXT, PRIMARY KEY(kind, slot));
CREATE TABLE IF NOT EXISTS runs (at TEXT, collector TEXT, ok INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS health_state (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS suggestions (
  query TEXT, suggestion TEXT, first_seen TEXT, last_seen TEXT, PRIMARY KEY(query, suggestion)
);
CREATE TABLE IF NOT EXISTS comment_requests (
  id TEXT PRIMARY KEY, video_id TEXT, text TEXT, likes INTEGER, published_at TEXT, fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS comment_fetches (video_id TEXT PRIMARY KEY, fetched_at TEXT);
CREATE TABLE IF NOT EXISTS verdicts (pitch_id TEXT, verdict TEXT, reason TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS verdicts_pitch ON verdicts(pitch_id, at);
CREATE TABLE IF NOT EXISTS own_analytics (
  video_id TEXT PRIMARY KEY, views INTEGER, minutes REAL, avg_view_s REAL, avg_pct REAL,
  subs_gained INTEGER, subs_lost INTEGER, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS own_retention (
  video_id TEXT, ratio REAL, watch_ratio REAL, relative REAL, PRIMARY KEY(video_id, ratio)
);
CREATE TABLE IF NOT EXISTS own_traffic (video_id TEXT, source TEXT, views INTEGER, minutes REAL, PRIMARY KEY(video_id, source));
CREATE TABLE IF NOT EXISTS own_reach (video_id TEXT, day TEXT, impressions INTEGER, ctr REAL, PRIMARY KEY(video_id, day));
CREATE TABLE IF NOT EXISTS reach_reports (id TEXT PRIMARY KEY, downloaded_at TEXT);
CREATE TABLE IF NOT EXISTS packaging_outliers (
  id TEXT PRIMARY KEY, title TEXT, channel TEXT, views INTEGER, channel_median INTEGER, score REAL,
  upload_date TEXT, queries TEXT, imported_at TEXT, source TEXT
);
CREATE TABLE IF NOT EXISTS sweeps (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT, finished_at TEXT,
  status TEXT, reason TEXT, units INTEGER, searches INTEGER, kept INTEGER);
CREATE TABLE IF NOT EXISTS sweep_breakouts (sweep_id INTEGER, video_id TEXT, title TEXT, channel TEXT, subs INTEGER,
  views INTEGER, score REAL, upload_date TEXT, queries TEXT, PRIMARY KEY (sweep_id, video_id));
CREATE TABLE IF NOT EXISTS chart_videos (
  video_id TEXT, region TEXT, category TEXT, rank INTEGER, channel_id TEXT, channel_title TEXT, title TEXT,
  published_at TEXT, views INTEGER, duration_s INTEGER, is_short INTEGER, ratio REAL, seen_at TEXT,
  PRIMARY KEY (video_id, region, category)
);
CREATE INDEX IF NOT EXISTS chart_videos_seen ON chart_videos(seen_at);
CREATE TABLE IF NOT EXISTS channel_baselines (
  channel_id TEXT PRIMARY KEY, subs INTEGER, avg_views INTEGER, videos TEXT, fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS network_meta (
  channel_id TEXT PRIMARY KEY, video_id TEXT, title TEXT, joined_at TEXT, last_flag_at TEXT, last_checked_at TEXT
);
CREATE TABLE IF NOT EXISTS signal_searches (
  query TEXT PRIMARY KEY, source TEXT, added_at TEXT, expires_at TEXT, discovery_at TEXT
);
`;

/** Columns added after the first release; created on old databases by `migrate`. */
const ADDED_COLUMNS: Array<[table: string, column: string, type: string]> = [
  ['pitches', 'short', 'TEXT'],
  ['pitches', 'promote', 'TEXT'],
  ['own_videos', 'views', 'INTEGER'],
  ['own_videos', 'likes', 'INTEGER'],
  ['own_videos', 'comments', 'INTEGER'],
  ['pitches', 'packaging', 'TEXT'],
  ['pitches', 'video_id', 'TEXT'],
  ['own_videos', 'duration_s', 'INTEGER'],
  // who spent the units: 'sweep' for the YouTube sweep's calls, null for everything else (and every older row)
  ['quota_log', 'source', 'TEXT'],
  // the channel behind a sweep breakout, so it can join the channel network
  ['sweep_breakouts', 'channel_id', 'TEXT'],
  // the thumbnail as last seen: its url, a perceptual hash (16 hex) and when it was last downloaded and hashed
  ['videos', 'thumb_url', 'TEXT'],
  ['videos', 'thumb_hash', 'TEXT'],
  ['videos', 'thumb_checked_at', 'TEXT'],
];

/** The channels table on a database made before the network origin: its CHECK refuses 'network'. */
const CHANNELS_COLUMNS = 'id, title, subs, uploads_playlist, avg_views, origin, added_at';

function allowNetworkOrigin(db: Db): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'channels'`).get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'network'")) return;
  db.transaction(() => {
    db.exec(`ALTER TABLE channels RENAME TO channels_old;
      CREATE TABLE channels (
        id TEXT PRIMARY KEY, title TEXT, subs INTEGER, uploads_playlist TEXT, avg_views INTEGER,
        origin TEXT CHECK(origin IN ('watchlist','discovered','network')), added_at TEXT
      );
      INSERT INTO channels (${CHANNELS_COLUMNS}) SELECT ${CHANNELS_COLUMNS} FROM channels_old;
      DROP TABLE channels_old;`);
  })();
}

export function migrate(db: Db): void {
  allowNetworkOrigin(db);
  for (const [table, column, type] of ADDED_COLUMNS) {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

export function applySchema(db: Db): void {
  db.exec(SCHEMA);
  migrate(db);
}

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  applySchema(db);
  return db;
}

let current: Db | null = null;

export function getDb(): Db {
  if (!current) current = openDb(join(dataDir(), 'scout.db'));
  return current;
}

export function setDbForTests(db: Db): void {
  current = db;
}

export function getState(key: string): string | null {
  const row = getDb().prepare(`SELECT value FROM health_state WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setState(key: string, value: string | null): void {
  if (value === null) getDb().prepare(`DELETE FROM health_state WHERE key = ?`).run(key);
  else getDb().prepare(`INSERT INTO health_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
}
