// yt cut lint: the cut list against its schema and the reader's own checks. Every
// problem names the beat, its label and its timeline time, so the owner can find it.
import { validate } from '../../core/lib/validate.mjs'
import { parseTime, readCut } from './cut.mjs'
import { beatFrames, fmtTimeline } from './timeline.mjs'

// Messages for schema rules that encode a channel rule, so the reason is said, not just the field.
const REASONS = {
  'fx/chips': 'fx.chips is not allowed: no on-screen label chips (AGENTS.md, Look and sound); say it in the voice or in a graphic\'s heading',
}

// Timeline starts that survive a broken cut: a beat whose length can't be read adds nothing.
function lenientStarts(raw, fps) {
  let at = 0
  return (Array.isArray(raw.beats) ? raw.beats : []).map(b => {
    const start = at / fps
    try {
      let durSec
      if (b?.placeholder !== undefined) durSec = parseTime(b.placeholder)
      else if (b?.out !== undefined) durSec = parseTime(b.out) - parseTime(b.in)
      else durSec = parseTime(b?.dur)
      if (durSec > 0) at += beatFrames({ durSec, speed: typeof b.speed === 'number' && b.speed > 0 ? b.speed : 1 }, fps)
    } catch { /* adds nothing */ }
    return start
  })
}

function schemaProblem(raw, starts, line) {
  const m = line.match(/^cut\.json: \/beats\/(\d+)(\/\S*)? (.*)$/)
  if (!m) return line.replace(/^cut\.json: /, 'cut list: ')
  const i = Number(m[1])
  const label = raw.beats[i]?.label ? ` "${raw.beats[i].label}"` : ''
  const field = (m[2] ?? '').slice(1)
  const reason = REASONS[field] ?? `${field ? `${field.replaceAll('/', '.')} ` : ''}${m[3]}`
  return `beat ${i + 1}${label} at ${fmtTimeline(starts[i] ?? 0)}: ${reason}`
}

/** For checks that read the raw cut list: i -> 'beat 3 "Ring" at 0:07.5'. Works on a broken cut too. */
export function rawPlacer(raw, config) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = lenientStarts(raw ?? {}, fps)
  return i => `beat ${i + 1}${raw.beats?.[i]?.label ? ` "${raw.beats[i].label}"` : ''} at ${fmtTimeline(starts[i] ?? 0)}`
}

export function lint(raw, { config }) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = lenientStarts(raw ?? {}, fps)
  const problems = validate('cut', raw).map(l => {
    // name the unknown field, which ajv keeps in params rather than the message
    return schemaProblem(raw, starts, l)
  })
  try {
    readCut(raw, { config })
  } catch (e) {
    problems.push(...e.message.split('\n').slice(1).map(s => s.trim()).filter(Boolean))
  }
  return { problems: [...new Set(problems)] }
}
