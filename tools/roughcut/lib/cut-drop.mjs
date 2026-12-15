// yt cut drop <beat>...: removes beats from a cut list and keeps everything that points at beats or at timeline time in step.
// Pure: it returns the new cut list and a report; the command snapshots, writes, lints and prints. What it moves:
//   sfx cues: "at" is timeline time, so a cue after a dropped span moves earlier by the span's length, and a cue inside one goes.
//   music cues: "from" and "to" are beat numbers (from 1). A cue whose first beat went starts on the next beat that stayed;
//     one whose last beat went ends on the last beat that stayed before it; one with no beat left goes.
//   voiceSpan: an earlier beat's line that ran on over dropped beats now runs over the beats that stayed.
// A dropped beat takes its own voice line with it (the report names every line).
import { findBeat } from './cut-src.mjs'
import { beatFrames, fmtTimeline, parseTime, rawStarts } from './timeline.mjs'

const round3 = (n) => Math.round(n * 1000) / 1000
const hasVoice = (b) => typeof b?.voice === 'string' && b.voice.trim() !== ''

/**
 * Drops the beats the words name (numbers from 1 or labels, as yt cut src reads them). Returns
 * { raw, dropped: [{ n, label, voice, start, len }], seconds, sfxMoved, sfxRemoved, music: [...], spans: [...], seams: [...], warnings: [] }.
 * The input is not changed. Throws a sentence when a beat is not found, a length can't be read or nothing would be left.
 */
export function dropBeats(raw, words, { fps = null } = {}) {
  if (!raw || !Array.isArray(raw.beats)) throw new Error('the cut list has no beats')
  if (!words.length) throw new Error('name the beats to drop: a number from 1 or a label')
  const rate = Number.isInteger(fps) && fps > 0 ? fps : Number.isInteger(raw.fps) && raw.fps > 0 ? raw.fps : 60
  const beats = raw.beats
  const idx = [...new Set(words.map((w) => findBeat(beats, w)))].sort((a, b) => a - b)
  if (idx.length >= beats.length) throw new Error('that drops every beat; the cut would be empty')
  const starts = rawStarts(beats, rate)
  const len = (i) => {
    const s = starts[i].span
    if (!s) throw new Error(`beat ${i + 1} "${beats[i].label ?? ''}": its length can't be read, so the cue times after it can't be moved. Fix it first (yt cut lint)`)
    return beatFrames(s, rate) / rate
  }
  const gone = new Set(idx)
  const dropped = idx.map((i) => ({ n: i + 1, label: beats[i].label ?? '', voice: hasVoice(beats[i]) ? beats[i].voice.trim() : '', start: starts[i].start, len: len(i) }))
  // timeline spans of the dropped beats, merged where they touch
  const spans = []
  for (const d of dropped) {
    const last = spans.at(-1)
    if (last && Math.abs(last.end - d.start) < 1e-6) last.end = d.start + d.len
    else spans.push({ start: d.start, end: d.start + d.len })
  }
  const seconds = dropped.reduce((a, d) => a + d.len, 0)
  const next = structuredClone(raw)
  const warnings = []

  // sfx cues
  let sfxMoved = 0
  const sfxRemoved = []
  if (Array.isArray(next.sfx)) {
    next.sfx = next.sfx.flatMap((c) => {
      let at
      try { at = parseTime(c?.at, 'at') } catch { return [c] }
      if (spans.some((s) => at >= s.start - 1e-6 && at < s.end - 1e-6)) { sfxRemoved.push({ at, file: c.file, moment: c.moment ?? '' }); return [] }
      const before = spans.filter((s) => s.end <= at + 1e-6).reduce((a, s) => a + (s.end - s.start), 0)
      if (before === 0) return [c]
      sfxMoved++
      return [{ ...c, at: round3(at - before) }]
    })
  }

  // music cues, beat numbers from 1
  const droppedBefore = (n) => idx.filter((i) => i + 1 < n).length // dropped beats with a number below n
  const droppedUpTo = (n) => idx.filter((i) => i + 1 <= n).length
  const music = []
  if (Array.isArray(next.music)) {
    next.music = next.music.flatMap((c) => {
      if (!Number.isInteger(c?.from)) return [c]
      const to = Number.isInteger(c.to) ? c.to : c.from
      const from2 = c.from - droppedBefore(c.from)
      const to2 = to - droppedUpTo(to)
      const left = beats.length - idx.length
      if (to2 < from2 || from2 > left) { music.push(`music cue "${c.src}" (beats ${c.from} to ${to}) had no beat left and was removed`); return [] }
      if (from2 !== c.from || to2 !== to) music.push(`music cue "${c.src}": beats ${c.from} to ${to} became ${from2} to ${to2}`)
      return [{ ...c, from: from2, ...(Number.isInteger(c.to) ? { to: to2 } : {}) }]
    })
  }

  // survivors, and the beats that run on over dropped ones
  const keptIdx = beats.map((_, i) => i).filter((i) => !gone.has(i))
  const survivors = keptIdx.map((i) => next.beats[i]) // the clone's beats, so the input stays as it was
  const newIndex = (i) => i - idx.filter((d) => d < i).length // 0-based new place of a surviving old beat
  const spanFix = []
  beats.forEach((b, i) => {
    if (gone.has(i) || !hasVoice(b) || !Number.isInteger(b.voiceSpan)) return
    let lost = 0
    for (let j = i + 1; j <= Math.min(beats.length - 1, i + b.voiceSpan); j++) if (gone.has(j)) lost++
    if (!lost) return
    const nb = survivors[newIndex(i)]
    const n = b.voiceSpan - lost
    if (n >= 1) nb.voiceSpan = n
    else delete nb.voiceSpan
    spanFix.push(`beat ${i + 1} "${b.label ?? ''}": voiceSpan ${b.voiceSpan} -> ${n >= 1 ? n : 'none'} (${lost} beat${lost === 1 ? '' : 's'} of its group dropped)`)
  })
  // a dropped line that others ran on from or continued
  for (const d of dropped) {
    const b = beats[d.n - 1]
    if (Number.isInteger(b.voiceSpan) && hasVoice(b)) {
      const kept = []
      for (let j = d.n; j <= Math.min(beats.length - 1, d.n - 1 + b.voiceSpan); j++) if (!gone.has(j)) kept.push(j + 1)
      if (kept.length) warnings.push(`beat ${d.n} "${d.label}" owned the line over beats ${kept.join(', ')}; they stay with no voice line`)
    }
  }
  beats.forEach((b, i) => {
    if (gone.has(i) || b.voiceContinues !== true) return
    let p = i - 1
    while (p >= 0 && !hasVoice(beats[p])) p--
    if (p >= 0 && gone.has(p)) warnings.push(`beat ${i + 1} "${b.label ?? ''}" continued the line of dropped beat ${p + 1}; it now continues an earlier line or none. Reread the voice (yt cut digest)`)
  })
  next.beats = survivors

  // the new joins: a surviving beat whose old neighbour went
  const seams = []
  const fmtSrc = (b) => {
    const s = rawStartsOne(b)
    return b.src ? `${b.src} ${s}` : (b.shows ?? 'designed')
  }
  const newStarts = rawStarts(next.beats, rate)
  survivors.forEach((b, k) => {
    if (k === 0) return
    const oldPrev = keptIdx[k - 1]
    const oldThis = keptIdx[k]
    if (oldThis - oldPrev <= 1) return
    const a = survivors[k - 1]
    const note = []
    if (a.src && a.src === b.src) {
      const aEnd = Number(a.in) + Number(a.dur)
      if (Number.isFinite(aEnd) && Number.isFinite(Number(b.in))) {
        if (Number(b.in) < aEnd - 0.05) note.push('same recording, and the second shot starts before the first one ends: the clock steps back')
        else if (Number(b.in) - aEnd < 1) note.push('same recording, nearly the same moment')
      }
    }
    seams.push({ at: newStarts[k].start, before: `beat ${k} "${a.label ?? ''}" [${fmtSrc(a)}]`, after: `beat ${k + 1} "${b.label ?? ''}" [${fmtSrc(b)}]`, note })
  })
  return { raw: next, dropped, seconds, sfxMoved, sfxRemoved, music, spans: spanFix, seams, warnings, fmt: fmtTimeline }
}

