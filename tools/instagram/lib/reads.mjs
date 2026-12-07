// The reads: who is logged in, and one post's numbers. Both return { lines, data }.
import { expiryLine } from './client.mjs'

export async function whoami(client) {
  const id = await client.userId()
  const d = await client.graph(id, { params: { fields: 'username,name,media_count,followers_count' } })
  if (!d.username) throw new Error('Instagram sent no account; run yt instagram login')
  const lines = [`@${d.username} | ${id} | posts ${d.media_count ?? '?'} | followers ${d.followers_count ?? '?'}`, expiryLine(client.times(), client.now())]
  return { lines, data: { username: d.username, id, mediaCount: d.media_count, followers: d.followers_count } }
}

/** The account id the posting calls use, with its name. */
export async function accountId(client) {
  const w = await whoami(client)
  return { id: w.data.id, username: w.data.username }
}

/** Reel insights. plays is gone from the API; views replaced it. */
export const METRICS = ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time']

export async function stats(client, mediaId) {
  const ask = (metric) => client.graph(`${mediaId}/insights`, { params: { metric } })
  let rows
  const missing = []
  try {
    rows = (await ask(METRICS.join(','))).data ?? []
  } catch (e) {
    if (e.code === 190) throw e
    // one metric the post or the login does not allow fails the whole call: ask for each alone
    rows = []
    for (const m of METRICS) {
      try {
        rows.push(...((await ask(m)).data ?? []))
      } catch (err) {
        if (err.code === 190) throw err
        missing.push(`${m} (${err.message.replace(/^Instagram said /, '')})`)
      }
    }
    if (!rows.length) throw new Error(`no insights came back for ${mediaId}: ${missing[0] ?? e.message}. They need the instagram_manage_insights permission and a Reel the login's account posted`)
  }
  const data = Object.fromEntries(rows.map((r) => [r.name, r.values?.[0]?.value ?? r.total_value?.value ?? null]))
  const line = (n, label) => (n in data ? `${label} ${data[n]}` : null)
  const watch = data.ig_reels_avg_watch_time
  const parts = [line('views', 'views'), line('reach', 'reach'), line('likes', 'likes'), line('comments', 'comments'), line('saved', 'saves'), line('shares', 'shares'), watch != null ? `avg watch ${(watch / 1000).toFixed(1)} s` : null].filter(Boolean)
  const lines = [`${mediaId} | ${parts.join(' | ')}`]
  if (missing.length) lines.push(`not available: ${missing.map((m) => m.split(' ')[0]).join(', ')}`)
  return { lines, data: { mediaId, ...data, missing } }
}
