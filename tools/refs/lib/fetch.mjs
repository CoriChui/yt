// Wave 1 of yt refs: one video's slim yt-dlp snapshot, thumbnail and storyboard sprite sheets, into the library
// (<output base>/_study/<id>/refs/). A control gets the snapshot and thumbnail only. Everything that touches the network or
// the machine goes through deps, so a test never needs either.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { isRecording as realIsRecording } from '../../../hooks/lib/context.mjs'
import { mapLimit, politeArgs, politeSettings } from '../../outliers/lib/polite.mjs'
import { isBlock, runYtdlpAsync } from '../../outliers/lib/ytdlp.mjs'
import { libraryDir, refsConfig } from './paths.mjs'
import { loadRubric, readRecord, writeRecord } from './records.mjs'

const DAY = 24 * 3600 * 1000
const STOP_AFTER = 5
const APIFY_AFTER = 2
const THUMBS = ['maxresdefault', 'sddefault', 'mqdefault']
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z')

function publishedAt(d) {
  if (num(d.timestamp) !== null) return iso(d.timestamp * 1000)
  if (/^\d{8}$/.test(d.upload_date ?? '')) return `${d.upload_date.slice(0, 4)}-${d.upload_date.slice(4, 6)}-${d.upload_date.slice(6)}T00:00:00Z`
  return null
}

/** The storyboard format to keep: sb0 when present, else the largest sb* (most pixels per tile). */
function pickStoryboard(formats) {
  const sbs = (formats ?? []).filter((f) => /^sb\d+$/.test(f.format_id ?? '') && Array.isArray(f.fragments) && f.fragments.length)
  if (!sbs.length) return null
  const f = sbs.find((x) => x.format_id === 'sb0') ?? sbs.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
  const rows = f.rows
  const cols = f.columns
  return {
    level: f.format_id,
    width: f.width,
    height: f.height,
    rows,
    cols,
    tile_sec: f.fragments[0].duration / (rows * cols),
    fragments: f.fragments.map((x) => ({ url: x.url, duration: x.duration })),
  }
}

/** A yt-dlp --dump-single-json record cut down to what the study keeps. */
export function slimSnapshot(dump, { lane, now, rubricVersion }) {
  const published = publishedAt(dump)
  const heat = Array.isArray(dump.heatmap) && dump.heatmap.length ? dump.heatmap.map((h) => ({ start: h.start_time, end: h.end_time, value: h.value })) : null
  return {
    schema_version: 1,
    rubric_version: rubricVersion,
    fetched_at: new Date(now).toISOString(),
    lane,
    id: dump.id,
    title: dump.title ?? '',
    channel: dump.channel ?? dump.uploader ?? '',
    channel_id: dump.channel_id ?? '',
    followers: num(dump.channel_follower_count),
    published_at: published,
    duration: num(dump.duration),
    view_count: num(dump.view_count),
    like_count: num(dump.like_count),
    comment_count: num(dump.comment_count),
    tags: Array.isArray(dump.tags) ? dump.tags : [],
    description: typeof dump.description === 'string' ? dump.description : null,
    language: typeof dump.language === 'string' ? dump.language : null,
    chapters: (dump.chapters ?? []).map((c) => ({ start: c.start_time, end: c.end_time, title: c.title ?? '' })),
    heatmap: heat,
    heatmap_reason: heat ? null : 'not in the page',
    live_status: dump.live_status ?? null,
    storyboard: pickStoryboard(dump.formats),
    thumb: null,
    refetch_after: lane === 'trending' && published ? iso(Date.parse(published) + 14 * DAY) : null,
    refetched_at: null,
  }
}

// ---- seams, real versions

async function realGet(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
  return { status: res.status, body: Buffer.from(await res.arrayBuffer()) }
}

function realMagick(from, to) {
  const r = spawnSync('magick', [from, '-quality', '90', to], { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new Error(`magick could not convert ${path.basename(from)}: ${r.error?.message ?? r.stderr.trim().split('\n')[0]}`)
}

/** The Apify token from the Keychain, or null. Never logged. */
function realApifyToken() {
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'apify-api-token', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch {
    return null
  }
}

/** Runs the actor on the ids and returns its items. The token goes in the Authorization header only. */
async function realApify({ actor, token, ids }) {
  const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actor.replace('/', '~'))}/run-sync-get-dataset-items`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startUrls: ids.map((id) => ({ url: `https://www.youtube.com/watch?v=${id}` })), maxResults: 1 }),
    signal: AbortSignal.timeout(600000),
  })
  if (!res.ok) throw new Error(`Apify answered ${res.status}`)
  return res.json()
}

