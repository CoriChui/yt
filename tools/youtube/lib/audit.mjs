// yt youtube audit: one channel report from what the login already reads. The last 30 days against the 30 before, long
// videos against Shorts, every video ranked against the channel's own, traffic sources, subscribers per 1K views, and a
// short list of what stands out by plain rules. Every number comes from the API; the rules only compare them.
// Impressions and click rate come from the Reporting API's reach files (Analytics has no such metric), so they are
// missing until that job has files.
import { REACH_TYPE, reachRows } from './reads.mjs'

export const DAYS = 30
/** Analytics runs 2 to 3 days late: the windows end two days back so the newest days are not half empty. */
export const LAG_DAYS = 2
export const SHORT_MAX_SEC = 180
/** Plain thresholds. Provisional: one channel's own data should replace them. */
export const RULES = {
  minViews: 50, // a video under this is not ranked
  moveFraction: 0.25, // views or watch minutes moved by this much between the windows
  avgPctPoints: 5, // average view percentage moved by this many points
  ctrPoints: 1, // click rate moved by this many points
  sourcePoints: 10, // a traffic source's share of views moved by this many points
  subsRateTimes: 2, // a video's subscribers per 1K views is this many times the channel's
  subsRateMinViews: 100,
  noSubsMinViews: 500, // a long video with this many views and no subscribers gained
  maxVideoReads: 20, // the most videos whose retention is read one by one
}

const METRICS = 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained,subscribersLost'
const LIFETIME_FROM = '2020-01-01'
const TRAFFIC = {
  ADVERTISING: 'YouTube advertising', ANNOTATION: 'Annotations', CAMPAIGN_CARD: 'Campaign cards', END_SCREEN: 'End screens', EXT_URL: 'External',
  HASHTAGS: 'Hashtag pages', LIVE_REDIRECT: 'Live redirect', NOTIFICATION: 'Notifications', NO_LINK_EMBEDDED: 'Embedded players', NO_LINK_OTHER: 'Direct or unknown',
  PLAYLIST: 'Playlists', PRODUCT_PAGE: 'Product pages', PROMOTED: 'YouTube promotion', RELATED_VIDEO: 'Suggested videos', SHORTS: 'Shorts feed',
  SOUND_PAGE: 'Sound pages', SUBSCRIBER: 'Browse features', YT_CHANNEL: 'Channel pages', YT_OTHER_PAGE: 'Other YouTube features', YT_SEARCH: 'YouTube search', VIDEO_REMIXES: 'Video remixes', SHORTS_CONTENT_LINKS: 'Links in Shorts',
}
const sourceName = (s) => TRAFFIC[s] ?? s

const n = (v) => Number(v ?? 0)
const r2 = (x) => Number(x.toFixed(2))
const rowsOf = (d) => (d.rows ?? []).map((row) => Object.fromEntries((d.columnHeaders ?? []).map((h, i) => [h.name, row[i]])))
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`

const addDays = (iso, k) => new Date(Date.parse(`${iso}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10) // utc-date: calendar math or an API day, not an owner stamp

/** Seconds in an ISO 8601 duration such as PT9M30S, or null when it is not one. */
export function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(d ?? ''))
  if (!m) return null
  return n(m[1]) * 86400 + n(m[2]) * 3600 + n(m[3]) * 60 + n(m[4])
}

const perK = (subs, views) => (views > 0 ? r2((subs / views) * 1000) : null)

/** The metric columns of one Analytics row as a totals object. */
const totalsOf = (r = {}) => {
  const views = n(r.views)
  const gained = n(r.subscribersGained)
  const lost = n(r.subscribersLost)
  return { views, minutes: n(r.estimatedMinutesWatched), avgViewPct: r2(n(r.averageViewPercentage)), subsGained: gained, subsLost: lost, subsNet: gained - lost, subsPer1k: perK(gained, views), impressions: null, ctr: null }
}

/** Reach rows of one window as { impressions, ctr }, ctr weighted by impressions; null when there are no rows to count. */
function reachOf(rows, from, to, keep = () => true) {
  let impressions = 0
  let clicks = 0
  let any = false
  for (const r of rows) {
    if (r.date < from || r.date > to || !keep(r)) continue
    any = true
    impressions += r.impressions
    clicks += r.impressions * r.ctr
  }
  return any ? { impressions, ctr: impressions ? clicks / impressions : 0 } : { impressions: 0, ctr: null }
}

