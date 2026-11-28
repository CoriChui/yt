import { loadSources, TRENDS_DEFAULTS, type Sources } from '../config.js';
import { getDb, getState, setState } from '../db.js';
import { YtHttpError, ytGet } from './api.js';
import { headroom, isStop } from './headroom.js';
import { members, pruneNetwork } from './network-store.js';
import { currentOutliers, insertVideo, snapshotVideos, upsertChannels, type Outlier } from './watchlist.js';

/**
 * Checks the network's channels (src/yt/network-store.ts) for new uploads, with no search: each channel's uploads list is
 * 1 unit, once per `checkEveryHours`, and the videos it finds get their first views reading (1 unit per 50). A channel's
 * first check reads its last 20 uploads, so there is a baseline. The upload flags come from `currentOutliers`, the same
 * scoring the watchlist uses.
 */

const UPLOADS = 20;
const HOUR = 3600_000;

interface YtPlaylistItem {
  snippet?: { title?: string };
  contentDetails?: { videoId?: string; videoPublishedAt?: string };
}

export interface NetworkRun { members: number; checked: number; newVideos: number; flagged: number; units: number }

export async function collectNetwork(now = new Date(), sources: Sources = loadSources(), onNote: (n: string) => void = () => {}): Promise<NetworkRun> {
  const cfg = sources.trends?.network ?? TRENDS_DEFAULTS.network;
  const db = getDb();
  const started = new Date().toISOString();
  pruneNetwork(now, cfg);
  const all = members();

  // channels the sweep or the charts named but the scout has not read yet need their uploads list id and subscribers first
  const known = new Set((db.prepare(`SELECT id FROM channels WHERE uploads_playlist IS NOT NULL`).all() as Array<{ id: string }>).map((r) => r.id));
  const unread = all.map((m) => m.channelId).filter((id) => !known.has(id));
  try {
    if (unread.length) await upsertChannels(unread, 'network', now);
  } catch (e) {
    if (!isStop(e)) throw e;
    onNote(`channel details stopped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const lists = new Map((db.prepare(`SELECT id, uploads_playlist FROM channels WHERE uploads_playlist IS NOT NULL`).all() as Array<{ id: string; uploads_playlist: string }>).map((r) => [r.id, r.uploads_playlist]));
  const due = all
    .filter((m) => lists.has(m.channelId) && (!m.lastCheckedAt || now.getTime() - Date.parse(m.lastCheckedAt) >= cfg.checkEveryHours * HOUR))
    .sort((a, b) => (a.lastCheckedAt ?? '').localeCompare(b.lastCheckedAt ?? ''));

  const exists = db.prepare(`SELECT 1 FROM videos WHERE id = ?`);
  const checked = db.prepare(`UPDATE network_meta SET last_checked_at = ? WHERE channel_id = ?`);
  const fresh: string[] = [];
  let done = 0;
  let failed = 0;
  for (const m of due) {
    if (headroom(now) < 5) {
      onNote(`network checked ${done} of ${due.length} due channels, then the day's budget reserve was reached`);
      break;
    }
    try {
      const data = await ytGet<{ items?: YtPlaylistItem[] }>('playlistItems', {
        part: 'snippet,contentDetails', playlistId: lists.get(m.channelId)!, maxResults: UPLOADS,
      }, { source: 'network' });
      for (const it of data.items ?? []) {
        const id = it.contentDetails?.videoId;
        const publishedAt = it.contentDetails?.videoPublishedAt;
        if (!id || !publishedAt) continue;
        if (!exists.get(id)) fresh.push(id);
        insertVideo({ id, channelId: m.channelId, title: it.snippet?.title ?? '', publishedAt });
      }
    } catch (e) {
      if (isStop(e)) {
        onNote(`network checked ${done} of ${due.length} due channels: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
      if (!(e instanceof YtHttpError)) throw e;
      failed++;
    }
    checked.run(now.toISOString(), m.channelId);
    done++;
  }
  if (failed) onNote(`${failed} network channels could not be read`);
  try {
    await snapshotVideos(fresh, now, { source: 'network' });
  } catch (e) {
    if (!isStop(e)) throw e;
    onNote(`first readings stopped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const flags = networkFlags(now, cfg.minRatio);
  const mark = db.prepare(`UPDATE network_meta SET last_flag_at = ? WHERE channel_id = ?`);
  for (const id of new Set(flags.map((f) => f.channelId))) mark.run(now.toISOString(), id);
  const units = (db.prepare(`SELECT COALESCE(SUM(units), 0) AS u FROM quota_log WHERE source = 'network' AND at >= ?`).get(started) as { u: number }).u;
  const run = { members: all.length, checked: done, newVideos: fresh.length, flagged: flags.length, units };
  if (done) setState(NETWORK_STATE, JSON.stringify({ at: now.toISOString(), ...run }));
  return run;
}

export const NETWORK_STATE = 'network_status';

/** The last run that checked any channel: when, how many it checked and the units it spent. Null before the first. */
export function networkStatus(): (NetworkRun & { at: string }) | null {
  const raw = getState(NETWORK_STATE);
  try {
    return raw ? (JSON.parse(raw) as NetworkRun & { at: string }) : null;
  } catch {
    return null;
  }
}

export interface NetworkFlag extends Outlier {
  /** The video that brought the channel into the network. */
  joinedVia: string;
  joinedAt: string;
}

/** Uploads from network channels that beat the channel's usual views, other than the video that brought it in. Best first. */
export function networkFlags(now: Date, minRatio = TRENDS_DEFAULTS.network.minRatio): NetworkFlag[] {
  const meta = new Map(members().map((m) => [m.channelId, m]));
  const out: NetworkFlag[] = [];
  for (const o of currentOutliers(minRatio, now)) {
    const m = meta.get(o.channelId);
    if (!m || m.videoId === o.videoId || o.isShort) continue;
    out.push({ ...o, joinedVia: m.title, joinedAt: m.joinedAt });
  }
  return out.sort((a, b) => b.ratio - a.ratio);
}
