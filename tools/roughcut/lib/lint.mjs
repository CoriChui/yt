// yt cut lint: the cut list against its schema and the reader's own checks. Every
// problem names the beat, its label and its timeline time, so the owner can find it.
import { validate } from '../../core/lib/validate.mjs'
import { existsSync } from 'node:fs'
import { expandHome } from '../../core/lib/project.mjs'
import { memeSettings } from '../../meme/lib/py.mjs'
import { vaultIds } from '../../meme/lib/vault.mjs'
import { standinFlagProblem } from '../../motion/lib/standin.mjs'
import { readCut } from './cut.mjs'
import { fmtSource, fmtTimeline, rawStarts } from './timeline.mjs'

// Messages for schema rules that encode a channel rule, so the reason is said, not just the field.
const REASONS = {
  'fx/chips': 'fx.chips is not allowed: no on-screen label chips (AGENTS.md, Look and sound); say it in the voice or in a graphic\'s heading',
}


function schemaProblem(raw, starts, line) {
  const m = line.match(/^cut\.json: \/beats\/(\d+)(\/\S*)? (.*)$/)
  if (!m) return line.replace(/^cut\.json: /, 'cut list: ')
  const i = Number(m[1])
  const label = raw.beats[i]?.label ? ` "${raw.beats[i].label}"` : ''
  const field = (m[2] ?? '').slice(1)
  // the schema's one "not" rule on a beat is dur with out
  const reason = !field && m[3] === 'must NOT be valid' ? 'dur and out are both set; keep one' : REASONS[field] ?? `${field ? `${field.replaceAll('/', '.')} ` : ''}${m[3]}`
  return `beat ${i + 1}${label} at ${fmtTimeline(starts[i] ?? 0)}: ${reason}`
}

/** For checks that read the raw cut list: i -> 'beat 3 "Ring" at 0:07.5 (source A 1:27:51)'. Works on a broken cut too. */
export function rawPlacer(raw, config) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = rawStarts(Array.isArray(raw?.beats) ? raw.beats : [], fps)
  return i => {
    const b = raw.beats?.[i]
    const s = starts[i]
    const source = b?.src && s?.span?.inSec != null ? ` (source ${b.src} ${fmtSource(s.span.inSec)})` : ''
    return `beat ${i + 1}${b?.label ? ` "${b.label}"` : ''} at ${fmtTimeline(s?.start ?? 0)}${source}`
  }
}

// Meme beats and meme cues: the id is in the vault and the file is there. The vault is read only when the cut
// has a meme, so a video without memes never touches it. An injected vault (a Set of ids) wins.
function memeProblems(raw, { config, vault, where }) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const cues = Array.isArray(raw?.sfx) ? raw.sfx : []
  const memeBeats = beats.map((b, i) => [b, i]).filter(([b]) => typeof b?.meme === 'string')
  const memeCues = cues.map((c, i) => [c, i]).filter(([c]) => typeof c?.meme === 'string')
  if (!memeBeats.length && !memeCues.length) return []
  const ids = vault ?? vaultIds(memeSettings(config).vault)
  const out = []
  for (const [b, i] of memeBeats) {
    if (!ids.has(b.meme)) out.push(`${where(i)}: meme "${b.meme}" is not in the vault; run yt meme get`)
    const file = typeof raw.media?.[b.src] === 'string' ? expandHome(raw.media[b.src]) : null
    if (file && !existsSync(file)) out.push(`${where(i)}: meme "${b.meme}" file is missing (${file}); run yt meme get`)
  }
  for (const [c, i] of memeCues) {
    if (!ids.has(c.meme)) out.push(`sfx cue ${i + 1} at ${c.at}: meme "${c.meme}" is not in the vault; run yt meme get`)
  }
  return out
}

export function lint(raw, { config, vault = null, motion = [] }) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = rawStarts(Array.isArray(raw?.beats) ? raw.beats : [], fps).map(s => s.start)
  const problems = validate('cut', raw).map(l => {
    // name the unknown field, which ajv keeps in params rather than the message
    return schemaProblem(raw, starts, l)
  })
  try {
    readCut(raw, { config })
  } catch (e) {
    problems.push(...e.message.split('\n').slice(1).map(s => s.trim()).filter(Boolean))
  }
  problems.push(...memeProblems(raw, { config, vault, where: rawPlacer(raw, config) }))
  // the motion shots: a standin flag is true or false, nothing else
  for (const shot of motion ?? []) {
    const bad = standinFlagProblem(shot)
    if (bad) problems.push(bad)
  }
  return { problems: [...new Set(problems)] }
}
