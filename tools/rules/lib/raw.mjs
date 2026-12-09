// Checks the raw extraction files: one JSON object per line.
import { findEmDashes } from '../../core/lib/text-rules.mjs'

export const RAW_CONCEPTS = ['ideas', 'formats-series', 'titles', 'thumbnails', 'hooks', 'stakes-escalation', 'story-structure', 'pacing-retention', 'voice-script', 'editing', 'sound-music', 'style-brand', 'shorts', 'after-upload']
const BACKINGS = ['data', 'named-example', 'experience', 'opinion']
const KNOWN = new Set(['video', 'speaker', 'concept', 'rule', 'detail', 'why', 'at', 'backing', 'quote', 'faceOnly'])
const TEXT_FIELDS = ['speaker', 'rule', 'detail', 'why', 'quote']

const filled = (v) => typeof v === 'string' && v.trim() !== ''

/** Problems in the lines of one raw file. Each names its 1-based line. */
export function checkRaw(lines) {
  const out = []
  lines.forEach((text, i) => {
    if (!text.trim()) return
    const bad = (msg) => out.push(`line ${i + 1}: ${msg}`)
    let o
    try {
      o = JSON.parse(text)
    } catch (e) {
      return bad(`not valid JSON (${e.message})`)
    }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return bad('not a JSON object')
    for (const k of Object.keys(o)) if (!KNOWN.has(k)) bad(`unknown field "${k}"`)
    if (!(typeof o.video === 'string' && /^[A-Za-z0-9_-]{11}$/.test(o.video))) bad('video must be an 11-character YouTube id')
    for (const k of ['speaker', 'rule', 'detail']) if (!filled(o[k])) bad(`${k} is missing or empty`)
    if (!RAW_CONCEPTS.includes(o.concept)) bad(`concept "${o.concept}" is not one of ${RAW_CONCEPTS.join(', ')}`)
    if (typeof o.why !== 'string') bad('why must be a string (may be empty)')
    if (!(typeof o.at === 'string' && /^(\d+:)?[0-5]?\d:[0-5]\d$/.test(o.at))) bad('at must be m:ss or h:mm:ss')
    if (!BACKINGS.includes(o.backing)) bad(`backing "${o.backing}" is not one of ${BACKINGS.join(', ')}`)
    if ('faceOnly' in o && typeof o.faceOnly !== 'boolean') bad('faceOnly must be true or false')
    if ('quote' in o) {
      if (typeof o.quote !== 'string') bad('quote must be a string')
      else {
        if (/[.!?]\s+\S/.test(o.quote)) bad('quote is more than one sentence')
        if (o.quote.trim().split(/\s+/).filter(Boolean).length > 40) bad('quote is longer than 40 words')
      }
    }
    for (const k of TEXT_FIELDS) if (typeof o[k] === 'string' && findEmDashes(o[k]).length) bad(`${k} has an em-dash`)
  })
  return out
}
