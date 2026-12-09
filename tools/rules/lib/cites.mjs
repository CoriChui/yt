// Proves each citation is real: the transcript exists, the timestamp is inside the video,
// and the quote (when there is one) is said near that timestamp.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const TAIL_SEC = 30
const WORDS_PER_SEC = 2.5

/** "m:ss" or "h:mm:ss" to seconds. NaN when it is neither. */
export function toSeconds(at) {
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(String(at))
  if (!m) return NaN
  return m[3] === undefined ? +m[1] * 60 + +m[2] : +m[1] * 3600 + +m[2] * 60 + +m[3]
}

/** Folders to look for transcripts in: YT_RULES_TRANSCRIPTS (colon-separated), else the two default corpora. */
export function defaultRoots(env = process.env) {
  if (env.YT_RULES_TRANSCRIPTS) return env.YT_RULES_TRANSCRIPTS.split(':').filter(Boolean)
  const roots = []
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: FOUNDATION_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    roots.push(join(dirname(common), 'workspace/features/learning-material/transcripts'))
  } catch {
    roots.push(join(FOUNDATION_ROOT, 'workspace/features/learning-material/transcripts'))
  }
  roots.push(join(homedir(), ['.cl', 'aude'].join(''), 'reports/2026-12-08-creator-lessons/transcripts'))
  return roots
}

const stamp = (s) => {
  const m = /^(?:(\d+):)?(\d+):(\d+)(?:\.(\d+))?$/.exec(s)
  return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] : 0
}

function parseMd(text) {
  const out = []
  for (const line of text.split('\n')) {
    const m = /^\[(\d+:\d{2}(?::\d{2})?)\]\s*(.*)$/.exec(line)
    if (m) out.push({ t: toSeconds(m[1]), text: m[2].trim() })
  }
  return out
}

// Auto captions repeat the previous line in the next cue; keep each line once.
function parseVtt(text) {
  const out = []
  let last = null
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/)
    const i = lines.findIndex((l) => l.includes('-->'))
    if (i < 0) continue
    const t = stamp(lines[i].split('-->')[0].trim())
    for (const raw of lines.slice(i + 1)) {
      const line = raw.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
      if (!line || line === last) continue
      out.push({ t, text: line })
      last = line
    }
  }
  return out
}

/** The lines of one video as [{ t: seconds, text }], from <root>/<id>.md or <root>/<id>*.vtt. Null when no root has it or it has no lines. */
export function readTranscript(videoId, roots) {
  for (const root of roots) {
    const md = join(root, `${videoId}.md`)
    if (existsSync(md)) {
      const lines = parseMd(readFileSync(md, 'utf8'))
      if (lines.length) return lines
    }
    for (const dir of [root, join(root, 'captions')]) {
      if (!existsSync(dir)) continue
      const vtt = readdirSync(dir).sort().find((f) => f.startsWith(`${videoId}.`) && f.endsWith('.vtt'))
      if (vtt) {
        const lines = parseVtt(readFileSync(join(dir, vtt), 'utf8'))
        if (lines.length) return lines
      }
    }
  }
  return null
}

/** Lowercase, straight quotes, no punctuation, single spaces. An ellipsis becomes a space, so use quoteParts for quotes. */
export function normalise(s) {
  return String(s)
    .toLowerCase()
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/…/g, '...')
    .replace(/\.{3}/g, ' ')
    .replace(/[-\u2010-\u2015]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// A quote with an ellipsis is several pieces; each piece must be in the text.
const quoteParts = (quote) => String(quote).split(/\u2026|\.{3}/).map(normalise).filter(Boolean)

// Each line spans from its start to the next line's start. The last line has no next one, so its end
// is guessed: its word count at 2.5 words a second, or the median span, whichever is longer.
function spansOf(lines) {
  const spans = lines.map((l, i) => ({ start: l.t, end: i + 1 < lines.length ? lines[i + 1].t : NaN, text: l.text }))
  const known = spans.slice(0, -1).map((s) => s.end - s.start).sort((a, b) => a - b)
  const median = known.length ? known[Math.floor(known.length / 2)] : 0
  const last = spans[spans.length - 1]
  last.end = last.start + Math.max(last.text.split(/\s+/).filter(Boolean).length / WORDS_PER_SEC, median)
  return spans
}

const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

function checkOne(lines, at, quote, windowSec) {
  const t = toSeconds(at)
  if (Number.isNaN(t)) return `bad timestamp "${at}"`
  const spans = spansOf(lines)
  const end = spans[spans.length - 1].end
  if (t > end + TAIL_SEC) return `timestamp ${at} is past the end of the video (estimated end ${clock(end)})`
  if (!quote) return null
  const near = spans.filter((s) => s.start <= t + windowSec && s.end >= t - windowSec).map((s) => s.text).join(' ')
  const parts = quoteParts(quote)
  const hay = normalise(near)
  return parts.length && parts.every((q) => hay.includes(q)) ? null : `quote not found within ${windowSec} s of ${at}`
}

function run(items, roots, windowSec) {
  const cache = new Map()
  const out = []
  for (const { key, video, at, quote } of items) {
    if (!cache.has(video)) cache.set(video, { lines: readTranscript(video, roots), reported: false })
    const entry = cache.get(video)
    if (!entry.lines) {
      if (!entry.reported) out.push({ ...key, video, at, problem: `no transcript for ${video}` })
      entry.reported = true
      continue
    }
    const problem = checkOne(entry.lines, at, quote, windowSec)
    if (problem) out.push({ ...key, video, at, problem })
  }
  return out
}

/** Every source and every why source of every principle in the bank: [{ id, video, at, problem }]. A why problem has " (why)" after the id. */
export function checkCites(bank, roots, { windowSec = 60, concept } = {}) {
  const items = []
  for (const p of bank.principles.values()) {
    if (concept && p.concept !== concept) continue
    for (const s of p.sources ?? []) items.push({ key: { id: p.id }, video: s.video, at: s.at, quote: s.quote })
    for (const s of p.why?.sources ?? []) items.push({ key: { id: `${p.id} (why)` }, video: s.video, at: s.at, quote: s.quote })
  }
  return run(items, roots, windowSec)
}

/** The same for raw extraction lines (video, at, quote?): [{ line: index, video, at, problem }]. */
export function checkRawCites(rawLines, roots, { windowSec = 60 } = {}) {
  return run(rawLines.map((l, i) => ({ key: { line: i }, video: l.video, at: l.at, quote: l.quote })), roots, windowSec)
}
