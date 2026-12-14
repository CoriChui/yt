#!/usr/bin/env node
// yt outliers search <config.json> [--no-api]   videos that beat their own channel's usual views, for a list of searches
//   (config "window": "week" or "month" searches only that upload-date window, most viewed first;
//   "baselineExcludesHit": true leaves each hit out of its own channel's baseline;
//   "stopAtBudget": true means once the API refuses a call on budget, channel listings and video details are not asked
//   of yt-dlp: hits with no baseline are dropped and counted in budget-stop.json. Only the sweep sets it;
//   "freshSince": an ISO time; cached searches and video details written before it are fetched again (views and
//   likes change), cached channel listings are still used. The sweep's --fresh sets it.)
// yt outliers early <out dir> <channel>...   a channel's first uploads, to see how it packaged its early work
// yt outliers titles <finder dir> <out.md>   title length, a number, first person and Title Case against the outlier scores in the finder folders
// yt outliers hooks <outliers.json | search out dir> [--top 8] [--ids a,b] [--sec 60] [--out hooks.md]   the first 60 s of the
//   top picks' English subtitles (yt-dlp, no video) in one Markdown file, for an agent's hook, wedge and moat read (lib/hooks.mjs)
//
// Searches go through yt-dlp first (public data, no key). Channel baselines and video details use the YouTube Data API,
// answered by the scout through its own budget guard and quota counter: the scout when it started this tool, else a
// scout broker this tool starts itself (lib/broker.mjs). --no-api, no key, no budget or a quota error mean yt-dlp only.
// A search yt-dlp is refused falls back to search.list (100 units) when the day's budget has room.
// Ported from nes-rebuild tools/outliers.
// How-to: docs/how-to/find-outlier-videos.md.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { ApiUnavailable, connectApi, detailFromApi, entryFromApi, fetchChannels, fetchUploadIds, fetchVideos, searchVideos, whyText } from './lib/api.mjs'
import { startBroker } from './lib/broker.mjs'
import { cached, writeJsonAtomic } from './lib/cache.mjs'
import { videoDetail } from './lib/detail.mjs'
import { baseline, earliest, rank } from './lib/score.mjs'
import { WINDOWS } from './lib/windows.mjs'
import { mapLimit, politeArgs, politeSettings } from './lib/polite.mjs'
import { fillHits as fillShortsHits, hashtagHits, shortsBaselines, shortsListings, verifyShorts } from './lib/shorts.mjs'
import { isBlock, runYtdlp, runYtdlpAsync } from './lib/ytdlp.mjs'
import { fmtDur, fmtViews, renderMarkdown } from './lib/render.mjs'
import { renderTitleTest, titleTest } from './lib/title-test.mjs'
import { hooksMarkdown, pickVideos, subArgs, subFile, videoSection, vttLines } from './lib/hooks.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'

const fail = msg => {
  console.error(`yt outliers: ${msg}`)
  process.exit(1)
}
const YT_DLP = process.env.YT_DLP || 'yt-dlp'
const today = () => new Date().toLocaleDateString('sv')

// a hung call (a stalled network, a prompt) stops after this many seconds
const TIMEOUT_SEC = Number(process.env.YT_DLP_TIMEOUT_SEC) > 0 ? Number(process.env.YT_DLP_TIMEOUT_SEC) : 300

// The target (a search, a channel or a video URL) goes after --, so it is never read as an option.
let lastError = ''
// Polite yt-dlp (lib/polite.mjs): the settings of this run. Every call gets the browser login when one is set;
// a call that fetches one video's page also gets the pause between requests.
let polite = politeSettings(null)
function ytdlp(args, target, { perVideo = false } = {}) {
  lastError = ''
  const r = runYtdlp(YT_DLP, [...politeArgs(polite, { perVideo }), ...args], target, { spawnOpts: { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: TIMEOUT_SEC * 1000 } })
  if (r.error?.code === 'ETIMEDOUT') fail(`${YT_DLP} did not finish in ${TIMEOUT_SEC} s for ${target}; try again, or set YT_DLP_TIMEOUT_SEC higher`)
  if (r.error) fail(`could not run ${YT_DLP} (brew install yt-dlp, or set YT_DLP): ${r.error.message}`)
  if (r.status !== 0) {
    lastError = r.stderr ?? ''
    return null
  }
  return JSON.parse(r.stdout)
}

