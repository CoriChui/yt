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
