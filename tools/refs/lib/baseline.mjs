// The outlier multiple: a video's views over its channel's usual views. The usual is the median of the channel's recent
// videos of the same format, leaving out the hit, other hits, and videos too new to have collected their views.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { channelCacheFile, writeJsonAtomic } from '../../outliers/lib/cache.mjs'
import { isLongForm, median } from '../../outliers/lib/score.mjs'
import { runYtdlp } from '../../outliers/lib/ytdlp.mjs'
import { refsConfig, sharedDir } from './paths.mjs'

const DEFAULTS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'defaults.json')
const DAY = 24 * 3600 * 1000
// Without feed dates, the newest uploads are the ones skipped.
const COUNT_SKIP = 5

/**
 * hit: {id, view_count}. format: 'long' (default) or 'shorts'. listing: the channel's entries, newest first ({id, view_count, duration}); for Shorts it is the
 * Shorts listing. feed: parseFeed rows or null. otherHits: ids of the study's other hits. cfg: refs.proven (refsConfig(config).proven).
 */
export function multipleOf({ hit, listing, feed = null, otherHits = new Set(), now = Date.now(), cfg, format = 'long' }) {
  const gone = new Set([hit.id, ...otherHits])
  // Positional skips count the hit and the other hits too: they are among the newest uploads the feed lists.
  let entries = listing.filter(e => (format === 'shorts' ? Number.isFinite(e.view_count) : isLongForm(e)))
  let age_skip
  if (feed?.length) {
    const cutoff = now - cfg.baselineSkipDays * DAY
    const young = new Set(feed.filter(r => Date.parse(r.published_at) > cutoff).map(r => r.id))
    if (young.size === feed.length) {
      entries = entries.slice(feed.length)
      age_skip = 'feed-capped'
    } else {
      entries = entries.filter(e => !young.has(e.id))
      age_skip = 'feed'
    }
  } else {
    entries = entries.slice(COUNT_SKIP)
    age_skip = 'count'
  }
  entries = entries.filter(e => !gone.has(e.id))
  const used = entries.slice(0, cfg.baselineVideos)
  if (used.length < cfg.baselineMin) return { multiple: null, why: `baseline under ${cfg.baselineMin} videos` }
  const m = median(used.map(e => e.view_count))
  if (m < cfg.baselineFloor) return { multiple: null, why: `baseline median under ${cfg.baselineFloor} views` }
  return { multiple: hit.view_count / m, median: m, videos: used.length, age_skip }
}

/** The ranking key: log scale, capped so one freak channel does not own the list. */
export const rankKey = (multiple, cap) => Math.log10(Math.min(multiple, cap))

const WEEK = 7 * DAY
const sha12 = x => crypto.createHash('sha256').update(x).digest('hex').slice(0, 12)

// A cache file read only while it is under 7 days old (the scout's rule); older ones are fetched again.
function freshJson(file, now) {
  try {
    if (now - fs.statSync(file).mtimeMs > WEEK) return null
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Where the scout (yt outliers) leaves a channel's listing, and the limit it used. Same keys as outliers.mjs and shorts.mjs. */
export function searchCacheFile(config, cacheDir, channelId, format) {
  const o = config?.outliers ?? JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8')).outliers
  const cfg = { ...JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8')).outliers, ...o }
  if (format === 'shorts') {
    const limit = Math.min(50, cfg.shortsSample + cfg.shortsSkipNewest + 1)
    return path.join(cacheDir, `shorts-${sha12(`${channelId}:${limit}`)}.json`)
  }
  return channelCacheFile(cacheDir, `https://www.youtube.com/channel/${channelId}`, cfg.channelSample + cfg.skipNewest)
}

/**
 * A channel's listing: a search cache file first (the scout's, under 7 days old), else one yt-dlp call kept in
 * sharedDir/listings for 7 days. format 'long' reads /videos, 'shorts' reads /shorts. spawn is the runYtdlp seam.
 * Null when nothing came back.
 */
export function listingOf({ config, channelId, format = 'long', cacheDirs = [], ytdlpBin = 'yt-dlp', spawn, log, now = Date.now() }) {
  const cfg = refsConfig(config).proven
  for (const dir of cacheDirs) {
    const d = freshJson(searchCacheFile(config, dir, channelId, format), now)
    if (d?.entries?.length) return d
  }
  const end = cfg.baselineVideos + 15
  const file = path.join(sharedDir(config), 'listings', `${format}-${sha12(`${channelId}:${end}`)}.json`)
  const hit = freshJson(file, now)
  if (hit) return hit
  const target = `https://www.youtube.com/channel/${channelId}/${format === 'shorts' ? 'shorts' : 'videos'}`
  const r = runYtdlp(ytdlpBin, ['--flat-playlist', '-J', '--playlist-end', String(end)], target, { spawn, spawnOpts: { encoding: 'utf8', maxBuffer: 1 << 26 }, ...(log ? { log } : {}) })
  if (r.error || r.status !== 0) return null
  let d
  try {
    d = JSON.parse(r.stdout)
  } catch {
    return null
  }
  const out = {
    channel: d.channel ?? d.title ?? null,
    followers: d.channel_follower_count ?? null,
    entries: (d.entries ?? []).map(e => ({ id: e.id, title: e.title, view_count: e.view_count, duration: e.duration })),
  }
  writeJsonAtomic(file, out)
  return out
}