// The same call without blocking, for the few that may run side by side (up to polite.maxParallel).
const runDlp = (args, target) => runYtdlpAsync(YT_DLP, args, target, { timeoutMs: TIMEOUT_SEC * 1000 })

// The first sentence of yt-dlp's error, without the "[youtube] id:" prefix: enough to say why a call was refused.
export function reasonOf(stderr) {
  const line = String(stderr).split('\n').find(l => l.startsWith('ERROR')) ?? String(stderr).trim().split('\n')[0] ?? ''
  const text = line.replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*[\w-]*:\s*/, '')
  return (text.split(/\.\s/)[0] || 'yt-dlp gave no reason').replace(/\.$/, '').slice(0, 160)
}

// This many refused video pages in a row: stop asking, it only makes the block last longer.
const GIVE_UP_AFTER = 5

const key = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12)
const cell = s => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')

function channelEntries(cacheDir, channelUrl, limit) {
  const args = ['--flat-playlist', '-J']
  if (limit) args.push('--playlist-end', String(limit))
  return cached(path.join(cacheDir, `channel-${key(channelUrl + (limit ?? 'all'))}.json`), 7, () => {
    const d = ytdlp(args, `${channelUrl.replace(/\/$/, '')}/videos`)
    return d ? { channel: d.channel ?? d.title, followers: d.channel_follower_count ?? null, entries: (d.entries ?? []).map(e => ({ id: e.id, title: e.title, view_count: e.view_count, duration: e.duration })) } : null
  })
}

const channelFile = (cacheDir, channelUrl, limit) => path.join(cacheDir, `channel-${key(channelUrl + (limit ?? 'all'))}.json`)
const fresh = (file, days) => fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < days * 24 * 3600 * 1000
// Searches and video details also have to be newer than the run's freshSince (0 when the config has none).
const freshVideo = (file, days) => fresh(file, days) && fs.statSync(file).mtimeMs >= route.freshSince

// Which data path ran, for the plain line at the end.
const route = { api: null, client: null, why: '', channelsApi: 0, channelsYtdlp: 0, detailsApi: 0, detailsYtdlp: 0, searchApi: 0, searchSkipped: '', filled: 0, stopAtBudget: false, budgetHit: false, freshSince: 0 }

// A call the API refused for a reason that will not change this run (no key, budget, quota, no scout): stop asking.
function apiDown(e) {
  if (!(e instanceof ApiUnavailable)) throw e
  if (e.reason === 'http') return false
  route.why = whyText(e.reason, e.message)
  route.api = null
  if (e.reason === 'budget') route.budgetHit = true
  return true
}

// With stopAtBudget, a budget refusal ends the run's channel and detail calls: yt-dlp is not asked instead.
const budgetStopped = () => route.stopAtBudget && route.budgetHit

// Channel baselines from the API: channels.list (50 a call), the uploads playlist (1 call a channel), then
// videos.list for views and lengths (50 a call, across channels). Shorts are dropped, as the channel's Videos tab does.
// Writes the same cache files as the yt-dlp path. Returns the ids it could not answer.
async function channelsFromApi(api, ids, cacheDir, limit) {
  const info = await fetchChannels(api, ids)
  const lists = new Map()
  for (const id of ids) {
    const c = info.get(id)
    if (!c?.uploads) continue
    try {
      lists.set(id, await fetchUploadIds(api, c.uploads, limit))
    } catch (e) {
      if (!(e instanceof ApiUnavailable) || e.reason !== 'http') throw e
    }
  }
  const items = await fetchVideos(api, [...lists.values()].flat(), 'contentDetails,statistics')
  const done = new Map()
  for (const [id, vids] of lists) {
    const entries = vids.map(v => items.get(v)).filter(Boolean).map(entryFromApi).filter(e => !(Number.isFinite(e.duration) && e.duration < 61))
    const c = info.get(id)
    const out = { channel: c.channel, followers: c.followers, entries }
    writeJsonAtomic(channelFile(cacheDir, `https://www.youtube.com/channel/${id}`, limit), out)
    done.set(id, out)
  }
  return done
}

