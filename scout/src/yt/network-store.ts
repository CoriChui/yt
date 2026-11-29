import { getDb } from '../db.js';
import { TRENDS_DEFAULTS, type TrendsConfig } from '../config.js';

/**
 * The channel network: channels that already proved they can break out (a sweep breakout or a chart outlier came from
 * them). The scout checks their new uploads each run (src/yt/network.ts). This file is the set itself and holds no API
 * calls, so the sweep can add channels without spending units.
 */

type NetworkCfg = TrendsConfig['network'];

const DAY = 86400_000;

export interface Member {
  channelId: string;
  videoId: string;
  title: string;
  joinedAt: string;
  lastFlagAt: string | null;
  lastCheckedAt: string | null;
}

export function members(): Member[] {
  return (getDb().prepare(`SELECT * FROM network_meta ORDER BY joined_at`).all() as Array<{
    channel_id: string; video_id: string; title: string; joined_at: string; last_flag_at: string | null; last_checked_at: string | null;
  }>).map((r) => ({
    channelId: r.channel_id, videoId: r.video_id, title: r.title, joinedAt: r.joined_at, lastFlagAt: r.last_flag_at, lastCheckedAt: r.last_checked_at,
  }));
}

/**
 * Adds channels with the video that brought each in. A channel already in the set keeps its first video; a watchlist
 * channel is already tracked and does not join. Then the set is pruned.
 */
export function joinNetwork(entries: Array<{ channelId: string; videoId: string; title: string }>, now: Date, cfg: NetworkCfg = TRENDS_DEFAULTS.network): number {
  const db = getDb();
  const watched = db.prepare(`SELECT 1 FROM channels WHERE id = ? AND origin = 'watchlist'`);
  const add = db.prepare(`INSERT OR IGNORE INTO network_meta (channel_id, video_id, title, joined_at) VALUES (?, ?, ?, ?)`);
  let added = 0;
  db.transaction(() => {
    for (const e of entries) {
      if (!e.channelId || watched.get(e.channelId)) continue;
      added += add.run(e.channelId, e.videoId, e.title, now.toISOString()).changes;
    }
  })();
  pruneNetwork(now, cfg);
  return added;
}

/** The quiet clock: the last flagged upload, else the day the channel joined. */
const quietSince = (m: { lastFlagAt: string | null; joinedAt: string }): string => m.lastFlagAt ?? m.joinedAt;

/**
 * A channel leaves after `quietDays` with no flagged upload. Over the cap, the oldest-quiet leave first. A channel leaving
 * takes its row in `channels` with it when that row was made for the network; videos already stored stay.
 */
export function pruneNetwork(now: Date, cfg: NetworkCfg = TRENDS_DEFAULTS.network): string[] {
  const all = members();
  const cutoff = now.getTime() - cfg.quietDays * DAY;
  const gone = new Set(all.filter((m) => Date.parse(quietSince(m)) < cutoff).map((m) => m.channelId));
  const rest = all.filter((m) => !gone.has(m.channelId)).sort((a, b) => Date.parse(quietSince(a)) - Date.parse(quietSince(b)));
  for (const m of rest.slice(0, Math.max(0, rest.length - cfg.cap))) gone.add(m.channelId);
  const db = getDb();
  db.transaction(() => {
    for (const id of gone) {
      db.prepare(`DELETE FROM network_meta WHERE channel_id = ?`).run(id);
      db.prepare(`DELETE FROM channels WHERE id = ? AND origin = 'network'`).run(id);
    }
  })();
  return [...gone];
}
