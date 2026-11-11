// Footage dates: which beats show a recording made on a different day than the story's day. The voice
// or the description must say so (never an on-screen chip). A beat is covered when it is `evidence:
// "demo-later"` (the honesty check holds its voice words) or when the description names the recording's
// day. The rest are listed with beat, label, timeline time, recording date and story date.
// All days are in this machine's local time zone. Dates read as YYYY-MM-DD.
import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { expandHome } from '../../core/lib/project.mjs'
import { rawPlacer } from './lint.mjs'

const pad = n => String(n).padStart(2, '0')

/** A Date as the machine's local day, YYYY-MM-DD. */
export const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const real = (y, m, d) => {
  const t = new Date(y, m - 1, d)
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d
}

/** The day in a file's own name (footage.namePatterns, named groups y, m, d), or null. Folders do not count. */
export function dateFromName(file, patterns) {
  const name = basename(String(file))
  for (const p of patterns ?? []) {
    const m = new RegExp(p).exec(name)
    if (!m?.groups) continue
    const [y, mo, d] = [m.groups.y, m.groups.m, m.groups.d].map(Number)
    if (real(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`
  }
  return null
}

/** The container's creation_time tag, or null (ffprobe missing, no tag). */
export function probeCreation(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=creation_time', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const t = r.status === 0 ? r.stdout.trim() : ''
  return t || null
}

/**
 * { date, via } for one recording, or null when the file is missing and nothing else names a day. Order:
 * the day declared in the cut's mediaDates, the file name, the container's creation time, the file's
 * modified time. `via` says which one was used.
 */
export function readFootageDate(file, { declared, patterns, probe = probeCreation, stat = f => statSync(f).mtime, exists = existsSync } = {}) {
  if (declared) return { date: declared, via: 'declared in mediaDates' }
  const named = dateFromName(file, patterns)
  if (named) return { date: named, via: 'file name' }
  if (!exists(file)) return null
  const created = probe(file)
  const t = created ? new Date(created) : null
  if (t && !Number.isNaN(t.getTime())) return { date: localDate(t), via: 'container creation time' }
  return { date: localDate(stat(file)), via: 'file modified time' }
}

/** Every media key -> { date, via } | null, for a raw cut list. */
export function readMediaDates(raw, config, opts = {}) {
  const out = {}
  for (const [key, p] of Object.entries(raw?.media ?? {})) {
    if (typeof p !== 'string' || !p) continue
    out[key] = readFootageDate(expandHome(p), { declared: raw.mediaDates?.[key], patterns: config.footage?.namePatterns, ...opts })
  }
  return out
}

const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'jun(?:e)?', 'jul(?:y)?', 'aug(?:ust)?', 'sep(?:t(?:ember)?)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?']

/** Does the text name this day: "2026-11-09", "9 November", "November 9th", "Nov 9"? */
export function dateMentioned(text, iso) {
  const [, mo, d] = iso.split('-').map(Number)
  const day = `0?${d}(?:st|nd|rd|th)?`
  const month = `(?:${MONTHS[mo - 1]})\\.?`
  const t = String(text ?? '')
  return t.includes(iso) || new RegExp(`\\b${day}\\s+(?:of\\s+)?${month}(?![a-z])`, 'i').test(t) || new RegExp(`\\b${month}\\s+${day}(?!\\d)`, 'i').test(t)
}

/**
 * Warnings (strings) for the beats whose recording day is not a story day and that nothing covers.
 * dates: media key -> { date, via } | null (readMediaDates). description: the description's text, or null.
 */
export function footageProblems(raw, { config, dates, description = null }) {
  const days = config.story?.dates
  const shown = (raw.beats ?? []).some(b => b?.placeholder === undefined && b?.meme === undefined && b?.src && b.src in (raw.media ?? {}))
  if (!shown) return []
  if (!Array.isArray(days) || !days.length) {
    return ['footage dates: no story date; set story.dates in video.json, for example "story": { "dates": ["YYYY-MM-DD"] } (the days the story happened, local time) so the check can compare recordings']
  }
  const where = rawPlacer(raw, config)
  const out = []
  const unread = new Set()
  ;(raw.beats ?? []).forEach((b, i) => {
    if (b?.placeholder !== undefined || b?.meme !== undefined || !b?.src || !(b.src in (raw.media ?? {}))) return
    const found = dates?.[b.src]
    if (!found) {
      if (!unread.has(b.src)) out.push(`footage dates: media "${b.src}" has no readable date (file missing or no date in its name); add "mediaDates": { "${b.src}": "YYYY-MM-DD" } to the cut list`)
      unread.add(b.src)
      return
    }
    if (days.includes(found.date) || b.evidence === 'demo-later') return
    if (description != null && dateMentioned(description, found.date)) return
    out.push(`${where(i)}: recorded ${found.date} (${found.via}), story ${days.join(', ')}; say it in the voice (evidence "demo-later" and a word like "later") or name ${found.date} in the description`)
  })
  return out
}
