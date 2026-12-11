// yt outliers hooks: the opening words of the top outliers, for a hook, wedge and moat read. It picks the videos from an
// outliers.json, fetches their English subtitles (auto or written) with yt-dlp, keeps the first 60 s of each as plain
// lines with their times, and writes one Markdown file an agent reads. The reading itself (what the hook is, the wedge,
// the moat) stays the agent's job. First used for an animated story, 2026-12-08.
import fs from 'node:fs'
import path from 'node:path'

import { fmtDur, fmtViews } from './render.mjs'
import { localDate } from '../../core/lib/local-date.mjs'

const tsSec = (t) => {
  const m = String(t).trim().match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * The spoken lines of a WebVTT file up to untilSec: [{ at, text }]. YouTube's auto captions roll: each cue repeats the line
 * before and adds a word-timed new one, so a line already said in the last few lines is dropped. Tags and [Music]-style
 * notes are removed.
 */
export function vttLines(vtt, { untilSec = 60 } = {}) {
  const out = []
  const recent = []
  for (const block of String(vtt ?? '').replace(/\r/g, '').split(/\n\n+/)) {
    const rows = block.split('\n')
    const timing = rows.findIndex((r) => r.includes('-->'))
    if (timing < 0) continue
    const at = tsSec(rows[timing].split('-->')[0])
    if (at === null || at >= untilSec) continue
    for (const row of rows.slice(timing + 1)) {
      const text = row.replace(/<[^>]+>/g, '').replace(/\[[^\]]*\]/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
      if (!text || recent.includes(text)) continue
      out.push({ at, text })
      recent.push(text)
      if (recent.length > 3) recent.shift()
    }
  }
  return out
}

/** The videos to read: the ids given, in that order, else the top `top` by rank (then score). list: an outliers.json array. */
export function pickVideos(list, { top = 8, ids = null } = {}) {
  const all = Array.isArray(list) ? list.filter((v) => v && typeof v.id === 'string') : []
  if (ids?.length) {
    const missing = ids.filter((id) => !all.some((v) => v.id === id))
    if (missing.length) throw new Error(`not in the outliers list: ${missing.join(', ')}`)
    return ids.map((id) => all.find((v) => v.id === id))
  }
  return [...all].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || (b.score ?? 0) - (a.score ?? 0)).slice(0, top)
}

/** The yt-dlp arguments that write a video's English subtitles (written ones first, else auto) into dir, no video. */
export const subArgs = (dir) => ['--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', 'en.*,en', '--sub-format', 'vtt', '-o', path.join(dir, '%(id)s.%(ext)s')]

/** The subtitle file yt-dlp wrote for a video in dir (en first), or null. */
export function subFile(dir, id) {
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return null
  }
  const mine = names.filter((n) => n.startsWith(`${id}.`) && n.endsWith('.vtt')).sort((a, b) => (a === `${id}.en.vtt` ? -1 : b === `${id}.en.vtt` ? 1 : a.localeCompare(b)))
  return mine.length ? path.join(dir, mine[0]) : null
}

/** One video's section of the file. v: an outliers.json entry; lines from vttLines, or null with `why`. */
export function videoSection(v, k, { lines, why = null, untilSec = 60 }) {
  const date = /^\d{8}$/.test(String(v.upload_date ?? '')) ? `${v.upload_date.slice(0, 4)}-${v.upload_date.slice(4, 6)}-${v.upload_date.slice(6)}` : null
  const facts = [
    v.channel ? `${v.channel}${Number.isFinite(v.followers) ? ` (${fmtViews(v.followers)} subs)` : ''}` : null,
    Number.isFinite(v.view_count) ? `${fmtViews(v.view_count)} views` : null,
    Number.isFinite(v.score) ? `${v.score.toFixed(v.score >= 10 ? 0 : 1)}x its channel's median` : null,
    Number.isFinite(v.duration) ? fmtDur(v.duration) : null,
    date,
  ].filter(Boolean)
  const desc = String(v.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const body = lines?.length ? lines.map((l) => `${mmss(l.at)} ${l.text}`).join('\n') : `(no words: ${why ?? 'no English subtitles'})`
  return [
    `## ${k + 1}. ${v.title ?? v.id}`,
    '',
    `https://www.youtube.com/watch?v=${v.id}`,
    '',
    facts.join(', '),
    ...(desc ? ['', `Description: ${desc}${String(v.description ?? '').length > 300 ? '...' : ''}`] : []),
    '',
    `First ${untilSec} s:`,
    '',
    '```',
    body,
    '```',
    '',
  ].join('\n')
}

/** The whole file: a short head that says what it is for, then one section per video. */
export function hooksMarkdown(sections, { source, untilSec = 60, at = new Date() }) {
  return [
    `# Opening words of the top outliers`,
    '',
    `From ${source}, ${localDate(at)}. The first ${untilSec} s of each video's English subtitles (auto captions when the video has no written ones), with the time each line starts. A video with no words says why: a 429 or a wordless video (a chat skit) means its hook is in the picture, the title and the thumbnail.`,
    '',
    'For the reader: per video, say the hook (what the first lines promise and the picture they paint), the wedge (the one twist that makes it different) and the moat (what a copy could not easily take), then what the set says for our video. See docs/how-to/find-outlier-videos.md.',
    '',
    ...sections,
  ].join('\n')
}