// Every channel's listing: from the cache, then the API, then yt-dlp for what is left (none of it after a budget stop;
// those ids go in `skipped`).
async function channelListings(ids, cacheDir, limit, skipped = new Set()) {
  const out = new Map()
  const pending = []
  for (const id of ids) {
    const file = channelFile(cacheDir, `https://www.youtube.com/channel/${id}`, limit)
    if (fresh(file, 7)) out.set(id, JSON.parse(fs.readFileSync(file, 'utf8')))
    else pending.push(id)
  }
  if (route.api && pending.length) {
    try {
      const got = await channelsFromApi(route.api, pending, cacheDir, limit)
      for (const [id, v] of got) {
        out.set(id, v)
        route.channelsApi++
      }
    } catch (e) {
      apiDown(e)
    }
  }
  for (const [i, id] of ids.entries()) {
    if (!out.has(id) && budgetStopped()) skipped.add(id)
    else if (!out.has(id)) {
      out.set(id, channelEntries(cacheDir, `https://www.youtube.com/channel/${id}`, limit))
      route.channelsYtdlp++
    }
    if ((i + 1) % 25 === 0 || i + 1 === ids.length) console.log(`  channels ${i + 1}/${ids.length}`)
  }
  return out
}

// Details for videos not in the cache, from the API (50 a call). Returns the ids the API answered without that video.
async function detailsFromApi(ids, cacheDir) {
  const missing = new Set()
  const todo = ids.filter(id => !freshVideo(path.join(cacheDir, `video2-${id}.json`), 30))
  if (!route.api || !todo.length) return missing
  try {
    const items = await fetchVideos(route.api, todo, 'snippet,statistics,contentDetails')
    for (const id of todo) {
      const it = items.get(id)
      if (!it) missing.add(id)
      else {
        writeJsonAtomic(path.join(cacheDir, `video2-${id}.json`), detailFromApi(it))
        route.detailsApi++
      }
    }
  } catch (e) {
    apiDown(e)
  }
  return missing
}

async function thumb(id, file) {
  if (fs.existsSync(file)) return true
  try {
    const r = await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { signal: AbortSignal.timeout(15000) })
    if (!r.ok) return false
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
    return true
  } catch {
    return false
  }
}

// A labelled contact sheet of thumbnails (rank and score on each), 5 per row.
function sheet(items, thumbsDir, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'outliers-'))
  try {
    const labelled = []
    for (const it of items) {
      const src = path.join(thumbsDir, `${it.id}.jpg`)
      if (!fs.existsSync(src)) continue
      const dst = path.join(tmp, `${String(labelled.length).padStart(3, '0')}.png`)
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `crop=480:270:0:45,scale=384:216,drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:text=#${it.rank} ${it.score.toFixed(1)}x:x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.75`, dst])
      if (r.status === 0) labelled.push(dst)
    }
    if (!labelled.length) return false
    const rows = Math.ceil(labelled.length / 5)
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(tmp, '%03d.png'), '-vf', `tile=5x${rows}:padding=4:color=0x1e1e2e`, '-frames:v', '1', out])
    return r.status === 0
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

// Defaults from config/defaults.json, then video.json, then the search config file.
// fixture and out come only from the search config: a video.json fixture must never
// reach a scout run started from inside a video folder.
function activeConfig() {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
  return loadConfigOrExit(root, 'yt outliers').config
}

function settings(fileCfg, config) {
  const { fixture: _f, out: _o, ...base } = config.outliers ?? {}
  return { ...base, ...fileCfg, ytdlp: { ...base.ytdlp, ...fileCfg.ytdlp } }
}

// The API client for this run: the scout's own channel when it started us, else a scout broker we start for the active
// channel. Null (with route.why set) for --no-api, a missing scout or a broker that does not come up.
async function openApi(noApi, config) {
  if (noApi) {
    route.why = '--no-api was given'
    return null
  }
  const own = connectApi()
  if (own) return own
  const { api } = await startBroker({ channel: config.channel?.id ?? 'agent-devlog', scoutRoot: path.resolve(FOUNDATION_ROOT, config.scout?.root ?? 'scout') })
  if (!api) route.why = whyText('unavailable')
  return api
}

// Why a call to the API for a search failed, said once: the run goes on without it.
function searchApiFailed(e) {
  if (!(e instanceof ApiUnavailable)) throw e
  if (e.reason === 'refused') return // the scout does not allow search on this path: nothing to say
  route.searchSkipped = whyText(e.reason, e.message)
  if (e.reason !== 'budget' && e.reason !== 'http') apiDown(e)
}