// "in 1:02 for 3.4 s" for a beat, from its raw fields
function rawStartsOne(b) {
  const inn = b.in === undefined ? '' : `in ${b.in}`
  const dur = b.dur === undefined ? (b.out === undefined ? '' : `out ${b.out}`) : `dur ${b.dur}`
  return [inn, dur].filter(Boolean).join(' ')
}

/** The report as lines for the terminal. */
export function dropReport(r, { dry = false } = {}) {
  const out = []
  out.push(`yt cut drop: ${dry ? 'would drop' : 'dropped'} ${r.dropped.length} beat${r.dropped.length === 1 ? '' : 's'} (${r.seconds.toFixed(2)} s)`)
  for (const d of r.dropped) out.push(`  beat ${d.n} "${d.label}" at ${fmtTimeline(d.start)}, ${d.len.toFixed(2)} s${d.voice ? `, voice line dropped: "${d.voice}"` : ''}`)
  out.push(`  sfx: ${r.sfxMoved} moved earlier, ${r.sfxRemoved.length} removed${r.sfxRemoved.map((c) => `\n    removed ${fmtTimeline(c.at)} ${c.file}${c.moment ? ` (${c.moment})` : ''}`).join('')}`)
  for (const m of r.music) out.push(`  ${m}`)
  for (const s of r.spans) out.push(`  ${s}`)
  for (const w of r.warnings) out.push(`  warning: ${w}`)
  if (r.seams.length) {
    out.push('  new joins:')
    for (const s of r.seams) out.push(`    at ${fmtTimeline(s.at)}: ${s.before}  ->  ${s.after}${s.note.length ? `\n      ${s.note.join('; ')}` : ''}`)
  }
  if (r.dropped.some((d) => d.voice)) out.push('  next: the voice chain still holds the dropped line(s). Run yt voice clone apply (it reads, levels, transcribes, retimes and points voice.file at the new reading; add --dry-run first), then yt build')
  else out.push('  next: yt audio retime --write (the voice is timed to the old cut), then yt build')
  return out.join('\n')
}
