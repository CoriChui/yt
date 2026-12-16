// Channel feeds: the public Atom feed gives each recent video's upload date and views with no key and no quota.
// Long videos live in the UULF playlist, Shorts in UUSH, both at most 15 rows, newest first.

/** The feed URL for a channel id (UC...). `all` is the plain channel feed. */
export function feedUrl(channelId, format = 'long') {
  const rest = String(channelId).slice(2)
  if (format === 'shorts') return `https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${rest}`
  if (format === 'all') return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
  return `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${rest}`
}

const pick = (s, re) => re.exec(s)?.[1]

/** Rows {id, published_at (ISO), views} from a feed's XML. Regex only, the feed's shape is fixed. */
export function parseFeed(xml) {
  const rows = []
  for (const m of String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = pick(m[1], /<yt:videoId>([^<]+)<\/yt:videoId>/)
    const published = pick(m[1], /<published>([^<]+)<\/published>/)
    const views = pick(m[1], /<media:statistics[^>]*\sviews="(\d+)"/)
    const time = Date.parse(published)
    if (!id || !Number.isFinite(time) || views === undefined) continue
    rows.push({ id, published_at: new Date(time).toISOString(), views: Number(views) })
  }
  return rows
}

/** The parsed feed, or null when YouTube does not answer 200 (no such playlist, a block, or no network). */
export async function fetchFeed(channelId, format = 'long', { fetch = globalThis.fetch } = {}) {
  try {
    const res = await fetch(feedUrl(channelId, format))
    if (!res || res.status !== 200) return null
    return parseFeed(await res.text())
  } catch {
    return null
  }
}
