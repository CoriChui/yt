// Answers YouTube Data API calls from a "world" ({ search, channels, videos }), the same world the fake yt-dlp reads, so
// the two data paths see one YouTube. Used by the tests and by fake-scout.mjs.
const iso = s => `PT${Math.floor(s / 60)}M${s % 60}S`

export function apiAnswer(world, method, p) {
  const ids = String(p.id ?? '').split(',')
  if (method === 'search') {
    return { items: world.search.filter(s => !s.short).map(s => ({ id: { videoId: s.id }, snippet: { channelId: s.channel_id, channelTitle: s.channel, title: s.title } })) }
  }
  if (method === 'channels') {
    return { items: ids.filter(id => world.channels[id]).map(id => ({ id, snippet: { title: world.channels[id].title }, contentDetails: { relatedPlaylists: { uploads: `UU-${id}` } }, statistics: { subscriberCount: String(world.channels[id].followers), hiddenSubscriberCount: false } })) }
  }
  if (method === 'playlistItems' && p.playlistId.startsWith('UUSH')) {
    // the Shorts-only uploads playlist: UUSH + the channel id without its UC
    const c = world.channels[`UC${p.playlistId.slice(4)}`]
    if (p.videoId) return { items: (c?.shorts ?? []).filter(u => u.id === p.videoId).map(u => ({ id: u.id })) }
    return { items: (c?.shorts ?? []).slice(0, p.maxResults).map(u => ({ contentDetails: { videoId: u.id } })) }
  }
  if (method === 'playlistItems') {
    const id = p.playlistId.slice(3)
    return { items: world.channels[id].uploads.slice(0, p.maxResults).map(u => ({ contentDetails: { videoId: u.id } })) }
  }
  if (method === 'videos') {
    const all = Object.values(world.channels).flatMap(c => [...(c.uploads ?? []), ...(c.shorts ?? [])])
    const items = ids.flatMap(id => {
      const u = all.find(x => x.id === id)
      const h = Object.values(world.hashtags ?? {}).flat().find(x => x.id === id)
      if (h) return [{ id, snippet: { title: h.title, channelId: h.channel_id, channelTitle: h.channel, publishedAt: '2026-01-01T00:00:00Z', description: '' }, statistics: { viewCount: String(h.view_count) }, contentDetails: { duration: iso(h.duration) } }]
      const v = world.videos[id]
      const s = world.search.find(x => x.id === id)
      if (u) return [{ id, snippet: { title: u.title, publishedAt: '2026-01-01T00:00:00Z', description: '' }, statistics: { viewCount: String(u.view_count) }, contentDetails: { duration: iso(u.duration) } }]
      if (!v && !(s && String(p.part).includes('statistics') && !String(p.part).includes('snippet') && !s.short)) return []
      const d = v?.upload_date ?? '20260101'
      return [{ id, snippet: { title: s?.title, publishedAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T10:00:00Z`, description: v?.description ?? '' }, statistics: { viewCount: String(s?.true_views ?? s?.view_count), likeCount: String(v?.like_count), commentCount: String(v?.comment_count) }, contentDetails: { duration: iso(s?.duration ?? 0) } }]
    })
    return { items }
  }
  throw new Error(`unexpected method ${method}`)
}