// One search: the cache, then yt-dlp, then (only when yt-dlp was refused) the API's search.list, which costs 100 units.
// A window searches YouTube's results page with its upload-date filter (most viewed first) instead of ytsearchN:.
async function searchOne(file, q, perQuery, window) {
  if (freshVideo(file, 7)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  const d = window
    ? ytdlp(['--flat-playlist', '-J', '--playlist-end', String(perQuery)], `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${window.sp}`)
    : ytdlp(['--flat-playlist', '-J'], `ytsearch${perQuery}:${q}`)
  if (d) {
    if (window && Array.isArray(d.entries)) d.entries = d.entries.slice(0, perQuery)
    writeJsonAtomic(file, d)
    return d
  }
  if (!route.api || !isBlock(lastError)) return null
  try {
    const entries = await searchVideos(route.api, q, perQuery, window)
    route.searchApi++
    const out = { entries }
    writeJsonAtomic(file, out)
    return out
  } catch (e) {
    searchApiFailed(e)
    return null
  }
}

// Hits yt-dlp listed without a view count or length cannot be ranked: ask videos.list for them (50 a unit).
async function fillHits(hits) {
  const lacking = hits.filter(h => !Number.isFinite(h.view_count) || !Number.isFinite(h.duration))
  if (!route.api || !lacking.length) return
  try {
    const items = await fetchVideos(route.api, lacking.map(h => h.id), 'contentDetails,statistics')
    for (const h of lacking) {
      const e = items.has(h.id) ? entryFromApi(items.get(h.id)) : null
      if (!e) continue
      if (!Number.isFinite(h.view_count) && Number.isFinite(e.view_count)) {
        h.view_count = e.view_count
        route.filled++
      }
      if (!Number.isFinite(h.duration) && Number.isFinite(e.duration)) h.duration = e.duration
    }
  } catch (e) {
    apiDown(e)
  }
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

function write(out, ranked, meta) {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'outliers.md'), renderMarkdown(ranked, meta))
  fs.writeFileSync(path.join(out, 'outliers.json'), JSON.stringify(ranked, null, 2) + '\n')
}

