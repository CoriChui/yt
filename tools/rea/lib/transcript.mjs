// The timed English transcript of a video: written subtitles, else auto captions, through the same yt-dlp calls and reader
// as `yt outliers hooks`, but over the whole video.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { subArgs, subFile, vttLines } from '../../outliers/lib/hooks.mjs'

const r1 = (n) => Math.round(n * 10) / 10

/** [{ at, text }] from a VTT string over the whole video. `at` is rounded to 0.1 s (the "t:12.4" evidence refs). */
export const linesFromVtt = (vtt, duration) => vttLines(vtt, { untilSec: duration + 1 }).map((l) => ({ at: r1(l.at), text: l.text }))

/** Fetches a URL's subtitles with yt-dlp (the binary in $YT_DLP, else yt-dlp) into dir; returns the .vtt path or null. */
export function fetchSubs(url, id, dir, { bin = process.env.YT_DLP || 'yt-dlp' } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  spawnSync(bin, ['--no-warnings', ...subArgs(dir), '--', url], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return subFile(dir, id)
}

/** The YouTube id of a watch, youtu.be, shorts or embed link, else null. */
export function videoIdOf(url) {
  try {
    const u = new URL(url)
    const v = u.searchParams.get('v') ?? (u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1])
    return v && /^[A-Za-z0-9_-]{6,}$/.test(v) ? v : null
  } catch {
    return null
  }
}

/** A .vtt that yt outliers already saved for this id, searched in the given folders in order: { file, dir } or null. */
export function savedSubs(id, dirs) {
  if (!id) return null
  for (const dir of dirs) {
    const file = subFile(dir, id)
    if (file) return { file, dir }
  }
  return null
}

/** A .vtt next to a local file (same name, or name.en), else null. */
export function sideSubs(file) {
  const base = file.slice(0, file.length - path.extname(file).length)
  return [`${base}.en.vtt`, `${base}.vtt`].find((p) => fs.existsSync(p)) ?? null
}

/** The transcript of a source: { lines, why }. why says what is missing when lines is empty. */
export function readTranscript(vttPath, duration) {
  if (!vttPath) return { lines: [], why: 'no English subtitles found' }
  const lines = linesFromVtt(fs.readFileSync(vttPath, 'utf8'), duration)
  return lines.length ? { lines, why: null } : { lines: [], why: 'the subtitle file had no spoken lines' }
}
