// The Shorts mode of the outlier finder (config "format": "shorts"): Shorts that beat their own channel's usual Shorts.
// Hits come from searches and hashtag pages. A hashtag page gives ids only, so views, channel and length come from the
// API (videos.list, 50 ids a call) or, with no API, from one polite yt-dlp page a video. The baseline is the median of
// the channel's Shorts-only playlist (UUSH + the channel id without its UC), through the API only: no API, no baseline.
// The caller passes a ctx with its yt-dlp calls, API client, cache rules and route counters, so this file holds no state.
import fs from 'node:fs'
import path from 'node:path'

import { ApiUnavailable, detailFromApi, entryFromApi, fetchChannels, fetchUploadIds, fetchVideos, parseIsoDuration } from './api.mjs'
import { writeJsonAtomic } from './cache.mjs'
import { videoDetail } from './detail.mjs'
import { mapLimit, politeArgs } from './polite.mjs'
import { baseline } from './score.mjs'

/** The id of a channel's Shorts-only uploads playlist, or null for an id that is not a channel id. */
export const shortsPlaylist = channelId => (/^UC[\w-]{10,}$/.test(String(channelId ?? '')) ? `UUSH${channelId.slice(2)}` : null)

/** The page of a hashtag's Shorts. */
export const hashtagUrl = tag => `https://www.youtube.com/hashtag/${encodeURIComponent(String(tag).replace(/^#/, ''))}/shorts`

const count = v => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))
const lacking = h => !Number.isFinite(h.view_count) || !Number.isFinite(h.duration) || !h.channel_id
const mergeInfo = (h, info) => {
  for (const k of ['title', 'channel', 'channel_id', 'view_count', 'duration']) if ((h[k] === undefined || h[k] === null || h[k] === '') && info[k] !== undefined) h[k] = info[k]
}

function infoFromApi(item) {
  return { title: item.snippet?.title, channel: item.snippet?.channelTitle, channel_id: item.snippet?.channelId, view_count: count(item.statistics?.viewCount), duration: parseIsoDuration(item.contentDetails?.duration) ?? undefined }
}
function infoFromYtdlp(v) {
  return { title: v.title, channel: v.channel ?? v.uploader, channel_id: v.channel_id, view_count: count(v.view_count), duration: count(v.duration) }
}

/** One hashtag's Shorts (ids, maybe titles), cached like a search. Null when yt-dlp was refused. */
export function hashtagHits(ctx, tag, perQuery) {
  const file = path.join(ctx.cacheDir, `hashtag-${ctx.key(`${tag}:${perQuery}`)}.json`)
  const d = ctx.freshVideo(file, 7) ? JSON.parse(fs.readFileSync(file, 'utf8')) : ctx.ytdlp(['--flat-playlist', '-J', '--playlist-end', String(perQuery)], hashtagUrl(tag))
  if (!d) return null
  writeJsonAtomic(file, d)
  return (d.entries ?? []).filter(e => e?.id).slice(0, perQuery).map(e => ({ id: e.id, title: e.title, channel: e.channel, channel_id: e.channel_id, view_count: e.view_count, duration: e.duration, query: `#${String(tag).replace(/^#/, '')}` }))
}

/**
 * Gives every hit its views, length, channel and title. Order: the cache, the API (videos.list, 50 a call), then yt-dlp
 * one page a video (polite: a pause, a cap on calls side by side, a stop after giveUpAfter refusals in a row).
 * Returns { api, ytdlp, failed, gaveUp, reason } counts.
 */
export async function fillHits(ctx, hits, giveUpAfter = 5) {
  const out = { api: 0, ytdlp: 0, failed: 0, gaveUp: false, reason: '' }
  const need = new Map()
  for (const h of hits.filter(lacking)) if (!need.has(h.id)) need.set(h.id, [])
  for (const h of hits.filter(lacking)) need.get(h.id).push(h)
  const apply = (id, info) => {
    for (const h of need.get(id) ?? []) mergeInfo(h, info)
  }
  const cacheOf = id => path.join(ctx.cacheDir, `short2-${id}.json`)
  const detailOf = id => path.join(ctx.cacheDir, `video2-${id}.json`)
  for (const id of [...need.keys()]) {
    if (ctx.freshVideo(cacheOf(id), 30)) {
      apply(id, JSON.parse(fs.readFileSync(cacheOf(id), 'utf8')))
      need.delete(id)
    }
  }
  if (need.size && ctx.route.api) {
    try {
      const items = await fetchVideos(ctx.route.api, [...need.keys()], 'snippet,statistics,contentDetails')
      for (const id of [...need.keys()]) {
        const it = items.get(id)
        if (!it) continue // private or deleted: yt-dlp would not see it either
        const info = infoFromApi(it)
        writeJsonAtomic(cacheOf(id), info)
        if (!ctx.freshVideo(detailOf(id), 30)) writeJsonAtomic(detailOf(id), detailFromApi(it))
        apply(id, info)
        need.delete(id)
        out.api++
        ctx.route.detailsApi++
      }
      // what the API answered without is gone for good: do not ask yt-dlp for it
      for (const id of [...need.keys()]) if (!items.has(id)) need.delete(id)
    } catch (e) {
      ctx.apiDown(e)
    }
  }
  if (need.size && !ctx.budgetStopped()) {
    let streak = 0
    const ids = [...need.keys()]
    await mapLimit(ids, ctx.polite.maxParallel, async id => {
      const r = await ctx.runDlp(['-J', '--skip-download', ...politeArgs(ctx.polite, { perVideo: true })], `https://www.youtube.com/watch?v=${id}`)
      let v = null
      if (r.status === 0) {
        try { v = JSON.parse(r.stdout) } catch { v = null }
      }
      if (!v) {
        streak++
        out.failed++
        out.reason = ctx.reasonOf(r.stderr)
        return
      }
      streak = 0
      const info = infoFromYtdlp(v)
      writeJsonAtomic(cacheOf(id), info)
      if (!ctx.freshVideo(detailOf(id), 30)) writeJsonAtomic(detailOf(id), videoDetail(v))
      apply(id, info)
      out.ytdlp++
      ctx.route.detailsYtdlp++
    }, { stop: () => streak >= giveUpAfter })
    out.gaveUp = streak >= giveUpAfter
  }
  return out
}

