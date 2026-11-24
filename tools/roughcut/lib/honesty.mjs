// The honesty check: every beat says what it shows (real footage, a cast, a log, a report, a
// render from real code), an illustration says so in its own heading or the voice, and a demo
// recorded later says so in the voice. Placeholders are stand-ins and are skipped.
import { rawPlacer } from './lint.mjs'
import { beatFrames, fmtTimeline, rawStarts } from './timeline.mjs'

import { beatShotText } from '../../core/lib/beat-shots.mjs'
import { strings } from '../../core/lib/strings.mjs'
export { strings }

/**
 * The text the motion shots draw on beat n (1-based): a long cut's shots for that beat, or a Short shot's pieces for it
 * (core/lib/beat-shots.mjs). opts: { beats, media } of the cut, for shots that name a label or no beat.
 */
export const shotText = (shots, n, opts = {}) => beatShotText(shots, n, opts)

const hasWord = (text, words) => words.some(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, c => `\\${c}`)}\\b`, 'i').test(text))

export function honesty(cut, { config, shots = [] }) {
  const where = rawPlacer(cut, config)
  const out = []
  // the one allowed exception to real chronology: a short preview of the end, said plainly (call of 2026-11-18, R91 and R142)
  const fps = Number.isInteger(cut?.fps) && cut.fps > 0 ? cut.fps : config.timeline.fps
  const starts = rawStarts(Array.isArray(cut?.beats) ? cut.beats : [], fps)
  const h = config.honesty
  let previews = 0
  ;(cut.beats ?? []).forEach((b, i) => {
    if (b?.preview === true) {
      previews++
      const s = starts[i]
      const len = s?.span ? beatFrames(s.span, fps) / fps : 0
      if (previews > 1) out.push(`${where(i)}: only one preview beat is allowed`)
      if (s && s.start + len > h.previewBySec + 1e-6) out.push(`${where(i)}: a preview starts and ends inside the first ${h.previewBySec} s (this one ends at ${fmtTimeline(s.start + len)})`)
      if (len > h.previewMaxSec + 1e-6) out.push(`${where(i)}: a preview lasts ${h.previewMaxSec} s at most (this one is ${Math.round(len * 10) / 10} s)`)
      if (!hasWord(String(b.voice ?? ''), h.previewWords)) out.push(`${where(i)}: a preview's voice says it is the end result (one of: ${h.previewWords.join(', ')})`)
    }
    if (b?.placeholder !== undefined || b?.meme !== undefined) return
    const voice = String(b.voice ?? '')
    if (!b.evidence) out.push(`${where(i)}: needs evidence (footage, cast, log, report, render, illustration or demo-later): what is this picture, really?`)
    if (b.evidence === 'illustration' && !/illustration/i.test(`${shotText(shots, i + 1, { beats: cut.beats, media: cut.media })} ${voice}`)) {
      out.push(`${where(i)}: an illustration must say "illustration" in its own heading or in the voice line`)
    }
    if (b.evidence === 'demo-later' && !hasWord(voice, config.honesty.laterWords)) {
      out.push(`${where(i)}: a demo recorded later must say so in the voice (one of: ${config.honesty.laterWords.join(', ')}), never pass as the original moment`)
    }
  })
  return out
}