async function search(cfgFile, { noApi = false } = {}) {
  const fileCfg = readJson(cfgFile, 'the search config')
  const config = activeConfig()
  const cfg = settings(fileCfg, config)
  if (cfg.format !== undefined && cfg.format !== 'long' && cfg.format !== 'shorts') fail(`${cfgFile}: format "${cfg.format}" is not "long" or "shorts"`)
  const shorts = cfg.format === 'shorts'
  const hashtags = cfg.hashtags ?? []
  if (!Array.isArray(hashtags) || hashtags.some(t => typeof t !== 'string' || !t.replace(/^#/, '').trim())) fail(`${cfgFile}: "hashtags" must be a list of tags such as "aivsai"`)
  if (shorts && (cfg.queries === undefined || cfg.queries === null) && hashtags.length) cfg.queries = []
  if (!Array.isArray(cfg.queries) || !(cfg.queries.length || (shorts && hashtags.length))) fail(`${cfgFile}: the config needs a "queries" list${shorts ? ' or a "hashtags" list' : ''}`)
  try {
    polite = politeSettings(cfg.ytdlp)
  } catch (e) {
    fail(`${cfgFile}: ${e.message}`)
  }
  if (cfg.window !== undefined && !Object.hasOwn(WINDOWS, cfg.window)) fail(`${cfgFile}: window "${cfg.window}" is not one of ${Object.keys(WINDOWS).join(', ')}`)
  const window = cfg.window === undefined ? undefined : WINDOWS[cfg.window]
  const base = path.dirname(cfgFile)
  const out = path.resolve(base, cfg.out ?? '.')
  // searches that found nothing because yt-dlp failed and the API gave no answer, so a caller can tell them from empty ones
  const searchProblems = path.join(out, 'search-problems.json')
  fs.rmSync(searchProblems, { force: true })

  if (cfg.fixture) {
    const fixture = path.resolve(base, cfg.fixture)
    const rows = readJson(fixture, 'the fixture')
    if (!Array.isArray(rows)) fail(`${fixture}: the fixture must be a JSON array of outlier rows`)
    const ranked = rows
      .filter(r => r?.id && Number.isFinite(r.score))
      .sort((a, b) => b.score - a.score || (b.view_count ?? 0) - (a.view_count ?? 0))
      .slice(0, cfg.top)
      .map((r, i) => ({ ...r, rank: i + 1 }))
    write(out, ranked, { date: today(), cfg, fixture: cfg.fixture })
    console.log(`yt outliers: ${ranked.length} videos from the fixture in ${path.join(out, 'outliers.md')}`)
    return
  }

  // a cache folder in the config is shared across runs (the idea score keeps one for all ideas)
  const cacheDir = cfg.cache ? path.resolve(base, cfg.cache) : path.join(out, 'cache')
  const budgetStop = path.join(out, 'budget-stop.json')
  fs.rmSync(budgetStop, { force: true })
  route.stopAtBudget = cfg.stopAtBudget === true
  if (cfg.freshSince !== undefined && !Number.isFinite(Date.parse(cfg.freshSince))) fail(`${cfgFile}: freshSince "${cfg.freshSince}" is not a time`)
  route.freshSince = cfg.freshSince === undefined ? 0 : Date.parse(cfg.freshSince)
  const hits = []
  route.client = route.api = await openApi(noApi, config)
  const ctx = { cacheDir, route, key, fresh, freshVideo, ytdlp, runDlp, reasonOf, polite, apiDown, budgetStopped, giveUpAfter: GIVE_UP_AFTER }
  const failedSearches = []
  let searchReason = ''
  for (const [i, q] of cfg.queries.entries()) {
    const d = await searchOne(path.join(cacheDir, `search-${key(q + cfg.perQuery + (cfg.window ?? ''))}.json`), q, cfg.perQuery, window)
    if (!d) {
      failedSearches.push(q)
      searchReason = route.searchSkipped || reasonOf(lastError)
    }
    const n = (d?.entries ?? []).length
    for (const e of d?.entries ?? []) hits.push({ id: e.id, title: e.title, channel: e.channel, channel_id: e.channel_id, view_count: e.view_count, duration: e.duration, query: q })
    console.log(`  search ${i + 1}/${cfg.queries.length}: ${d ? `${n} results` : 'failed'} for "${q}"`)
  }
  const tags = shorts ? hashtags : []
  for (const [i, tag] of tags.entries()) {
    const got = hashtagHits(ctx, tag, cfg.perQuery)
    if (!got) {
      failedSearches.push(`#${tag.replace(/^#/, '')}`)
      searchReason = reasonOf(lastError)
    } else hits.push(...got)
    console.log(`  hashtag ${i + 1}/${tags.length}: ${got ? `${got.length} results` : 'failed'} for #${tag.replace(/^#/, '')}`)
  }
  if (failedSearches.length) {
    fs.mkdirSync(out, { recursive: true })
    const total = cfg.queries.length + tags.length
    fs.writeFileSync(searchProblems, `${JSON.stringify({ failed: failedSearches.length, total, reason: searchReason, queries: failedSearches }, null, 2)}\n`)
    console.log(`yt outliers: ${failedSearches.length} of ${total} searches failed: ${searchReason}`)
  }

  let channels, baselines, followers
  const skippedChannels = new Set()
  let hitsDropped = 0
  const sh = { noBaseline: 0, unfilled: 0, longDropped: 0, unchecked: 0 }
  if (shorts) {
    // Shorts: details for ids with none, then each channel's Shorts-only playlist as the baseline (API only)
    const filled = await fillShortsHits(ctx, hits, GIVE_UP_AFTER)
    sh.unfilled = new Set(hits.filter(h => !Number.isFinite(h.view_count) || !Number.isFinite(h.duration) || !h.channel_id).map(h => h.id)).size
    if (filled.failed) console.log(`yt outliers: no details for ${filled.failed} Shorts hits: ${filled.reason}${filled.gaveUp ? '; stopped asking after 5 refusals in a row' : ''}. Run it again later: the videos that worked are cached.`)
    // a hit that cannot rank (too few views, too long, no length) costs no baseline
    const cand = hits.filter(h => h.view_count >= cfg.minViews && h.duration <= cfg.maxDurationSec)
    channels = [...new Set(cand.map(h => h.channel_id).filter(Boolean))]
    const listings = await shortsListings(ctx, channels, Math.min(50, cfg.shortsSample + cfg.shortsSkipNewest + 1))
    ;({ baselines, followers } = shortsBaselines(listings, cand, { skipNewest: cfg.shortsSkipNewest, minVideos: cfg.shortsMinBaseline }))
    sh.noBaseline = new Set(cand.filter(h => !baselines.get(h.channel_id)).map(h => h.id)).size
    // only hits that really are Shorts: not in the channel's Shorts playlist means a long video under the cap
    const based = cand.filter(h => baselines.get(h.channel_id))
    const verdict = await verifyShorts(ctx, based, listings)
    sh.longDropped = verdict.long.size
    sh.unchecked = verdict.unchecked.size
    for (let i = hits.length - 1; i >= 0; i--) if (verdict.long.has(hits[i].id)) hits.splice(i, 1)
    if (sh.noBaseline) console.log(`yt outliers: ${sh.noBaseline} Shorts dropped with no baseline (no Shorts playlist, too few Shorts, or ${route.api ? 'channel not listed' : `no YouTube API: ${route.why || 'not available'}`})`)
  } else {
    await fillHits(hits)
    channels = [...new Set(hits.map(h => h.channel_id).filter(Boolean))]
    baselines = new Map()
    followers = new Map()
    const listings = await channelListings(channels, cacheDir, cfg.channelSample + cfg.skipNewest, skippedChannels)
    hitsDropped = new Set(hits.filter(h => skippedChannels.has(h.channel_id)).map(h => h.id)).size
    for (const id of channels) {
      const c = listings.get(id)
      const exclude = cfg.baselineExcludesHit ? new Set(hits.filter(h => h.channel_id === id).map(h => h.id)) : new Set()
      const b = c ? baseline(c.entries, { skipNewest: cfg.skipNewest, exclude }) : null
      baselines.set(id, b ? { ...b, followers: c.followers } : null)
      followers.set(id, c?.followers ?? null)
    }
  }
  const ranked = rank(hits, baselines, shorts ? { minViews: cfg.minViews, minDurationSec: 0, maxDurationSec: cfg.maxDurationSec, maxFollowers: cfg.maxFollowers } : { minViews: cfg.minViews, minDurationSec: cfg.minDurationSec, maxFollowers: cfg.maxFollowers }).slice(0, cfg.top)
  const thumbsDir = path.join(out, 'thumbs')
  if (cfg.thumbs) fs.mkdirSync(thumbsDir, { recursive: true })
  const problems = path.join(out, 'detail-problems.json')
  fs.rmSync(problems, { force: true })
  let failed = 0
  let streak = 0
  let reason = ''
  let detailsSkipped = 0
  const notReturned = await detailsFromApi(ranked.map(h => h.id), cacheDir)
  for (const [i, h] of ranked.entries()) {
    h.rank = i + 1
    h.followers = followers.get(h.channel_id)
    // video2-: the detail gained comment_count, so older cache files are not reused
    const detailFile = path.join(cacheDir, `video2-${h.id}.json`)
    let d = null
    if (notReturned.has(h.id)) {
      // the API answered and left this video out (private or deleted): yt-dlp would not see it either
      reason = 'the YouTube API did not return this video (private or deleted)'
    } else if (budgetStopped() && !freshVideo(detailFile, 30)) {
      reason = 'the API budget was reached and this run does not ask yt-dlp instead'
      detailsSkipped++
    } else if (streak < GIVE_UP_AFTER) {
      d = cached(detailFile, 30, () => {
        route.detailsYtdlp++
        return videoDetail(ytdlp(['-J', '--skip-download'], `https://www.youtube.com/watch?v=${h.id}`, { perVideo: true }))
      }, { since: route.freshSince })
      if (d) streak = 0
      else {
        streak++
        reason = reasonOf(lastError)
      }
    } else if (fs.existsSync(path.join(cacheDir, `video2-${h.id}.json`))) {
      d = JSON.parse(fs.readFileSync(path.join(cacheDir, `video2-${h.id}.json`), 'utf8'))
    }
    if (!d) failed++
    Object.assign(h, d ?? {})
    if (cfg.thumbs) await thumb(h.id, path.join(thumbsDir, `${h.id}.jpg`))
    process.stdout.write(`\r  details ${i + 1}/${ranked.length}`)
  }
  console.log('')
  if (failed) {
    fs.writeFileSync(problems, `${JSON.stringify({ failed, total: ranked.length, reason, gaveUp: streak >= GIVE_UP_AFTER }, null, 2)}\n`)
    console.log(`yt outliers: no details for ${failed} of ${ranked.length} videos (no upload date, likes or comments): ${reason}${streak >= GIVE_UP_AFTER ? '; stopped asking after 5 refusals in a row' : ''}. Run it again later: the videos that worked are cached.`)
  }

  if (skippedChannels.size || detailsSkipped) {
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(budgetStop, `${JSON.stringify({ channelsSkipped: skippedChannels.size, hitsDropped, detailsSkipped, reason: route.why }, null, 2)}\n`)
    console.log(`yt outliers: API budget reached: ${hitsDropped} hits dropped with no baseline (${skippedChannels.size} channels), ${detailsSkipped} videos without details; yt-dlp was not asked instead`)
  }

  route.client?.close()
  const apiPart = route.channelsApi || route.detailsApi ? `YouTube API for ${route.channelsApi} channels and ${route.detailsApi} videos (${route.client.units} units)` : route.client?.units ? `YouTube API ${route.client.units} units` : ''
  const nq = cfg.queries.length
  const searchPart = !route.searchApi
    ? 'searches by yt-dlp'
    : route.searchApi === nq
      ? `searches by the YouTube API for ${route.searchApi} of ${nq} queries because yt-dlp was refused (100 units each)`
      : `searches by yt-dlp for ${nq - route.searchApi} queries and by the YouTube API for ${route.searchApi} of ${nq} because yt-dlp was refused (100 units each)`
  const shortsPart = shorts ? [hashtags.length ? `hashtag pages by yt-dlp for ${hashtags.length} tags` : '', sh.longDropped ? `${sh.longDropped} long videos dropped (not in the channel's Shorts playlist)` : '', sh.unchecked ? `${sh.unchecked} hits not checked as Shorts, kept by the ${cfg.maxDurationSec} s cap alone (no YouTube API: ${route.why || 'not available'})` : '', sh.noBaseline ? `${sh.noBaseline} Shorts dropped with no baseline${route.api ? '' : ` (no YouTube API: ${route.why || 'not available'}; baselines need it)`}` : ''].filter(Boolean) : []
  const extra = [...shortsPart, route.searchSkipped ? `search by the YouTube API skipped: ${route.searchSkipped}` : '', route.filled ? `filled ${route.filled} view counts from the YouTube API` : ''].filter(Boolean)
  const dlpPart = route.channelsYtdlp || route.detailsYtdlp ? `yt-dlp for ${route.channelsYtdlp} channels and ${route.detailsYtdlp} videos${route.why ? ` because ${route.why}` : ''}` : ''
  console.log(`yt outliers: data path: ${[searchPart, ...extra, apiPart, dlpPart].filter(Boolean).join('; ') || 'everything came from the cache'}`)

  const ok = cfg.thumbs ? sheet(ranked, thumbsDir, path.join(out, 'sheet.png')) : false
  write(out, ranked, { date: today(), cfg, searches: cfg.queries.length, hits: hits.length, channels: channels.length, sheet: ok, shorts: shorts ? sh : null })
  console.log(`yt outliers: ${ranked.length} videos in ${path.join(out, 'outliers.md')}${ok ? ', thumbnails in sheet.png' : ''}`)
}

async function early(outDir, channels, n) {
  polite = politeSettings(activeConfig().outliers?.ytdlp)
  const cacheDir = path.join(outDir, 'cache')
  const parts = [`# First uploads of reference channels (${today()})`, '', "Oldest long-form uploads first. Score = views / the channel's median over all its long-form uploads."]
  for (const url of channels) {
    const c = channelEntries(cacheDir, url, null)
    if (!c) {
      console.error(`  could not read ${url}`)
      continue
    }
    const rows = earliest(c.entries, n)
    parts.push('', `## ${c.channel} (${c.followers ? fmtViews(c.followers) + ' subscribers, ' : ''}${c.entries.length} uploads listed)`, '', '| # | Views | Score | Length | Title |', '|---|---|---|---|---|')
    for (const r of rows) parts.push(`| ${r.n} | ${fmtViews(r.view_count)} | ${r.score ? r.score.toFixed(1) + 'x' : ''} | ${fmtDur(r.duration)} | [${cell(r.title)}](https://www.youtube.com/watch?v=${r.id}) |`)
    console.log(`  ${c.channel}: ${rows.length} early uploads`)
  }
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'early-uploads.md'), parts.join('\n') + '\n')
  console.log(`yt outliers: ${path.join(outDir, 'early-uploads.md')}`)
}

// The title test: reads the outliers.json in every folder of the finder dir (a list of rows with id, title and score) and writes one report.
function titles(dir, out) {
  if (!fs.existsSync(dir)) fail(`no finder folder at ${dir}`)
  const rows = []
  let folders = 0
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()) {
    const file = path.join(dir, f, 'outliers.json')
    if (!fs.existsSync(file)) continue
    let list
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { fail(`${file} is not valid JSON (${e.message})`) }
    if (!Array.isArray(list)) fail(`${file} is not a list of rows`)
    folders++
    for (const r of list) if (r && typeof r.id === 'string' && typeof r.title === 'string') rows.push({ id: r.id, title: r.title, score: Number(r.score) })
  }
  const result = titleTest(rows)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, renderTitleTest(result, { date: today(), folders }))
  console.log(`yt outliers: ${result.n} unique titles from ${folders} searches, written to ${out}`)
}