const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`

// ---- Apify items into a yt-dlp-shaped dump (heatmap and storyboard stay absent)

function secondsOf(v) {
  if (typeof v === 'number') return v
  if (typeof v !== 'string' || !/^\d+(:\d+){0,2}$/.test(v)) return null
  return v.split(':').reduce((a, p) => a * 60 + Number(p), 0)
}

export function dumpFromApify(item) {
  const date = item.date ?? item.uploadDate ?? null
  const ts = date ? Date.parse(date) : NaN
  return {
    id: item.id,
    title: item.title,
    channel: item.channelName ?? item.channel,
    channel_id: item.channelId,
    channel_follower_count: item.numberOfSubscribers ?? null,
    timestamp: Number.isNaN(ts) ? null : Math.floor(ts / 1000),
    duration: secondsOf(item.duration),
    view_count: item.viewCount ?? null,
    like_count: item.likes ?? null,
    comment_count: item.commentsCount ?? null,
    tags: item.hashtags ?? [],
    description: item.text ?? item.description ?? null,
    live_status: 'not_live',
    chapters: [],
    formats: [],
  }
}

// ---- files

async function saveThumb(id, dir, get) {
  for (const size of THUMBS) {
    const r = await get(`https://i.ytimg.com/vi/${id}/${size}.jpg`)
    if (r.status === 200 && r.body.length) {
      fs.writeFileSync(path.join(dir, 'thumb.jpg'), r.body)
      return { file: 'thumb.jpg', size }
    }
  }
  return null
}

