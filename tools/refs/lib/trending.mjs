// Trending candidates: what is taking off now. A date-filtered YouTube search (today and this week, most viewed first)
// finds hits; each channel's feed gives the real publish time and live views, and its older rows give the baseline.
import { WINDOWS } from '../../outliers/lib/windows.mjs'
import { mapLimit, politeArgs, politeSettings } from '../../outliers/lib/polite.mjs'
import { isBlock, runYtdlpAsync } from '../../outliers/lib/ytdlp.mjs'
import { median } from '../../outliers/lib/score.mjs'
import { refsConfig } from './paths.mjs'

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

/** The search seam: flat yt-dlp listing of a results page with the upload-date filter `sp`. Returns the entries. */
export function makeSearch({ config, bin = 'yt-dlp', spawn, run = runYtdlpAsync, log = () => {} } = {}) {
  const polite = politeSettings(config?.outliers?.ytdlp ?? config?.ytdlp)
  const perQuery = refsConfig(config).trending.perQuery
  return async (q, sp) => {
    const args = ['--flat-playlist', '-J', '--playlist-end', String(perQuery), ...politeArgs(polite)]
    const r = await run(bin, args, `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${sp}`, { spawn })
    if (r.error || r.status !== 0) {
      // An empty list that carries why, so a refusal is not read as "nothing is trending".
      const none = []
      if (isBlock(r.stderr)) none.refused = 'YouTube refused (bot check or 429)'
      else none.failed = (r.error?.message ?? String(r.stderr).split('\n').find((l) => l.trim()) ?? 'yt-dlp failed').trim()
      log(`trending search "${q}": ${none.refused ?? none.failed}`)
      return none
    }
    try {
      const d = JSON.parse(r.stdout)
      return Array.isArray(d.entries) ? d.entries.slice(0, perQuery) : []
    } catch {
      return []
    }
  }
}

const isLive = e => Boolean(e.live_status && e.live_status !== 'not_live') || e.was_live === true || e.is_live === true

/**
 * Candidates (lane trending). Every distinct hit stays in the list; a dropped one carries `drop`. Kept rows are ranked by
 * the multiple over the feed baseline, then velocity (views an hour, age floored at velocityFloorHours), at most
 * perChannel a channel and rows in all.
 */
export async function trendingCandidates({ queriesDoc, config, search, fetchFeed, now = Date.now(), log = () => {} }) {
  const cfg = refsConfig(config).trending
  const queries = queriesDoc.queries.map(x => x.q)

  // Each query runs with both windows; hits merge by id.
  const byId = new Map()
  const jobs = queries.flatMap(q => [WINDOWS.today.sp, WINDOWS.week.sp].map(sp => ({ q, sp })))
  const cap = politeSettings(config?.outliers?.ytdlp ?? config?.ytdlp).maxParallel
  const hits = await mapLimit(jobs, cap, async j => (await search(j.q, j.sp)) ?? [])
  const refused = hits.filter((h) => h?.refused).length
  const failed = hits.filter((h) => h?.failed).length
  if (refused) log(`trending: ${refused} of ${jobs.length} searches refused by YouTube`)
  if (failed) log(`trending: ${failed} of ${jobs.length} searches failed`)
  hits.forEach((entries, i) => {
    for (const e of entries ?? []) {
      if (!e?.id) continue
      const have = byId.get(e.id)
      if (!have) byId.set(e.id, { entry: e, queries: [jobs[i].q] })
      else if (!have.queries.includes(jobs[i].q)) have.queries.push(jobs[i].q)
    }
  })

  const channels = [...new Set([...byId.values()].map(h => h.entry.channel_id).filter(Boolean))]
  const feedList = await mapLimit(channels, cap, async id => (await fetchFeed(id, 'all')) ?? null)
  const feeds = new Map(channels.map((id, i) => [id, feedList[i]]))

  const out = []
  for (const { entry: e, queries: qs } of byId.values()) {
    const feed = feeds.get(e.channel_id) ?? null
    const fed = feed?.find(f => f.id === e.id) ?? null
    const c = {
      id: e.id, title: e.title ?? '', channel: e.channel ?? e.uploader ?? '', channel_id: e.channel_id ?? null,
      view_count: fed ? fed.views : (e.view_count ?? null), duration: e.duration ?? null,
      published_at: fed ? fed.published_at : null, age_days: null, lane: 'trending', queries: qs,
      multiple: null, baseline: null, velocity: null, drop: null,
    }
    out.push(c)
    if (isLive(e)) { c.drop = 'live'; continue }
    if (e.duration > cfg.maxDurationSec) { c.drop = 'duration over 2 hours'; continue }
    if (!fed) { c.drop = 'not in feed'; continue }
    const ageMs = now - Date.parse(fed.published_at)
    c.age_days = Math.floor(ageMs / DAY)
    const hours = ageMs / HOUR
    if (hours < cfg.minAgeHours) { c.drop = `age under ${cfg.minAgeHours} h`; continue }
    if (ageMs > cfg.maxAgeDays * DAY) { c.drop = `age over ${cfg.maxAgeDays} days`; continue }
    const old = feed.filter(f => now - Date.parse(f.published_at) >= cfg.feedBaselineMinAgeDays * DAY)
    if (old.length < cfg.feedBaselineMin) { c.drop = `feed baseline under ${cfg.feedBaselineMin}`; continue }
    const med = median(old.map(f => f.views))
    c.baseline = { median: med, videos: old.length, age_skip: 'feed' }
    c.multiple = fed.views / Math.max(med, 1)
    c.velocity = fed.views / Math.max(cfg.velocityFloorHours, hours)
    if (!(fed.views >= cfg.minViews || (c.multiple >= cfg.ratio && fed.views >= cfg.ratioMinViews))) c.drop = 'views too low'
  }

  const live = out.filter(c => !c.drop).sort((a, b) => b.multiple - a.multiple || b.velocity - a.velocity)
  const perChannel = new Map()
  let kept = 0
  for (const c of live) {
    const n = perChannel.get(c.channel_id) ?? 0
    if (n >= cfg.perChannel) c.drop = `over ${cfg.perChannel} a channel`
    else if (kept >= cfg.rows) c.drop = `beyond the first ${cfg.rows}`
    else { perChannel.set(c.channel_id, n + 1); kept++ }
  }
  // Kept rows first, in rank order; dropped rows after.
  return [...live.filter(c => !c.drop), ...out.filter(c => c.drop)]
}