async function videoMeta(c, ids) {
  const out = new Map()
  for (let i = 0; i < ids.length; i += 50) {
    const d = await c.data('videos.list', 'videos', { params: { part: 'snippet,contentDetails', id: ids.slice(i, i + 50).join(',') } })
    for (const v of d.items ?? []) out.set(v.id, { title: v.snippet?.title ?? '', publishedAt: v.snippet?.publishedAt ?? null, seconds: isoSeconds(v.contentDetails?.duration) })
  }
  return out
}

const pct = (x) => `${(x * 100).toFixed(1)}%`
const change = (a, b) => (b > 0 ? `${a >= b ? '+' : '-'}${Math.abs(Math.round(((a - b) / b) * 100))}%` : a > 0 ? 'new' : '-')

/** Where a video stands: ranks within its format by relative retention (1 is best). */
function rankVideos(videos) {
  for (const format of ['long', 'short']) {
    const group = videos.filter((v) => v.format === format && v.relative !== null && v.views >= RULES.minViews)
    group.sort((a, b) => b.relative - a.relative)
    // a rank against one or two others says nothing
    group.forEach((v, i) => { if (group.length >= 3) { v.rank = i + 1; v.of = group.length } })
    const edge = Math.max(1, Math.floor(group.length / 4))
    if (group.length >= 4) group.forEach((v, i) => { if (i < edge) v.quartile = 'top'; else if (i >= group.length - edge) v.quartile = 'bottom' })
  }
  for (const v of videos) {
    if (v.rank != null) continue
    v.rank = null
    v.of = null
    v.why = v.views < RULES.minViews ? `under ${RULES.minViews} views` : v.relative === null ? 'no retention data' : 'too few videos of this format to rank'
  }
}