const shortsFile = (ctx, id, limit) => path.join(ctx.cacheDir, `shorts-${ctx.key(`${id}:${limit}`)}.json`)

/**
 * Every channel's Shorts listing, newest first, for the baseline: the cache (7 days), then the API (channels.list for
 * subscribers, the UUSH playlist, then videos.list for views and lengths). A channel with no Shorts playlist (the API
 * answers 404) gets { none: true }. Without the API, uncached channels are missing from the map.
 */
export async function shortsListings(ctx, ids, limit) {
  const out = new Map()
  const pending = []
  for (const id of ids) {
    const file = shortsFile(ctx, id, limit)
    if (ctx.fresh(file, 7)) out.set(id, JSON.parse(fs.readFileSync(file, 'utf8')))
    else if (shortsPlaylist(id)) pending.push(id)
  }
  if (!pending.length || !ctx.route.api) return out
  try {
    const info = await fetchChannels(ctx.route.api, pending)
    const lists = new Map()
    for (const id of pending) {
      try {
        lists.set(id, await fetchUploadIds(ctx.route.api, shortsPlaylist(id), limit))
      } catch (e) {
        if (!(e instanceof ApiUnavailable) || e.reason !== 'http') throw e
        lists.set(id, null)
      }
    }
    const items = await fetchVideos(ctx.route.api, [...lists.values()].flat().filter(Boolean), 'contentDetails,statistics')
    for (const [id, vids] of lists) {
      const entries = (vids ?? []).map(v => items.get(v)).filter(Boolean).map(entryFromApi)
      const rec = { followers: info.get(id)?.followers ?? null, entries, none: vids === null || !entries.length }
      writeJsonAtomic(shortsFile(ctx, id, limit), rec)
      out.set(id, rec)
      ctx.route.channelsApi++
    }
  } catch (e) {
    ctx.apiDown(e)
  }
  return out
}

/**
 * Baselines per channel: the median views of its Shorts, leaving out the hits of that channel and the skipNewest newest
 * ones, with at least minVideos left. Returns { baselines: Map(channel_id -> {median, videos, followers} | null), followers }.
 */
export function shortsBaselines(listings, hits, { skipNewest = 3, minVideos = 6 } = {}) {
  const baselines = new Map()
  const followers = new Map()
  for (const [id, c] of listings) followers.set(id, c.followers ?? null)
  const ids = new Set(hits.map(h => h.channel_id).filter(Boolean))
  for (const id of ids) {
    const c = listings.get(id)
    const exclude = new Set(hits.filter(h => h.channel_id === id).map(h => h.id))
    const b = c && !c.none ? baseline(c.entries, { skipNewest, exclude, minVideos, minSec: 0 }) : null
    baselines.set(id, b ? { ...b, followers: c.followers } : null)
  }
  return { baselines, followers }
}

/**
 * Keeps only hits that really are Shorts. A hit in the channel's fetched Shorts list is one for free. Any other is asked
 * of the API: playlistItems.list on the channel's UUSH playlist with the videoId (part=id, 1 unit); no item means a long
 * video. The answer is cached 30 days with the video details. Without the API (none, or it gave up part-way) a hit stays
 * on the duration cap alone and is counted as unchecked.
 * Returns { long: Set of ids, unchecked: Set of ids, checked: number of API calls }.
 */
export async function verifyShorts(ctx, hits, listings) {
  const out = { long: new Set(), unchecked: new Set(), checked: 0 }
  const seen = new Set()
  for (const h of hits) {
    if (seen.has(h.id)) continue
    seen.add(h.id)
    const listed = listings.get(h.channel_id)?.entries?.some(e => e.id === h.id)
    if (listed) continue
    const file = path.join(ctx.cacheDir, `isshort-${h.id}.json`)
    if (ctx.freshVideo(file, 30)) {
      if (!JSON.parse(fs.readFileSync(file, 'utf8')).short) out.long.add(h.id)
      continue
    }
    const playlist = shortsPlaylist(h.channel_id)
    if (!ctx.route.api || !playlist) {
      out.unchecked.add(h.id)
      continue
    }
    try {
      const r = await ctx.route.api.get('playlistItems', { part: 'id', playlistId: playlist, videoId: h.id, maxResults: 1 })
      out.checked++
      const short = (r?.items ?? []).length > 0
      writeJsonAtomic(file, { short })
      if (!short) out.long.add(h.id)
    } catch (e) {
      if (e instanceof ApiUnavailable && e.reason === 'http') {
        // no Shorts playlist for this channel: its video is not a Short
        writeJsonAtomic(file, { short: false })
        out.long.add(h.id)
      } else {
        ctx.apiDown(e)
        out.unchecked.add(h.id)
      }
    }
  }
  return out
}
