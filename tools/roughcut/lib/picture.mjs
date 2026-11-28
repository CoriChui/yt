// Guard 6, line vs picture: a number or a named thing in the voice line must be on screen,
// in numbersShown or namesShown (a name the picture shows that OCR can't read, such as a logo), the beat's verify text or target, the graphic's own text, or the OCR text
// of the beat's frames (ocrByBeat, keyed by 1-based beat number). Plain rates in config story.numberAllow
// ("sixty times a second") need no picture. AGENTS.md: "A number is
// spoken only when the picture shows it."
import { rawPlacer } from './lint.mjs'
import { numberAllowRes, numbersIn, withoutAllowed } from './story.mjs'
import { shotText, strings } from './honesty.mjs'

/** Names in a voice line: `code spans` and capitalised words that don't start a sentence. */
export function namesIn(voice, ignore = []) {
  const skip = new Set(ignore.map(w => w.toLowerCase()))
  const out = [...String(voice).matchAll(/`([^`]+)`/g)].map(m => m[1].trim())
  const plain = String(voice).replace(/`[^`]+`/g, ' ')
  for (const m of plain.matchAll(/\b[A-Z][A-Za-z0-9]+\b/g)) {
    const before = plain.slice(0, m.index).trimEnd()
    if (before === '' || /[.!?:]$/.test(before)) continue
    if (!skip.has(m[0].toLowerCase())) out.push(m[0])
  }
  return [...new Set(out)]
}

// portrait: a portrait cut, where ocrByBeat is the text of each reframed beat's vertical render (lib/render-text.mjs). There a
// beat with a frame counts only numbersShown, namesShown, its shot's text and its render's text: verify and fx.target were read on the
// 16:9 source, and the crop may have cut them out. A reframed beat with no render (null) cannot be checked, which is an error.
export function linePicture(cut, { config, ocrByBeat = null, shots = [], portrait = false }) {
  const where = rawPlacer(cut, config)
  const out = []
  const allowRes = numberAllowRes(config.story?.numberAllow)
  ;(cut.beats ?? []).forEach((b, i) => {
    const voice = String(b?.voice ?? '').trim()
    if (!voice) return
    const vertical = portrait && b.frame !== undefined
    if (vertical && ocrByBeat?.[i + 1] === null) {
      out.push(`${where(i)}: no vertical render to check the line against; run yt cut focus`)
      return
    }
    const source = vertical ? [] : [...strings(b.verify), ...strings(b.fx?.target)]
    const shown = [...strings(b.numbersShown), ...strings(b.namesShown), ...source, shotText(shots, i + 1, { beats: cut.beats, media: cut.media }), ocrByBeat?.[i + 1] ?? ''].join(' ')
    const shownNumbers = new Set(numbersIn(shown, { codes: true }))
    const numbers = [...new Set(numbersIn(withoutAllowed(voice, allowRes)))].filter(n => !shownNumbers.has(n))
    const lower = shown.toLowerCase()
    const names = namesIn(voice, config.picture.ignoreWords).filter(n => !lower.includes(n.toLowerCase()))
    if (numbers.length) out.push(`${where(i)}: said but not on screen: ${numbers.join(', ')} (show it, or add it to numbersShown only if the picture really shows it)`)
    if (names.length) out.push(`${where(i)}: named but not on screen: ${names.join(', ')} (show it, or add it to namesShown only if the picture really shows it, such as a logo)`)
  })
  return out
}
