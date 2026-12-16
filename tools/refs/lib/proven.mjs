// Proven candidates: videos that beat their own channel. Existing finder rows come first, `yt outliers search` runs only
// for queries those rows do not cover, and every multiple is recomputed here with the baseline of baseline.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

import { currentReportPath } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { multipleOf } from './baseline.mjs'
import { refsConfig, sharedDir } from './paths.mjs'

const DAY = 24 * 3600 * 1000
const HOUR = 3600
const fold = q => String(q).trim().replace(/\s+/g, ' ').toLowerCase()

const readRows = file => {
  try {
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/**
 * Rows the hook step and the idea's finder already made, and the cache folders beside them (their channel listings are
 * reused by the baseline). The idea folder is the directory of config.idea.report.
 */
export function existingRows({ root, config }) {
  const folders = []
  if (root) folders.push(path.join(root, 'hook', 'outliers'))
  const recorded = config?.idea?.report
  if (recorded) folders.push(path.join(path.dirname(currentReportPath(path.resolve(root ?? '.', recorded), config)), 'finder'))
  const rows = []
  const cacheDirs = []
  for (const dir of folders) {
    const got = readRows(path.join(dir, 'outliers.json'))
    if (!got.length) continue
    rows.push(...got)
    cacheDirs.push(path.join(dir, 'cache'))
    try {
      const cache = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'))?.cache
      if (typeof cache === 'string') cacheDirs.push(path.resolve(dir, cache))
    } catch {}
  }
  return { rows, cacheDirs: [...new Set(cacheDirs)] }
}

/** The search seam: writes the scout's config into outDir and runs `yt outliers search` on it. Returns its rows. */
export function makeRunSearch({ config, spawn = spawnSync, foundationRoot = FOUNDATION_ROOT }) {
  const cfg = refsConfig(config).proven
  return (queries, format, outDir) => {
    fs.mkdirSync(outDir, { recursive: true })
    const file = path.join(outDir, 'config.json')
    // The scout's own defaults cover the rest; top is wide because the cut to pull[1] happens here.
    fs.writeFileSync(file, `${JSON.stringify({ queries, format, out: outDir, cache: path.join(outDir, 'cache'), perQuery: cfg.pull[1], top: 100, thumbs: true }, null, 2)}\n`)
    const r = spawn(process.execPath, [path.join(foundationRoot, 'tools', 'outliers', 'outliers.mjs'), 'search', file], { encoding: 'utf8', maxBuffer: 1 << 26 })
    if (r.error || r.status !== 0) throw new Error(`yt refs: yt outliers search failed: ${r.error?.message ?? String(r.stderr ?? '').trim().split('\n').slice(-3).join(' ')}`)
    return readRows(path.join(outDir, 'outliers.json'))
  }
}

const dateOf = row => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(row.upload_date ?? ''))
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z`).toISOString() : null
}
const ageOf = (published, now) => (published ? Math.floor((now - Date.parse(published)) / DAY) : null)

function ageDrop(age, cfg) {
  if (age === null) return null
  if (age < cfg.minAgeDays) return `age under ${cfg.minAgeDays} days`
  if (age > cfg.maxAgeDays) return 'age over 3 years'
  return null
}

function formatDrop(row, format) {
  const d = row.duration
  if (!Number.isFinite(d)) return null
  if (format === 'shorts') return d > 180 ? 'wrong format' : null
  return d < 61 ? 'wrong format' : null
}

function durationDrop(row, format) {
  if (format !== 'long' || !(row.duration > 2 * HOUR)) return null
  if (row.duration > 3 * HOUR) return 'duration over 3 hours'
  return row.live_status ? 'duration over 2 hours, a stream' : null
}

// One row per id: queries joined, best finder score kept.
function merge(rows) {
  const byId = new Map()
  for (const r of rows) {
    if (!r?.id) continue
    const have = byId.get(r.id)
    if (!have) {
      byId.set(r.id, { ...r, queries: [...new Set(r.queries ?? (r.query ? [r.query] : []))] })
      continue
    }
    have.queries = [...new Set([...have.queries, ...(r.queries ?? (r.query ? [r.query] : []))])]
    if ((r.score ?? -Infinity) > (have.score ?? -Infinity)) Object.assign(have, { ...r, queries: have.queries })
  }
  return [...byId.values()]
}

/**
 * Candidates (lane proven) from existing rows plus a search for the queries they do not cover. Rows with a drop stay in
 * the list. Rows are tried best finder score first until pull[1] rows have no drop. cacheDirs: where listings may
 * already sit (existingRows gives them); the new search's cache is added.
 */
export async function provenCandidates({ queriesDoc, root, config, existing = [], cacheDirs = [], runSearch, fetchFeed, listingOf, now = Date.now() }) {
  const cfg = refsConfig(config).proven
  const format = queriesDoc.format ?? 'long'
  const covered = new Set(existing.flatMap(r => (r.queries ?? (r.query ? [r.query] : [])).map(fold)))
  const todo = queriesDoc.queries.map(x => x.q).filter(q => !covered.has(fold(q)))
  const outDir = path.join(sharedDir(config), 'search', queriesDoc.hash)
  const found = todo.length ? await runSearch(todo, format, outDir) : []
  const rows = merge([...existing, ...found]).sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity))
  const dirs = [...cacheDirs, path.join(outDir, 'cache')]

  const onChannel = new Map()
  for (const r of rows) onChannel.set(r.channel_id, [...(onChannel.get(r.channel_id) ?? []), r.id])
  const feeds = new Map()
  const feedOf = async id => {
    if (!feeds.has(id)) feeds.set(id, (await fetchFeed(id, format)) ?? null)
    return feeds.get(id)
  }

  const out = []
  let kept = 0
  for (const r of rows) {
    if (kept >= cfg.pull[1]) break
    let published_at = dateOf(r)
    let age_days = ageOf(published_at, now)
    const c = {
      id: r.id, title: r.title, channel: r.channel, channel_id: r.channel_id, view_count: r.view_count, duration: r.duration ?? null,
      published_at, age_days, lane: 'proven', queries: r.queries, multiple: null, baseline: null, velocity: null, drop: null,
    }
    out.push(c)
    c.drop = formatDrop(r, format) ?? ageDrop(age_days, cfg)
    if (c.drop) continue
    const feed = await feedOf(r.channel_id)
    const fed = feed?.find(f => f.id === r.id)
    if (fed) {
      c.published_at = fed.published_at
      c.age_days = ageOf(fed.published_at, now)
      c.drop = ageDrop(c.age_days, cfg)
      if (c.drop) continue
    }
    const listing = listingOf({ config, channelId: r.channel_id, format, cacheDirs: dirs, now })
    if (!listing?.entries?.length) {
      c.drop = 'baseline listing not available'
      continue
    }
    const m = multipleOf({ hit: r, listing: listing.entries, feed, otherHits: new Set((onChannel.get(r.channel_id) ?? []).filter(id => id !== r.id)), now, cfg, format })
    if (m.multiple === null) {
      c.drop = m.why
      continue
    }
    c.multiple = m.multiple
    c.baseline = { median: m.median, videos: m.videos, age_skip: m.age_skip }
    c.drop = durationDrop(r, format)
    if (!c.drop) kept++
  }
  return out
}