const isWebp = (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'

async function saveSprites(fragments, dir, { get, magick }) {
  const out = path.join(dir, 'sprites')
  fs.mkdirSync(out, { recursive: true })
  for (const [i, f] of fragments.entries()) {
    const name = `sb-${String(i).padStart(2, '0')}`
    const jpg = path.join(out, `${name}.jpg`)
    if (fs.existsSync(jpg)) continue
    const r = await get(f.url)
    if (r.status !== 200 || !r.body.length) throw new Error(`sprite ${i} answered ${r.status}`)
    if (isWebp(r.body)) {
      const webp = path.join(out, `${name}.webp`)
      fs.writeFileSync(webp, r.body)
      magick(webp, jpg)
    } else fs.writeFileSync(jpg, r.body)
  }
}

const RANK = { control: 0, trending: 1, proven: 2 }
const refetchDue = (snap, now) => Boolean(snap.refetch_after) && !snap.refetched_at && now >= Date.parse(snap.refetch_after)

/**
 * One video. state: ok (fetched), kept (already in the library), blocked (YouTube refused, nothing written) or failed.
 * A snapshot is written last of the files, so one on disk means the others are there too.
 */
export async function fetchVideo(id, { lane: asked, config, deps = {}, refresh = false, now = deps.now ?? Date.now() }) {
  const dir = libraryDir(config, id)
  const file = path.join(dir, 'snapshot.json')
  const old = readRecord(file, { kind: 'snapshot' })
  // The library is shared: the lane only goes up (proven over trending over control), never down.
  const oldRank = old ? (RANK[old.lane] ?? RANK.proven) : -1
  const lane = oldRank > RANK[asked] ? old.lane : asked
  const raised = old && RANK[lane] > oldRank
  // A control has no sprites, and their signed URLs in the old snapshot have expired: a control now needed full is fetched again.
  const needsFull = raised && old.lane === 'control'
  const refetch = old && !refresh && !needsFull && refetchDue(old, now)
  const polite = politeSettings(config.outliers?.ytdlp)
  const run = deps.run ?? ((args, target) => runYtdlpAsync('yt-dlp', args, target, { timeoutMs: 120000 }))
  const get = deps.get ?? realGet
  const magick = deps.magick ?? realMagick
  const transcribe = deps.transcribe ?? (async () => null)
  const measure = deps.measure ?? (async () => null)
  const full = lane !== 'control'

  // A control gets the measures too (the report pairs it with its proven video on title and thumbnail), but no transcript.
  // refetched tells measure the snapshot has new numbers, so it recomputes what it stored before.
  const finish = async (snap, state, refetched = false) => {
    try {
      if (full) await transcribe(id, dir, { duration: snap.duration, language: snap.language })
      await measure(id, dir, snap, { refetched })
    } catch (e) {
      return { id, state: 'failed', why: `after the snapshot: ${e.message}` }
    }
    return { id, state }
  }

  if (old && !refresh && !refetch && !needsFull) {
    if (!raised) return finish(old, 'kept')
    const up = { ...old, lane }
    writeRecord(file, up)
    return finish(up, 'kept')
  }

  const r = await run(['-J', '--skip-download', ...politeArgs(polite, { perVideo: true })], watchUrl(id))
  if (r.error || r.status !== 0) {
    if (isBlock(r.stderr)) return { id, state: 'blocked', why: 'YouTube refused (bot check or 429)' }
    return { id, state: 'failed', why: (r.error?.message ?? String(r.stderr).split('\n').find((l) => l.trim()) ?? 'yt-dlp failed').trim() }
  }
  let dump
  try {
    dump = JSON.parse(r.stdout)
  } catch {
    return { id, state: 'failed', why: 'yt-dlp gave no JSON' }
  }
  if (dump.id !== id) return { id, state: 'failed', why: `yt-dlp answered for ${dump.id}, not ${id}` }
  const snap = slimSnapshot(dump, { lane, now, rubricVersion: loadRubric().version })

  try {
    fs.mkdirSync(dir, { recursive: true })
    if (refetch) {
      snap.thumb = old.thumb
      snap.refetch_after = old.refetch_after
      snap.refetched_at = new Date(now).toISOString()
    } else {
      snap.thumb = await saveThumb(id, dir, get)
      if (full && snap.storyboard) await saveSprites(snap.storyboard.fragments, dir, { get, magick })
    }
  } catch (e) {
    return { id, state: 'failed', why: e.message }
  }
  writeRecord(file, snap)
  return finish(snap, 'ok', Boolean(refetch))
}

const LANES = [['proven', 'proven'], ['trending', 'trending'], ['controls', 'control']]

/** Every video of set.json. Stops asking after 5 refusals in a row. Returns the counts and the per-video results. */
export async function fetchAll(set, { config, root, deps = {}, refresh = false } = {}) {
  const log = deps.log ?? ((l) => console.log(l))
  const now = deps.now ?? Date.now()
  if ((deps.isRecording ?? realIsRecording)(config, root)) throw new Error('yt refs: OBS is recording; fetch waits until it stops')
  const cfg = refsConfig(config)
  const polite = politeSettings(config.outliers?.ytdlp)

  const seen = new Set()
  const items = []
  for (const [key, lane] of LANES) {
    for (const row of set?.[key] ?? []) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      items.push({ id: row.id, lane })
    }
  }

  const call = (item, d = deps) => fetchVideo(item.id, { lane: item.lane, config, deps: { ...d, now }, refresh, now })
  const results = []
  const say = (r) => log(`${r.state === 'ok' ? 'fetched' : r.state} ${r.id}${r.why ? `: ${r.why}` : ''}`)

  // Apify: only after two refusals in a row, only with an actor in the config and a token in the Keychain.
  let apifyState = null // null untried, 'off', or 'on'
  const apifyOn = () => {
    if (apifyState) return apifyState === 'on'
    if (!cfg.apify?.actor) {
      log('Apify fallback is off: set refs.apify.actor in the config to an Apify YouTube scraper actor to turn it on (a run spends the free monthly credit)')
      apifyState = 'off'
    } else if (!(deps.apifyToken ?? realApifyToken)()) {
      log('Apify fallback is off: no apify-api-token in the Keychain')
      apifyState = 'off'
    } else apifyState = 'on'
    return apifyState === 'on'
  }
  const viaApify = async (batch) => {
    const token = (deps.apifyToken ?? realApifyToken)()
    let got
    try {
      got = await (deps.apify ?? realApify)({ actor: cfg.apify.actor, token, ids: batch.map((b) => b.id) })
    } catch (e) {
      log(`Apify fallback failed: ${e.message}; leaving them blocked`)
      apifyState = 'off'
      return 0
    }
    const byId = new Map((got ?? []).filter((x) => x?.id).map((x) => [x.id, dumpFromApify(x)]))
    let recovered = 0
    for (const b of batch) {
      const d = byId.get(b.id)
      if (!d) continue
      const res = await call(b, { ...deps, run: async () => ({ status: 0, stdout: JSON.stringify(d), stderr: '' }) })
      Object.assign(b.result, res)
      if (res.state === 'ok') recovered++
      log(`${res.state === 'ok' ? 'fetched' : res.state} ${b.id} (via Apify)${res.why ? `: ${res.why}` : ''}`)
    }
    return recovered
  }

  let streak = 0
  const blockedItems = []
  const outcome = await mapLimit(
    items,
    polite.maxParallel,
    async (item) => {
      const result = await call(item)
      if (result.state === 'blocked') {
        blockedItems.push({ ...item, result })
        if (streak + 1 >= APIFY_AFTER && apifyOn()) {
          const batch = blockedItems.filter((b) => b.result.state === 'blocked' && !b.tried)
          for (const b of batch) b.tried = true
          const recovered = await viaApify(batch)
          streak = result.state === 'blocked' ? (recovered ? 1 : streak + 1) : 0
          if (result.state !== 'blocked') return result
        } else streak++
      } else if (result.state !== 'kept') streak = 0
      say(result)
      return result
    },
    { stop: () => streak >= STOP_AFTER },
  )

  const unstarted = items.filter((_, i) => outcome[i] === undefined)
  for (const item of unstarted) results.push({ id: item.id, state: 'blocked', why: `not asked: stopped after ${STOP_AFTER} refusals in a row` })
  results.push(...outcome.filter(Boolean))
  const count = (s) => results.filter((r) => r.state === s).length
  const summary = { fetched: count('ok'), kept: count('kept'), blocked: count('blocked'), failed: count('failed'), results }
  log(`fetched ${summary.fetched}, kept ${summary.kept}, blocked ${summary.blocked} (run again later), failed ${summary.failed}`)
  return summary
}
