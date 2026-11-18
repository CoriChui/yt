#!/usr/bin/env node
// yt outliers search <config.json>          videos that beat their own channel's usual views, for a list of searches
// yt outliers early <out dir> <channel>...   a channel's first uploads, to see how it packaged its early work
// yt outliers titles <finder dir> <out.md>   title length, a number, first person and Title Case against the outlier scores in the finder folders
//
// Public data only, through yt-dlp: no accounts, no API keys. Ported from nes-rebuild tools/outliers.
// How-to: docs/how-to/find-outlier-videos.md.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cached } from './lib/cache.mjs'
import { videoDetail } from './lib/detail.mjs'
import { baseline, earliest, rank } from './lib/score.mjs'
import { fmtDur, fmtViews, renderMarkdown } from './lib/render.mjs'
import { renderTitleTest, titleTest } from './lib/title-test.mjs'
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
function ytdlp(args, target) {
  lastError = ''
  const r = spawnSync(YT_DLP, ['--no-warnings', ...args, '--', target], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: TIMEOUT_SEC * 1000 })
  if (r.error?.code === 'ETIMEDOUT') fail(`${YT_DLP} did not finish in ${TIMEOUT_SEC} s for ${target}; try again, or set YT_DLP_TIMEOUT_SEC higher`)
  if (r.error) fail(`could not run ${YT_DLP} (brew install yt-dlp, or set YT_DLP): ${r.error.message}`)
  if (r.status !== 0) {
    lastError = r.stderr ?? ''
    return null
  }
  return JSON.parse(r.stdout)
}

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
function settings(fileCfg) {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
  const { fixture: _f, out: _o, ...base } = loadConfigOrExit(root, 'yt outliers').config.outliers ?? {}
  return { ...base, ...fileCfg }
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

async function search(cfgFile) {
  const fileCfg = readJson(cfgFile, 'the search config')
  const cfg = settings(fileCfg)
  if (!Array.isArray(cfg.queries) || !cfg.queries.length) fail(`${cfgFile}: the config needs a "queries" list`)
  const base = path.dirname(cfgFile)
  const out = path.resolve(base, cfg.out ?? '.')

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
  const hits = []
  for (const [i, q] of cfg.queries.entries()) {
    const d = cached(path.join(cacheDir, `search-${key(q + cfg.perQuery)}.json`), 7, () => ytdlp(['--flat-playlist', '-J'], `ytsearch${cfg.perQuery}:${q}`))
    const n = (d?.entries ?? []).length
    for (const e of d?.entries ?? []) hits.push({ id: e.id, title: e.title, channel: e.channel, channel_id: e.channel_id, view_count: e.view_count, duration: e.duration, query: q })
    console.log(`  search ${i + 1}/${cfg.queries.length}: ${n} results for "${q}"`)
  }

  const channels = [...new Set(hits.map(h => h.channel_id).filter(Boolean))]
  const baselines = new Map()
  const followers = new Map()
  for (const [i, id] of channels.entries()) {
    const c = channelEntries(cacheDir, `https://www.youtube.com/channel/${id}`, cfg.channelSample + cfg.skipNewest)
    const b = c ? baseline(c.entries, { skipNewest: cfg.skipNewest }) : null
    baselines.set(id, b ? { ...b, followers: c.followers } : null)
    followers.set(id, c?.followers ?? null)
    if ((i + 1) % 25 === 0 || i + 1 === channels.length) console.log(`  channels ${i + 1}/${channels.length}`)
  }

  const ranked = rank(hits, baselines, { minViews: cfg.minViews, minDurationSec: cfg.minDurationSec, maxFollowers: cfg.maxFollowers }).slice(0, cfg.top)
  const thumbsDir = path.join(out, 'thumbs')
  if (cfg.thumbs) fs.mkdirSync(thumbsDir, { recursive: true })
  const problems = path.join(out, 'detail-problems.json')
  fs.rmSync(problems, { force: true })
  let failed = 0
  let streak = 0
  let reason = ''
  for (const [i, h] of ranked.entries()) {
    h.rank = i + 1
    h.followers = followers.get(h.channel_id)
    // video2-: the detail gained comment_count, so older cache files are not reused
    let d = null
    if (streak < GIVE_UP_AFTER) {
      d = cached(path.join(cacheDir, `video2-${h.id}.json`), 30, () => videoDetail(ytdlp(['-J', '--skip-download'], `https://www.youtube.com/watch?v=${h.id}`)))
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

  const ok = cfg.thumbs ? sheet(ranked, thumbsDir, path.join(out, 'sheet.png')) : false
  write(out, ranked, { date: today(), cfg, searches: cfg.queries.length, hits: hits.length, channels: channels.length, sheet: ok })
  console.log(`yt outliers: ${ranked.length} videos in ${path.join(out, 'outliers.md')}${ok ? ', thumbnails in sheet.png' : ''}`)
}

async function early(outDir, channels, n) {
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

const USAGE = 'usage: yt outliers search <config.json> | yt outliers early <out dir> <channel url>... [--first 20] | yt outliers titles <finder dir> <out.md>'
const args = process.argv.slice(2)
if (args[0] === 'search' && args[1]) await search(path.resolve(args[1]))
else if (args[0] === 'early' && args[1] && args[2]) {
  const ni = args.indexOf('--first')
  const n = ni > 0 ? Number(args[ni + 1]) : 20
  await early(path.resolve(args[1]), args.slice(2).filter((a, i, all) => a !== '--first' && all[i - 1] !== '--first'), n)
} else if (args[0] === 'titles' && args[1] && args[2]) titles(path.resolve(args[1]), path.resolve(args[2]))
else {
  console.error(USAGE)
  process.exit(2)
}
