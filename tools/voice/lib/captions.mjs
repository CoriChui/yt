// Caption files (WebVTT) as plain text, for the narrator measures. YouTube's auto-captions roll: each cue repeats the line
// before it and adds the new words with timing tags, so a line that is the same as the one before is dropped. Tags,
// [Music]-style notes, HTML entities and the ">>" speaker marks go too. Captions are downloaded, so untrusted: this only
// reads them as text.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

const TIME = /^(\d+):(\d{2}):(\d{2})[.,](\d{3})$|^(\d{2}):(\d{2})[.,](\d{3})$/
const toSec = (t) => {
  const m = TIME.exec(t.trim())
  if (!m) return null
  return m[1] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : Number(m[5]) * 60 + Number(m[6]) + Number(m[7]) / 1000
}
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

/** One caption line as text: no tags, no entities, no [notes] or >> marks, spaces folded. */
const clean = (l) => l.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]).replace(/\[[^\]]*\]/g, '').replace(/>>+/g, '').replace(/\s+/g, ' ').trim()

/** The cues that hold new text: [{ start, end, text }] in seconds, repeats of the line before dropped. */
export function parseVtt(text) {
  const cues = []
  let last = ''
  let cue = null
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (raw.includes('-->')) {
      const [from, to] = raw.split('-->').map((x) => x.trim().split(/\s+/)[0])
      const start = toSec(from)
      const end = toSec(to)
      cue = start === null || end === null ? null : { start, end, text: [] }
      if (cue) cues.push(cue)
      continue
    }
    if (!cue || /^\d+$/.test(raw.trim()) || /^(NOTE|STYLE|REGION)\b/.test(raw)) continue
    const l = clean(raw)
    if (!l || l === last) continue
    cue.text.push(l)
    last = l
  }
  return cues.filter((c) => c.text.length).map((c) => ({ ...c, text: c.text.join(' ') }))
}

/** The caption as one plain paragraph. */
export const captionText = (text) => parseVtt(text).map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim()

/** { channel, id, lang } from <channel>.<11-character video id>.<lang>.vtt (yt-dlp -o "%(channel)s.%(id)s.%(ext)s"), or null. */
export function captionFile(file) {
  const m = /^(.+)\.([A-Za-z0-9_-]{11})\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)\.vtt$/.exec(basename(file))
  return m ? { channel: m[1], id: m[2], lang: m[3] } : null
}

function walk(p, out) {
  if (statSync(p).isDirectory()) for (const n of readdirSync(p).sort()) walk(join(p, n), out)
  else out.push(p)
}

/** Every caption file under the paths, one per video: [{ channel, id, lang, file }], sorted. en-orig (the spoken words) wins. */
export function captionFiles(paths) {
  const all = []
  for (const p of paths) walk(p, all)
  const by = new Map()
  for (const file of all) {
    const c = captionFile(file)
    if (!c) continue
    const key = `${c.channel}\u0000${c.id}`
    const have = by.get(key)
    if (!have || (c.lang.endsWith('-orig') && !have.lang.endsWith('-orig'))) by.set(key, { ...c, file })
  }
  return [...by.values()].sort((a, b) => a.channel.localeCompare(b.channel) || a.id.localeCompare(b.id))
}

export const readCaption = (f) => readFileSync(f.file ?? f, 'utf8')
