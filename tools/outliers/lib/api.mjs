// The YouTube Data API path of the outlier finder. This tool never holds a key and never counts quota: when the
// scout starts it, the scout keeps an IPC channel open and answers each call itself through its own budget guard and
// quota log (scout/src/yt/broker.ts). Without that channel (plain `yt outliers`), there is no API path and yt-dlp runs.

/** Why the API could not be used: the reason is one of nokey, budget, quota, http, network, unavailable. */
export class ApiUnavailable extends Error {
  constructor(reason, message) {
    super(message)
    this.reason = reason
  }
}

const WHY = {
  nokey: 'no YouTube API key (Keychain item youtube-api-key, or YOUTUBE_API_KEY in the scout)',
  budget: 'the daily YouTube API budget is spent',
  quota: 'YouTube says the API quota is used up for today',
  unavailable: 'not started by the scout, which owns the API quota counter',
}
export const whyText = (reason, message) => WHY[reason] ?? message ?? reason

/** ISO 8601 duration (PT1H2M3S, P1DT2H) to seconds. */
export function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(iso ?? ''))
  if (!m) return null
  const [d, h, min, s] = [m[1], m[2], m[3], m[4]].map(x => Number(x ?? 0))
  return d * 86400 + h * 3600 + min * 60 + s
}

const count = v => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))

/** What yt-dlp's video page gives (upload_date, likes, comments, description start), from a videos.list item. */
export function detailFromApi(item) {
  const out = {}
  const at = item?.snippet?.publishedAt
  if (typeof at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(at)) out.upload_date = at.slice(0, 10).replaceAll('-', '')
  const likes = count(item?.statistics?.likeCount)
  const comments = count(item?.statistics?.commentCount)
  if (likes !== undefined) out.like_count = likes
  if (comments !== undefined) out.comment_count = comments
  out.description = String(item?.snippet?.description ?? '').slice(0, 300)
  return out
}

/** A channel-listing entry (id, title, views, seconds) from a videos.list item. */
export function entryFromApi(item) {
  return { id: item.id, title: item.snippet?.title, view_count: count(item.statistics?.viewCount), duration: parseIsoDuration(item.contentDetails?.duration) ?? undefined }
}

const chunks = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

/** The client the scout's IPC channel gives, or null when there is none. calls counts the units spent (every call here costs 1). */
export function connectApi(proc = process) {
  if (typeof proc.send !== 'function') return null
  const waiting = new Map()
  let next = 1
  proc.on('message', m => {
    const w = m && m.type === 'yt-api-reply' ? waiting.get(m.id) : null
    if (!w) return
    waiting.delete(m.id)
    // a refused or unanswered call costs nothing; the rest cost 1 unit each
    if (m.ok || m.reason === 'http' || m.reason === 'quota' || m.reason === 'network') api.calls++
    if (m.ok) w.resolve(m.data)
    else w.reject(new ApiUnavailable(m.reason ?? 'http', m.message ?? 'the YouTube API call failed'))
  })
  proc.on('disconnect', () => {
    for (const w of waiting.values()) w.reject(new ApiUnavailable('unavailable', WHY.unavailable))
    waiting.clear()
  })
  const api = {
    calls: 0,
    get(method, params) {
      return new Promise((resolve, reject) => {
        const id = next++
        waiting.set(id, { resolve, reject })
        try {
          proc.send({ type: 'yt-api', id, method, params })
        } catch (e) {
          waiting.delete(id)
          reject(new ApiUnavailable('unavailable', e.message))
        }
      })
    },
    close() {
      if (proc.connected) proc.disconnect()
    },
  }
  return api
}

/** videos.list for many ids, 50 a call. Returns a Map id -> item; ids YouTube leaves out (private, deleted) are not in it. */
export async function fetchVideos(api, ids, part) {
  const items = new Map()
  for (const batch of chunks([...new Set(ids)], 50)) {
    const r = await api.get('videos', { part, id: batch.join(',') })
    for (const it of r?.items ?? []) items.set(it.id, it)
  }
  return items
}

/** channels.list for many channel ids, 50 a call. Map id -> { channel, followers, uploads }. */
export async function fetchChannels(api, ids) {
  const out = new Map()
  for (const batch of chunks([...new Set(ids)], 50)) {
    const r = await api.get('channels', { part: 'snippet,contentDetails,statistics', id: batch.join(',') })
    for (const c of r?.items ?? []) {
      const hidden = c.statistics?.hiddenSubscriberCount
      out.set(c.id, { channel: c.snippet?.title, followers: hidden ? null : count(c.statistics?.subscriberCount) ?? null, uploads: c.contentDetails?.relatedPlaylists?.uploads })
    }
  }
  return out
}

/** The newest `limit` video ids of an uploads playlist (one call, up to 50). A missing playlist gives []. */
export async function fetchUploadIds(api, playlistId, limit) {
  const r = await api.get('playlistItems', { part: 'contentDetails', playlistId, maxResults: Math.min(50, Math.max(1, limit)) })
  return (r?.items ?? []).map(i => i.contentDetails?.videoId).filter(Boolean)
}
