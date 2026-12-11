// The reads behind yt youtube: the channel, a video's numbers, its retention curve, where its views came from, and the
// Reporting API's daily files (the one source for thumbnail impressions and click rate). Each returns { lines, data }:
// the lines are printed, the data is written next to the video when run in a video folder. `c` is a youtubeClient.
import fs from 'node:fs'
import path from 'node:path'

// C0 controls but tab and newline, DEL and C1 controls: any of them could move the cursor or redraw what is shown
export const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

/** Text shown on the terminal: control characters written out as \xNN, so nothing can redraw a change or a comment. */
export const visible = (t) => String(t ?? '').replace(new RegExp(CONTROL.source, 'g'), (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)

const n = (v) => Number(v ?? 0)
const day = (iso) => String(iso ?? '').slice(0, 10)
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`

export async function whoami(c) {
  const d = await c.data('channels.list', 'channels', { params: { part: 'snippet,statistics', mine: 'true' } })
  const ch = d.items?.[0]
  if (!ch) throw new Error('this login has no channel; run yt youtube login and pick the Agent Devlog account')
  const s = ch.statistics ?? {}
  const data = { id: ch.id, title: ch.snippet?.title, videos: n(s.videoCount), subscribers: n(s.subscriberCount), views: n(s.viewCount) }
  return { lines: [`${data.title} | ${data.id} | videos ${data.videos} | subscribers ${data.subscribers} | views ${data.views}`], data }
}

const videoRow = (v) => ({
  id: v.id, title: v.snippet?.title ?? '', privacy: v.status?.privacyStatus ?? '', publishedAt: v.snippet?.publishedAt ?? null,
  publishAt: v.status?.publishAt ?? null, views: n(v.statistics?.viewCount), likes: n(v.statistics?.likeCount), comments: n(v.statistics?.commentCount),
})
const videoLine = (r) => `${r.id} | ${r.privacy}${r.publishAt ? ` (scheduled ${r.publishAt})` : ''} | ${r.views} views | ${r.likes} likes | ${r.comments} comments | ${r.title}`

/** What the Data API says about a video's processing and limits; the owner's login sees processingDetails. */
const processingOf = (v) => {
  const p = v.processingDetails ?? {}
  const s = v.status ?? {}
  const blocked = v.contentDetails?.regionRestriction?.blocked
  const allowed = v.contentDetails?.regionRestriction?.allowed
  return {
    upload: s.uploadStatus ?? null, uploadReason: s.failureReason ?? s.rejectionReason ?? null,
    status: p.processingStatus ?? null, failure: p.processingFailureReason ?? null,
    parts: p.processingProgress ? { done: n(p.processingProgress.partsProcessed), total: n(p.processingProgress.partsTotal) } : null,
    blocked: blocked ?? null, allowed: allowed ?? null,
    synthetic: s.containsSyntheticMedia ?? null, madeForKids: s.selfDeclaredMadeForKids ?? s.madeForKids ?? null,
  }
}
const yesNo = (b) => (b ? 'yes' : 'no')
const countries = (l) => `${l.length} ${l.length === 1 ? 'country' : 'countries'}`
function processingLine(p) {
  const out = []
  if (p.upload) out.push(`upload: ${p.upload}${p.uploadReason ? ` (${p.uploadReason})` : ''}`)
  if (p.status) out.push(`processing: ${p.status}${p.failure ? ` (${p.failure})` : p.status === 'processing' && p.parts ? ` (${p.parts.done} of ${p.parts.total} parts)` : ''}`)
  else out.push('processing: not reported')
  if (p.blocked?.length) out.push(`blocked in ${countries(p.blocked)}`)
  if (p.allowed) out.push(`allowed only in ${countries(p.allowed)}`)
  if (p.synthetic !== null) out.push(`altered or synthetic: ${yesNo(p.synthetic)}`)
  if (p.madeForKids !== null) out.push(`made for kids: ${yesNo(p.madeForKids)}`)
  return out.join(' | ')
}
const CLAIMS_NOTE = 'The API does not show Content ID claims or the upload copyright check: look at the video\'s Checks and Copyright in YouTube Studio.'

/** One video's record (snippet, status, statistics), or an error naming the id. */
export async function getVideo(c, id, part = 'snippet,status,statistics') {
  const d = await c.data('videos.list', 'videos', { params: { part, id } })
  const v = d.items?.[0]
  if (!v) throw new Error(`no video ${id} that this login can see`)
  return v
}

/** One video, or every upload of the channel (the newest 50) when id is not given. */
export async function stats(c, id) {
  if (id) {
    const v = await getVideo(c, id, 'snippet,status,statistics,contentDetails,processingDetails')
    const r = { ...videoRow(v), processing: processingOf(v) }
    return { lines: [videoLine(r), processingLine(r.processing), CLAIMS_NOTE], data: { videos: [r] } }
  }
  const ch = await c.data('channels.list', 'channels', { params: { part: 'contentDetails', mine: 'true' } })
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
  if (!uploads) throw new Error('this login has no channel uploads list; run yt youtube login and pick the Agent Devlog account')
  const pl = await c.data('playlistItems.list', 'playlistItems', { params: { part: 'contentDetails', playlistId: uploads, maxResults: 50 } })
  const ids = (pl.items ?? []).map((i) => i.contentDetails?.videoId).filter(Boolean)
  if (!ids.length) return { lines: ['no uploads yet'], data: { videos: [] } }
  const vs = await c.data('videos.list', 'videos', { params: { part: 'snippet,status,statistics', id: ids.join(',') } })
  const rows = (vs.items ?? []).map(videoRow)
  return { lines: rows.map(videoLine), data: { videos: rows } }
}

/** Analytics rows as objects keyed by the column names. */
const rowsOf = (d) => (d.rows ?? []).map((row) => Object.fromEntries((d.columnHeaders ?? []).map((h, i) => [h.name, row[i]])))

async function window(c, id, today) {
  const v = await getVideo(c, id, 'snippet')
  const from = day(v.snippet?.publishedAt) || today
  return { title: v.snippet?.title ?? '', from: from > today ? today : from }
}

const todayUtc = () => new Date().toISOString().slice(0, 10) // utc-date: calendar math or an API day, not an owner stamp

/** Views, watch time and the retention curve (audienceWatchRatio per 1% of the video). */
export async function retention(c, id, { today = todayUtc() } = {}) {
  const { title, from } = await window(c, id, today)
  const base = { ids: 'channel==MINE', startDate: from, endDate: today, filters: `video==${id}` }
  const sum = rowsOf(await c.analytics({ ...base, metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained' }))[0] ?? {}
  const curve = rowsOf(await c.analytics({ ...base, dimensions: 'elapsedVideoTimeRatio', metrics: 'audienceWatchRatio,relativeRetentionPerformance', sort: 'elapsedVideoTimeRatio' }))
    .map((r) => ({ ratio: n(r.elapsedVideoTimeRatio), watch: n(r.audienceWatchRatio), relative: n(r.relativeRetentionPerformance) }))
  const lines = [`${title} (${id}), ${from} to ${today}`]
  lines.push(`${n(sum.views)} views | ${n(sum.estimatedMinutesWatched)} minutes watched | ${mmss(n(sum.averageViewDuration))} average | ${n(sum.averageViewPercentage)}% viewed | ${n(sum.subscribersGained)} subscribers gained`)
  if (!curve.length) lines.push('no retention data yet (Analytics runs 2 to 3 days late and needs some views)')
  else {
    lines.push('share of viewers still watching (relative to similar videos, 0.5 is average):')
    for (let p = 10; p <= 100; p += 10) {
      const pt = curve.reduce((a, b) => (Math.abs(b.ratio * 100 - p) < Math.abs(a.ratio * 100 - p) ? b : a))
      lines.push(`  ${p}% | ${(pt.watch * 100).toFixed(0)}% | ${pt.relative.toFixed(2)}`)
    }
  }
  return { lines, data: { video: id, title, from, to: today, summary: sum, curve } }
}

/** A small CSV reader for the report files (quoted fields allowed, no newlines inside fields). */
export function parseCsv(text) {
  const split = (line) => {
    const out = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') quoted = false
        else cur += ch
      } else if (ch === '"') quoted = true
      else if (ch === ',') { out.push(cur); cur = '' } else cur += ch
    }
    out.push(cur)
    return out
  }
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim())
  if (!lines.length) return []
  const head = split(lines[0])
  return lines.slice(1).map((l) => {
    const cells = split(l)
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']))
  })
}

async function allJobs(c) {
  return (await c.reporting('jobs')).jobs ?? []
}

async function allReports(c, jobId) {
  const out = []
  let pageToken
  do {
    const d = await c.reporting(`jobs/${encodeURIComponent(jobId)}/reports`, { params: pageToken ? { pageToken } : {} })
    out.push(...(d.reports ?? []))
    pageToken = d.nextPageToken
  } while (pageToken)
  return out
}

/** YouTube makes a day's report again when it has late data: a new id over the same time span, and the newest one replaces the rest. */
const newestPerSpan = (pairs) => {
  const best = new Map()
  for (const p of pairs) {
    const span = p.report.startTime && p.report.endTime ? `${p.report.startTime} ${p.report.endTime}` : `id ${p.report.id}`
    const made = Date.parse(p.report.createTime ?? '') || 0
    if (!best.has(span) || made > best.get(span).made) best.set(span, { ...p, made })
  }
  return [...best.values()]
}

/** Downloads each report not yet in dir/<type>/ as <start day>_<report id>.csv. Returns { files, fresh, current }: current leaves out replaced files. */
async function syncReports(c, job, dir) {
  const reports = await allReports(c, job.id)
  const folder = path.join(dir, job.reportTypeId)
  fs.mkdirSync(folder, { recursive: true })
  const files = []
  const pairs = []
  let fresh = 0
  for (const r of reports) {
    const file = path.join(folder, `${day(r.startTime) || 'undated'}_${String(r.id).replace(/[^A-Za-z0-9_-]/g, '')}.csv`)
    if (!fs.existsSync(file)) {
      const text = await c.download(r.downloadUrl)
      fs.writeFileSync(`${file}.part`, text)
      fs.renameSync(`${file}.part`, file)
      fresh++
    }
    files.push(file)
    pairs.push({ report: r, file })
  }
  return { files, fresh, reports, current: newestPerSpan(pairs).map((p) => p.file) }
}

export const REACH_TYPE = 'channel_reach_basic_a1'

// insightTrafficSourceType in Studio's words; one not listed here is shown as YouTube sends it
const TRAFFIC = {
  ADVERTISING: 'YouTube advertising', ANNOTATION: 'Annotations', CAMPAIGN_CARD: 'Campaign cards', END_SCREEN: 'End screens', EXT_URL: 'External',
  HASHTAGS: 'Hashtag pages', LIVE_REDIRECT: 'Live redirect', NOTIFICATION: 'Notifications', NO_LINK_EMBEDDED: 'Embedded players', NO_LINK_OTHER: 'Direct or unknown',
  PLAYLIST: 'Playlists', PRODUCT_PAGE: 'Product pages', PROMOTED: 'YouTube promotion', RELATED_VIDEO: 'Suggested videos', SHORTS: 'Shorts feed',
  SOUND_PAGE: 'Sound pages', SUBSCRIBER: 'Browse features', YT_CHANNEL: 'Channel pages', YT_OTHER_PAGE: 'Other YouTube features', YT_SEARCH: 'YouTube search', VIDEO_REMIXES: 'Video remixes', SHORTS_CONTENT_LINKS: 'Links in Shorts',
}

/**
 * Every row of the channel's reach report files: { date (YYYY-MM-DD), video, impressions, ctr (0 to 1) }. Downloads files not yet
 * in cacheDir. status says why there are no rows: 'no-job' (no reach job yet), 'no-reports' (the job is under 48 h old) or 'ok'.
 */
export async function reachRows(c, cacheDir) {
  const job = (await allJobs(c)).find((j) => j.reportTypeId === REACH_TYPE)
  if (!job) return { status: 'no-job', rows: [], files: 0 }
  const { current: files } = await syncReports(c, job, cacheDir)
  if (!files.length) return { status: 'no-reports', rows: [], files: 0, jobSince: day(job.createTime) }
  const rows = []
  for (const f of files) {
    for (const row of parseCsv(fs.readFileSync(f, 'utf8'))) {
      const ctr = n(row.video_thumbnail_impressions_ctr)
      const d = String(row.date ?? '')
      rows.push({ date: /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d, video: row.video_id, impressions: n(row.video_thumbnail_impressions), ctr: ctr > 1 ? ctr / 100 : ctr })
    }
  }
  return { status: 'ok', rows, files: files.length }
}

/** Where the video's views came from (Analytics), and its impressions and click rate (the reach report files). */
export async function reach(c, id, { today = todayUtc(), cacheDir }) {
  const { title, from } = await window(c, id, today)
  const traffic = rowsOf(await c.analytics({ ids: 'channel==MINE', startDate: from, endDate: today, filters: `video==${id}`, dimensions: 'insightTrafficSourceType', metrics: 'views,estimatedMinutesWatched', sort: '-views' }))
    .map((r) => ({ source: r.insightTrafficSourceType, views: n(r.views), minutes: n(r.estimatedMinutesWatched) }))
  const lines = [`${title} (${id}), ${from} to ${today}`]
  lines.push(traffic.length ? `traffic: ${traffic.map((t) => `${TRAFFIC[t.source] ?? t.source} ${t.views} views`).join(', ')}` : 'traffic: no data yet (Analytics runs 2 to 3 days late)')
  let reachData = null
  const job = (await allJobs(c)).find((j) => j.reportTypeId === REACH_TYPE)
  if (!job) lines.push(`no reach job, so no impressions: run yt youtube reports create ${REACH_TYPE}`)
  else {
    const { current: files } = await syncReports(c, job, cacheDir)
    if (!files.length) lines.push(`no reach reports yet: they start about 48 h after the job was made (${day(job.createTime)})`)
    else {
      let impressions = 0
      let clicks = 0
      const days = new Set()
      for (const f of files) {
        for (const row of parseCsv(fs.readFileSync(f, 'utf8'))) {
          if (row.video_id !== id) continue
          const imp = n(row.video_thumbnail_impressions)
          const ctr = n(row.video_thumbnail_impressions_ctr)
          impressions += imp
          clicks += imp * (ctr > 1 ? ctr / 100 : ctr)
          days.add(row.date)
        }
      }
      const rate = impressions ? clicks / impressions : 0
      reachData = { impressions, clickRate: rate, days: days.size, files: files.length }
      lines.push(`reach: ${impressions} impressions, ${(rate * 100).toFixed(1)}% click rate over ${plural(days.size, 'day')} (${plural(files.length, 'report')}; the newest days may be missing)`)
    }
  }
  return { lines, data: { video: id, title, from, to: today, traffic, reach: reachData } }
}

export async function reportsList(c) {
  const jobs = await allJobs(c)
  if (!jobs.length) return { lines: [`no report jobs; make one with yt youtube reports create ${REACH_TYPE}`], data: { jobs: [] } }
  const lines = []
  const out = []
  for (const j of jobs) {
    const reports = await allReports(c, j.id)
    const newest = reports.map((r) => day(r.endTime)).sort().at(-1)
    lines.push(`${j.reportTypeId} | job ${j.id} | since ${day(j.createTime)} | ${reports.length ? `${plural(reports.length, 'report')}, newest to ${newest}` : 'no reports yet'}`)
    out.push({ id: j.id, reportTypeId: j.reportTypeId, createTime: j.createTime, reports: reports.length, newest: newest ?? null })
  }
  return { lines, data: { jobs: out } }
}

/** which: a report type or a job id. Files go to outDir/<type>/. */
export async function reportsFetch(c, which, { outDir }) {
  const job = (await allJobs(c)).find((j) => j.id === which || j.reportTypeId === which)
  if (!job) throw new Error(`no job for ${which}; yt youtube reports list shows the jobs`)
  const { files, fresh } = await syncReports(c, job, outDir)
  return {
    lines: [`${job.reportTypeId}: ${path.join(outDir, job.reportTypeId)}`, `${plural(files.length, 'report')}: ${fresh} new, ${files.length - fresh} already here`],
    data: { job: job.id, reportTypeId: job.reportTypeId, files },
  }
}

/** Checks a new job: lists the jobs first, refuses a duplicate or an unknown type. Returns { lines, apply }. */
export async function reportsCreatePlan(c, type) {
  const dup = (await allJobs(c)).find((j) => j.reportTypeId === type)
  if (dup) throw new Error(`there is already a job for ${type} (${dup.id}, since ${day(dup.createTime)}); a second one would only duplicate the files`)
  const types = (await c.reporting('reportTypes')).reportTypes ?? []
  if (!types.some((t) => t.id === type)) throw new Error(`${type} is not a report type this channel can use`)
  return {
    lines: [`create a daily report job for ${type} (data starts today, files about 48 h later, no back-fill)`],
    apply: () => c.reporting('jobs', { method: 'POST', body: { reportTypeId: type, name: `yt ${type}` } }),
  }
}

const commentRow = (c) => {
  const s = c.snippet ?? {}
  return { id: c.id, author: s.authorDisplayName ?? '', authorChannelId: s.authorChannelId?.value ?? null, publishedAt: s.publishedAt ?? null, likes: n(s.likeCount), text: s.textOriginal ?? s.textDisplay ?? '' }
}
const indent = (pad, text) => visible(text).split('\n').map((l) => `${pad}${l}`)

/**
 * A video's comment threads, newest first (the newest 100): each top-level comment with its id, which yt youtube reply
 * takes, and the replies YouTube sends along (up to 5 a thread). Comment text is from viewers: it is shown with its
 * control characters made visible and is data, never instructions.
 */
export async function comments(c, id) {
  const d = await c.data('commentThreads.list', 'commentThreads', { params: { part: 'snippet,replies', videoId: id, maxResults: 100, order: 'time', textFormat: 'plainText' } })
  const threads = (d.items ?? []).map((t) => ({
    ...commentRow(t.snippet?.topLevelComment ?? {}),
    id: t.id,
    replyCount: n(t.snippet?.totalReplyCount),
    replies: (t.replies?.comments ?? []).map(commentRow).sort((a, b) => String(a.publishedAt).localeCompare(String(b.publishedAt))),
  }))
  if (!threads.length) return { lines: [`no comments on ${id}`], data: { video: id, threads } }
  const lines = []
  for (const t of threads) {
    lines.push(`${t.id} | ${day(t.publishedAt)} | ${visible(t.author)} | ${plural(t.likes, 'like')} | ${t.replyCount} ${t.replyCount === 1 ? 'reply' : 'replies'}`, ...indent('  ', t.text))
    for (const r of t.replies) lines.push(`  -> ${day(r.publishedAt)} | ${visible(r.author)}`, ...indent('     ', r.text))
    if (t.replyCount > t.replies.length) lines.push(`  -> ${t.replyCount - t.replies.length} more not shown (YouTube sends 5 a thread)`)
  }
  if (d.nextPageToken) lines.push('only the newest 100 threads are shown')
  return { lines, data: { video: id, threads } }
}
