// The honesty check: every beat says what it shows (real footage, a cast, a log, a report, a
// render from real code), an illustration says so in its own heading or the voice, and a demo
// recorded later says so in the voice. Placeholders are stand-ins and are skipped.
import { rawPlacer } from './lint.mjs'

export const strings = v => (v == null ? [] : Array.isArray(v) ? v.flatMap(strings) : typeof v === 'object' ? Object.values(v).flatMap(strings) : [String(v)])

/** The text a motion shot draws for beat n (1-based), from the motion list. */
export const shotText = (shots, n) => (shots ?? []).filter(s => s.beat === n).flatMap(s => strings(s.props)).join(' ')

const hasWord = (text, words) => words.some(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, c => `\\${c}`)}\\b`, 'i').test(text))

export function honesty(cut, { config, shots = [] }) {
  const where = rawPlacer(cut, config)
  const out = []
  ;(cut.beats ?? []).forEach((b, i) => {
    if (b?.placeholder !== undefined) return
    const voice = String(b.voice ?? '')
    if (!b.evidence) out.push(`${where(i)}: needs evidence (footage, cast, log, report, render, illustration or demo-later): what is this picture, really?`)
    if (b.evidence === 'illustration' && !/illustration/i.test(`${shotText(shots, i + 1)} ${voice}`)) {
      out.push(`${where(i)}: an illustration must say "illustration" in its own heading or in the voice line`)
    }
    if (b.evidence === 'demo-later' && !hasWord(voice, config.honesty.laterWords)) {
      out.push(`${where(i)}: a demo recorded later must say so in the voice (one of: ${config.honesty.laterWords.join(', ')}), never pass as the original moment`)
    }
  })
  return out
}
