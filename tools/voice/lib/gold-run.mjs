// The disk and yt-dlp side of the gold set (owner, 2026-12-15: "how do we get real golden sets"). For each public video id it
// fetches the info json (with YouTube's Most Replayed heatmap) and the auto captions once into a cache, then lib/gold.mjs cuts
// the replayed and skipped passages. Only public ids, titles and captions land on disk; no keys, no cookies. yt-dlp is injected
// (`fetch`) so tests run with a fake; the real one is $YT_DLP or yt-dlp.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseVtt } from './captions.mjs'
import { entriesFor, mergeGold } from './gold.mjs'

/** yt-dlp arguments for one id: info json and auto captions, no video. */
export const fetchArgs = (id, dir) => ['--skip-download', '--write-info-json', '--write-auto-subs', '--sub-langs', 'en-orig,en', '--sub-format', 'vtt', '--no-warnings', '--ignore-errors', '--sleep-subtitles', '2', '-o', join(dir, '%(id)s.%(ext)s'), '--', `https://www.youtube.com/watch?v=${id}`]

/** The real fetch: runs yt-dlp for one id. Resolves { code }. */
export const ytDlpFetch = (id, dir, { bin = process.env.YT_DLP || 'yt-dlp' } = {}) =>
  new Promise((resolve) => {
    const c = spawn(bin, fetchArgs(id, dir), { stdio: 'ignore' })
    c.on('error', () => resolve({ code: 127 }))
    c.on('close', (code) => resolve({ code: code ?? 1 }))
  })

/** The caption file of an id in dir (en-orig first, then en), or null. */
export function captionOf(dir, id) {
  const names = existsSync(dir) ? readdirSync(dir) : []
  for (const n of [`${id}.en-orig.vtt`, `${id}.en.vtt`]) if (names.includes(n)) return join(dir, n)
  return null
}

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}

/** The video list: outliers.json rows and the style's research videos.json rows, one per id, with the styles each belongs to. */
export function sourcesOf({ outliers = [], research = [], style = null }) {
  const by = new Map()
  const add = (id, row, from) => {
    if (!id) return
    const cur = by.get(id) ?? { id, channel: '', title: '', views: null, duration: 0, from: [] }
    by.set(id, { ...cur, channel: cur.channel || row.channel || '', title: cur.title || row.title || '', views: cur.views ?? row.view_count ?? row.views ?? null, duration: cur.duration || row.duration || row.length_s || 0, from: [...new Set([...cur.from, from])] })
  }
  for (const o of outliers) add(o.id, o, 'outliers')
  for (const r of research) add(r.id, r, style ? `style:${style}` : 'style')
  return [...by.values()]
}

/**
 * Builds the gold entries for a list of videos. cacheDir holds <id>.info.json and the captions; an id with an info json is not
 * fetched again (an id yt-dlp had no heatmap for keeps a <id>.nodata marker). Runs `jobs` fetches at a time.
 * Returns { entries, videos: [{ id, status, peaks, dips, silent }], fetched }.
 */
export async function buildGold({ sources, cacheDir, fetch = ytDlpFetch, jobs = 3, say = () => {}, opts = {} }) {
  mkdirSync(cacheDir, { recursive: true })
  const entries = []
  const videos = []
  let fetched = 0
  const one = async (src) => {
    const info = join(cacheDir, `${src.id}.info.json`)
    const nodata = join(cacheDir, `${src.id}.nodata`)
    const nocaps = join(cacheDir, `${src.id}.nocaps`)
    // done: no heatmap, no captions on YouTube (code 0 and none written), or both files there. A failed or rate-limited
    // caption fetch (code 1 with the info json written) is retried on the next run.
    const done = () => existsSync(nodata) || existsSync(nocaps) || (existsSync(info) && captionOf(cacheDir, src.id))
    let code = 0
    if (!done()) {
      fetched++
      code = (await fetch(src.id, cacheDir)).code
    }
    const j = readJson(info)
    if (!j) return videos.push({ id: src.id, status: code ? `yt-dlp failed (${code})` : 'no info' })
    if (!Array.isArray(j.heatmap) || !j.heatmap.length) {
      writeFileSync(nodata, '')
      return videos.push({ id: src.id, status: 'no heatmap' })
    }
    const cap = captionOf(cacheDir, src.id)
    if (!cap) {
      if (!code) writeFileSync(nocaps, '')
      return videos.push({ id: src.id, status: code ? `no captions (yt-dlp ${code}, retry later)` : 'no captions' })
    }
    const cues = parseVtt(readFileSync(cap, 'utf8'))
    const { entries: es, count } = entriesFor({ id: src.id, channel: j.channel ?? src.channel, title: j.title ?? src.title, view_count: j.view_count ?? src.views, duration: j.duration ?? src.duration, heatmap: j.heatmap }, cues, { ...opts, styles: src.from })
    entries.push(...es)
    videos.push({ id: src.id, status: 'ok', ...count })
  }
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs, sources.length) }, async () => {
    while (next < sources.length) {
      const src = sources[next++]
      say(`${next}/${sources.length} ${src.id}`)
      await one(src)
    }
  }))
  return { entries, videos, fetched }
}

export { mergeGold }
