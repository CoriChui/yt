// Cheap views of a cut list and its notes for helper agents: reading the raw files costs a helper most of its context
// before it changes anything. These print one line per beat, or the last rounds of the notes, and nothing else.
import { fmtTimeline, rawStarts } from './timeline.mjs'

const VOICE_MAX = 90
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** "20-40" or "7" -> [20, 40]; beat numbers, 1-based, both ends in. */
export function parseRange(text) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(String(text).trim())
  const a = m ? Number(m[1]) : 0
  const b = m ? Number(m[2] ?? m[1]) : 0
  if (!m || a < 1 || b < a) throw new Error(`range must be like 20-40 or 7 (beat numbers, first at most last), got "${text}"`)
  return [a, b]
}

/** One line per beat: number, timeline time, length, label, media keys, marks, voice line. Real beat numbers under a range. */
export function cutDigest(cut, { range = null } = {}) {
  const beats = cut?.beats ?? []
  const fps = Number.isInteger(cut?.fps) && cut.fps > 0 ? cut.fps : 60
  const starts = rawStarts(beats, fps)
  const out = []
  beats.forEach((b, i) => {
    const n = i + 1
    if (range && (n < range[0] || n > range[1])) return
    const keys = [b.src, b.overlay?.src].filter(Boolean).join('+')
    const where = keys || (b.shows && b.shows !== 'footage' ? b.shows : '')
    const length = (b.dur ?? 0) / (b.speed ?? 1)
    const marks = []
    if (b.standin) marks.push('standin')
    if (b.reuse) marks.push(`reuse:${b.reuse}`)
    if (b.synthetic) marks.push('synthetic')
    if (b.preview) marks.push('preview')
    if (b.voiceSpan) marks.push(`span${b.voiceSpan}`)
    if (b.voiceContinues) marks.push('continues')
    if (b.mute) marks.push('mute')
    if (b.speed && b.speed !== 1) marks.push(`speed${b.speed}`)
    if (b.meme) marks.push(`meme:${b.meme}`)
    const voice = typeof b.voice === 'string' && b.voice.trim() ? `"${clip(b.voice.trim().replace(/\s+/g, ' '), VOICE_MAX)}"` : ''
    out.push([n, fmtTimeline(starts[i].start), `${length.toFixed(1)}s`, b.label ?? '', where && `[${where}]`, ...marks, voice].filter((x) => x !== '').join(' '))
  })
  return out.join('\n')
}

/** The notes file as its last N "## " rounds, with the earlier headings in one line. A file with no "## " heading comes back whole. */
export function notesTail(text, last = 2) {
  const lines = String(text).split('\n')
  const heads = lines.flatMap((l, i) => (l.startsWith('## ') ? [i] : []))
  if (heads.length <= last) return String(text)
  const cut = heads[heads.length - last]
  const earlier = heads.slice(0, heads.length - last).map((i) => lines[i].slice(3).replace(/\s+/g, ' ').trim())
  const top = lines.slice(0, heads[0]).join('\n').trim()
  return [top, `Earlier: ${clip(earlier.join('; '), 600)}`, lines.slice(cut).join('\n').trimEnd()].filter(Boolean).join('\n\n') + '\n'
}
