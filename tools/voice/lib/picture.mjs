// Wording cues from the 2026-12-13 outlier count. These cannot check the picture, truth or humour.
import { tokens } from './measure.mjs'

const REACTION = new Set('oh wow what no okay ok damn bro dude yeah yes nice huh haha god crazy insane bruh whoa yo hey wild sick'.split(' '))
const TECHNICAL = new Set('prompt prompts prompted model models token tokens api json code coding coded script scripts bot bots parse parsed parser log logs logged reply replies replied message messages output input data server function algorithm agent agents llm context limit limits rule rules sheet command commands orders order instruction instructions program programmed programming system error errors response responses query timeout latency text report reports'.split(' '))
const ON_SCREEN = /\b(?:look|looks|watch|see|here|there's|right there|right now|this guy|these guys)\b|\b(?:i'm|he's|she's|it's|they're|we're|you're|is|are|am)\s+(?:(?:just|still|literally|actually|now)\s+)?\w+ing\b/i
const rate = (n, words) => words ? Math.round(10000 * n / words) / 100 : 0

/** Each sentence (or unpunctuated line) counts once at most as an on-screen line. Rates are per 100 words. */
export function pictureMeasure(lines) {
  const texts = lines.map((l) => String(l.text ?? '').replace(/[’‘]/g, "'"))
  const ws = tokens(texts.join(' '))
  const units = texts.flatMap((t) => t.split(/[.!?…]+|\n/)).filter((t) => tokens(t).length)
  const counts = {
    onScreen: units.filter((t) => ON_SCREEN.test(t)).length,
    reaction: ws.filter((w) => REACTION.has(w)).length,
    technical: ws.filter((w) => TECHNICAL.has(w)).length,
  }
  return { words: ws.length, counts, per100: Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, rate(n, ws.length)])) }
}

/** Only styles with picture targets get warnings. Low pointing/reaction and high technical rates warn, never block. */
export function pictureFindings(lines, targets) {
  if (!targets) return []
  const c = pictureMeasure(lines)
  if (c.words < (targets.minWords ?? 100)) return []
  const out = []
  for (const [key, id, label] of [['onScreen', 'on-screen-low', 'on-screen lines'], ['reaction', 'reaction-low', 'reaction words'], ['technical', 'technical-high', 'technical words']]) {
    const target = targets[key]
    if (target === undefined) continue
    const want = target * c.words / 100
    const n = c.counts[key]
    const high = key === 'technical'
    const far = high ? n > (targets.high ?? 1.5) * want && n - want >= 1 : n < (targets.low ?? 0.5) * want && want - n >= 1
    if (far) out.push({ id, beat: null, version: null, detail: `${label}: ${n} in ${c.words} words, ${c.per100[key]} per 100 against the style's ${target}; review the picture and facts before changing a line` })
  }
  return out
}

export function pictureReport(lines, targets) {
  const c = pictureMeasure(lines)
  const fields = [['onScreen', 'on-screen lines'], ['reaction', 'reaction words'], ['technical', 'technical words']]
  return `picture wording cues: ${c.words} words; ` + fields.map(([key, label]) => `${label} ${c.counts[key]} (${c.per100[key]} per 100${targets?.[key] === undefined ? '' : `, style ${targets[key]}`})`).join('; ') + '; heuristic only'
}