// yt outliers hooks: subtitles of the top picks, first `sec` seconds, one file. One yt-dlp call per video, no video downloaded.
function hooks(args) {
  polite = politeSettings(activeConfig().outliers?.ytdlp)
  const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)
  const valued = new Set(['--top', '--ids', '--sec', '--out'])
  const pos = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]))
  if (pos.length !== 1) fail('usage: yt outliers hooks <outliers.json | search out dir> [--top 8] [--ids a,b] [--sec 60] [--out hooks.md]')
  const given = path.resolve(pos[0])
  const file = fs.existsSync(given) && fs.statSync(given).isDirectory() ? path.join(given, 'outliers.json') : given
  if (!fs.existsSync(file)) fail(`${file} does not exist: run yt outliers search first`)
  let list
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { fail(`could not read ${file}: ${e.message}`) }
  const top = Number(opt('--top') ?? 8)
  const untilSec = Number(opt('--sec') ?? 60)
  if (!Number.isInteger(top) || top < 1) fail('--top needs a whole number, 1 or more')
  if (!Number.isFinite(untilSec) || untilSec <= 0) fail('--sec needs seconds')
  let picks
  try { picks = pickVideos(list, { top, ids: opt('--ids')?.split(',').map((x) => x.trim()).filter(Boolean) ?? null }) } catch (e) { fail(e.message) }
  if (!picks.length) fail(`${file} has no videos`)
  const dir = path.dirname(file)
  const subs = path.join(dir, 'subs')
  fs.mkdirSync(subs, { recursive: true })
  const sections = picks.map((v, k) => {
    let found = subFile(subs, v.id)
    let why = null
    if (!found) {
      const r = runYtdlp(YT_DLP, [...politeArgs(polite, { perVideo: true }), ...subArgs(subs)], `https://www.youtube.com/watch?v=${v.id}`, { spawnOpts: { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] } })
      found = subFile(subs, v.id)
      if (!found) why = r.error ? `yt-dlp did not run (${r.error.message})` : isBlock(r.stderr) ? 'yt-dlp was refused (bot check or 429); try again later' : r.status !== 0 ? `yt-dlp failed: ${String(r.stderr ?? '').trim().split('\n').pop()}` : 'the video has no English subtitles (a wordless video?)'
    }
    const lines = found ? vttLines(fs.readFileSync(found, 'utf8'), { untilSec }) : null
    if (found && !lines.length) why = `no spoken words in the first ${untilSec} s`
    console.error(`  ${k + 1}/${picks.length} ${v.id}: ${lines?.length ? `${lines.length} lines` : why}`)
    return videoSection(v, k, { lines, why, untilSec })
  })
  const out = path.resolve(opt('--out') ?? path.join(dir, 'hooks.md'))
  fs.writeFileSync(out, hooksMarkdown(sections, { source: file, untilSec }))
  console.log(`yt outliers hooks: ${picks.length} videos, written to ${out}`)
}

const USAGE = 'usage: yt outliers search <config.json> [--no-api] | yt outliers early <out dir> <channel url>... [--first 20] | yt outliers titles <finder dir> <out.md> | yt outliers hooks <outliers.json | dir> [--top 8] [--ids a,b] [--sec 60] [--out hooks.md]'
const args = process.argv.slice(2)
if (args[0] === 'search' && args[1] && !args[1].startsWith('--')) await search(path.resolve(args[1]), { noApi: args.includes('--no-api') })
else if (args[0] === 'early' && args[1] && args[2]) {
  const ni = args.indexOf('--first')
  const n = ni > 0 ? Number(args[ni + 1]) : 20
  await early(path.resolve(args[1]), args.slice(2).filter((a, i, all) => a !== '--first' && all[i - 1] !== '--first'), n)
} else if (args[0] === 'titles' && args[1] && args[2]) titles(path.resolve(args[1]), path.resolve(args[2]))
else if (args[0] === 'hooks') hooks(args.slice(1))
else {
  console.error(USAGE)
  process.exit(2)
}