/** The stand-out list: only comparisons of numbers already in the report. */
export function standOut({ totals, traffic, videos, channelSubsPer1k, shortMaxSec = SHORT_MAX_SEC }) {
  const out = []
  const { current: a, prior: b } = totals
  const compare = b.views > 0 // with no views in the 30 days before, every move would be from zero
  for (const [key, label] of [['views', 'views'], ['minutes', 'watch minutes']]) {
    if (compare && b[key] > 0 && Math.abs(a[key] - b[key]) / b[key] >= RULES.moveFraction) {
      out.push(`${label} ${a[key] > b[key] ? 'up' : 'down'} ${Math.abs(Math.round(((a[key] - b[key]) / b[key]) * 100))}% on the 30 days before (${b[key]} to ${a[key]})`)
    }
  }
  if (compare && Math.abs(a.avgViewPct - b.avgViewPct) >= RULES.avgPctPoints) out.push(`average view ${a.avgViewPct > b.avgViewPct ? 'up' : 'down'} ${r2(Math.abs(a.avgViewPct - b.avgViewPct))} points (${b.avgViewPct}% to ${a.avgViewPct}%)`)
  if (compare && a.ctr != null && b.ctr != null && Math.abs(a.ctr - b.ctr) * 100 >= RULES.ctrPoints) out.push(`click rate ${a.ctr > b.ctr ? 'up' : 'down'} ${((Math.abs(a.ctr - b.ctr)) * 100).toFixed(1)} points (${pct(b.ctr)} to ${pct(a.ctr)})`)
  const before = Object.fromEntries((traffic.prior ?? []).map((t) => [t.source, t.share]))
  const now = Object.fromEntries((traffic.current ?? []).map((t) => [t.source, t.share]))
  const moves = [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .map((s) => ({ s, d: ((now[s] ?? 0) - (before[s] ?? 0)) * 100 }))
    .filter((m) => compare && Math.abs(m.d) >= RULES.sourcePoints)
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
  for (const m of moves) out.push(`${sourceName(m.s)} ${m.d > 0 ? 'up' : 'down'} ${Math.abs(m.d).toFixed(1)} points of views (${((before[m.s] ?? 0) * 100).toFixed(1)}% to ${((now[m.s] ?? 0) * 100).toFixed(1)}%)`)
  for (const v of videos) {
    if (v.quartile) out.push(`${v.title} (${v.id}) is in the ${v.quartile} quartile of ${v.format} videos for retention (rank ${v.rank} of ${v.of})`)
    if (channelSubsPer1k > 0 && v.subsPer1k != null && v.views >= RULES.subsRateMinViews && v.subsPer1k >= channelSubsPer1k * RULES.subsRateTimes) {
      out.push(`${v.title} (${v.id}) gains ${v.subsPer1k} subscribers per 1K views, ${r2(v.subsPer1k / channelSubsPer1k)} times the channel's ${channelSubsPer1k}`)
    }
    if (v.format === 'long' && v.views >= RULES.noSubsMinViews && v.subsGained === 0) out.push(`${v.title} (${v.id}) has ${v.views} views and no subscribers gained`)
  }
  return out
}

/**
 * The audit. today and cacheDir are given by the caller (cacheDir is where the reach files are kept).
 * Returns { lines, data }.
 */
export async function audit(c, { today = new Date().toISOString().slice(0, 10), cacheDir, shortMaxSec = SHORT_MAX_SEC } = {}) { // utc-date: calendar math or an API day, not an owner stamp
  const end = addDays(today, -LAG_DAYS)
  const windows = {
    current: { from: addDays(end, -(DAYS - 1)), to: end },
    prior: { from: addDays(end, -(2 * DAYS - 1)), to: addDays(end, -DAYS) },
  }
  const base = (w) => ({ ids: 'channel==MINE', startDate: windows[w].from, endDate: windows[w].to })
  const notes = []

  const totals = {}
  const formats = { long: {}, short: {} }
  const traffic = {}
  const unattributed = {}
  for (const w of ['current', 'prior']) {
    totals[w] = totalsOf(rowsOf(await c.analytics({ ...base(w), metrics: METRICS }))[0])
    const kinds = Object.fromEntries(rowsOf(await c.analytics({ ...base(w), dimensions: 'creatorContentType', metrics: METRICS })).map((r) => [r.creatorContentType, r]))
    formats.long[w] = totalsOf(kinds.videoOnDemand)
    formats.short[w] = totalsOf(kinds.shorts)
    const other = Object.entries(kinds).filter(([k]) => k !== 'videoOnDemand' && k !== 'shorts')
    unattributed[w] = { gained: other.reduce((s, [, r]) => s + n(r.subscribersGained), 0), lost: other.reduce((s, [, r]) => s + n(r.subscribersLost), 0), views: other.reduce((s, [, r]) => s + n(r.views), 0) }
    const rows = rowsOf(await c.analytics({ ...base(w), dimensions: 'insightTrafficSourceType', metrics: 'views', sort: '-views' }))
    const total = rows.reduce((s, r) => s + n(r.views), 0)
    traffic[w] = rows.map((r) => ({ source: r.insightTrafficSourceType, views: n(r.views), share: total ? n(r.views) / total : 0 }))
  }
  if (unattributed.current.gained || unattributed.current.lost) notes.push(`YouTube does not tie ${unattributed.current.gained} gained and ${unattributed.current.lost} lost subscribers of the last 30 days to long videos or Shorts: they are in the channel totals only`)

  // per video, all time: views, watch, average view, subscribers, then each video's retention against similar videos
  const life = { ids: 'channel==MINE', startDate: LIFETIME_FROM, endDate: windows.current.to }
  const vrows = rowsOf(await c.analytics({ ...life, dimensions: 'video', metrics: 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained', sort: '-views', maxResults: 50 }))

  // impressions and click rate: the reach report files
  const reach = await reachRows(c, cacheDir)
  const reachIds = [...new Set(reach.rows.filter((r) => r.date >= windows.prior.from && r.date <= windows.current.to).map((r) => r.video))]
  const meta = await videoMeta(c, [...new Set([...vrows.map((r) => r.video), ...reachIds])])
  const formatOf = (id) => {
    const s = meta.get(id)?.seconds
    return s == null ? null : s <= shortMaxSec ? 'short' : 'long'
  }
  if (reach.status === 'ok') {
    for (const w of ['current', 'prior']) {
      const { from, to } = windows[w]
      Object.assign(totals[w], reachOf(reach.rows, from, to))
      for (const f of ['long', 'short']) Object.assign(formats[f][w], reachOf(reach.rows, from, to, (r) => formatOf(r.video) === f))
    }
    notes.push('impressions and click rate come from the reach report files; the newest days may be missing')
  } else if (reach.status === 'no-job') notes.push(`no reach job, so no impressions or click rate: run yt youtube reports create ${REACH_TYPE}`)
  else notes.push(`no reach reports yet: they start about 48 h after the job was made (${reach.jobSince})`)

  const videos = vrows.map((r) => {
    const m = meta.get(r.video)
    const views = n(r.views)
    return {
      id: r.video, title: m?.title ?? r.video, format: formatOf(r.video) ?? 'long', publishedAt: m?.publishedAt ?? null,
      views, minutes: n(r.estimatedMinutesWatched), avgViewPct: r2(n(r.averageViewPercentage)), subsGained: n(r.subscribersGained), subsPer1k: perK(n(r.subscribersGained), views),
      relative: null, rank: null, of: null, quartile: null, why: null,
    }
  })
  for (const v of videos.filter((x) => x.views >= RULES.minViews).slice(0, RULES.maxVideoReads)) {
    const pts = rowsOf(await c.analytics({ ...life, filters: `video==${v.id}`, dimensions: 'elapsedVideoTimeRatio', metrics: 'relativeRetentionPerformance', sort: 'elapsedVideoTimeRatio' }))
    if (pts.length) v.relative = r2(pts.reduce((s, p) => s + n(p.relativeRetentionPerformance), 0) / pts.length)
  }
  rankVideos(videos)

  if (!totals.prior.views) notes.push('no views in the 30 days before, so the windows are not compared and the traffic shares have nothing to move against')
  if (formats.short.current.views > 0 && !formats.short.current.subsGained) notes.push('the API gives no subscribers gained to Shorts in the last 30 days, so a Short\'s subscriber figures may read low')
  const cur = totals.current
  const stand = standOut({ totals, traffic, videos, channelSubsPer1k: cur.subsPer1k ?? 0, shortMaxSec })

  const data = { windows, totals, formats, videos, traffic, subsPer1k: { current: totals.current.subsPer1k, prior: totals.prior.subsPer1k }, standOut: stand, notes }
  return { lines: render(data), data }
}

const dash = (v, f) => (v == null ? 'n/a' : f(v))

function metricRows(label, cur, pri) {
  if (!pri.views) pri = Object.fromEntries(Object.keys(pri).map((k) => [k, null]))
  const row = (name, key, f = String) => `  ${name.padEnd(18)} ${dash(cur[key], f).padStart(10)} ${dash(pri[key], f).padStart(10)} ${typeof cur[key] === 'number' && typeof pri[key] === 'number' && pri.views ? change(cur[key], pri[key]).padStart(7) : ''}`
  const lines = [label, `  ${''.padEnd(18)} ${'last 30'.padStart(10)} ${'30 before'.padStart(10)} ${'change'.padStart(7)}`]
  lines.push(row('views', 'views'), row('watch minutes', 'minutes'), row('average view %', 'avgViewPct', (v) => `${v}%`))
  lines.push(row('subs gained', 'subsGained'), row('subs lost', 'subsLost'), row('subs per 1K views', 'subsPer1k'))
  lines.push(cur.impressions == null ? '  impressions, click rate: not available (see notes)' : `${row('impressions', 'impressions')}\n${row('click rate', 'ctr', pct)}`)
  return lines
}

function render(d) {
  const { current: cw, prior: pw } = d.windows
  const lines = [`channel audit: ${cw.from} to ${cw.to} against ${pw.from} to ${pw.to}`, '']
  lines.push(...metricRows('all videos', d.totals.current, d.totals.prior), '')
  lines.push(...metricRows('long videos', d.formats.long.current, d.formats.long.prior), '')
  lines.push(...metricRows('Shorts', d.formats.short.current, d.formats.short.prior), '')
  lines.push('traffic sources, share of views (last 30 | 30 before):')
  const before = Object.fromEntries(d.traffic.prior.map((t) => [t.source, t]))
  for (const t of d.traffic.current) lines.push(`  ${sourceName(t.source).padEnd(24)} ${pct(t.share).padStart(6)} | ${dash(before[t.source]?.share, pct).padStart(6)}  (${t.views} views)`)
  for (const t of d.traffic.prior) if (!d.traffic.current.some((x) => x.source === t.source)) lines.push(`  ${sourceName(t.source).padEnd(24)} ${'0.0%'.padStart(6)} | ${pct(t.share).padStart(6)}  (0 views)`)
  lines.push('', 'videos, all time (relative retention: 1 is average for similar videos; rank is within its format):')
  for (const v of d.videos) {
    const rank = v.rank != null ? `rank ${v.rank} of ${v.of}` : `not ranked (${v.why})`
    lines.push(`  ${v.id} | ${v.format} | ${v.views} views | ${v.avgViewPct}% viewed | retention ${v.relative ?? 'n/a'} | ${rank} | ${dash(v.subsPer1k, String)} subs per 1K | ${v.title}`)
  }
  lines.push('', 'what stands out:')
  lines.push(...(d.standOut.length ? d.standOut.map((s) => `  ${s}`) : ['  nothing crosses a rule']))
  if (d.notes.length) lines.push('', 'notes:', ...d.notes.map((s) => `  ${s}`))
  return lines
}
