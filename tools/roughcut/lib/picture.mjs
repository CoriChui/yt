// Guard 6, line vs picture: a number or a named thing in the voice line must be on screen,
// in numbersShown or namesShown (a name the picture shows that OCR can't read, such as a logo), the beat's verify text or target, the graphic's own text, or the OCR text
// of the beat's frames (ocrByBeat, keyed by 1-based beat number). Plain rates in config story.numberAllow
// ("sixty times a second") need no picture. AGENTS.md: "A number is
// spoken only when the picture shows it."
import { rawPlacer } from './lint.mjs'
import { numberAllowRes, numbersIn, withoutAllowed } from './story.mjs'
import { shotText, strings } from './honesty.mjs'
import { voiceRuns } from './voice-runs.mjs'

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

// A name or number spoken in a run-on line (voiceSpan, lib/voice-runs.mjs) is heard across the beats the line runs over, so
// the picture of any beat of the run can show it. With `timed` (the heard words on the timeline, { beats: [{ start, end }],
// words: per beat [{ word, start, end }] or null }) a name counts when the beat on screen at its word shows it, from
// audio.pictureSync.beforeSec before the word to afterSec after it (the voice-to-picture window). Without word times, or for a name
// not found in the heard words, any beat of the run counts. A beat outside the run never counts.
const squash = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Where a name is heard in a beat's words: [{ start, end }]. */
function nameTimes(name, words) {
  const want = squash(name)
  const out = []
  if (!want || !Array.isArray(words)) return out
  for (let i = 0; i < words.length; i++) {
    let got = ''
    for (let len = 1; len <= 5 && i + len <= words.length && want.startsWith(got + squash(words[i + len - 1].word)); len++) {
      got += squash(words[i + len - 1].word)
      if (got === want) { out.push({ start: words[i].start, end: words[i + len - 1].end }); i += len - 1; break }
    }
  }
  return out
}

// portrait: a portrait cut, where ocrByBeat is the text of each reframed beat's vertical render (lib/render-text.mjs). There a
// beat with a frame counts only numbersShown, namesShown, its shot's text and its render's text: verify and fx.target were read on the
// 16:9 source, and the crop may have cut them out. A reframed beat with no render (null) cannot be checked, which is an error.
export function linePicture(cut, { config, ocrByBeat = null, shots = [], portrait = false, timed = null }) {
  const where = rawPlacer(cut, config)
  const out = []
  const allowRes = numberAllowRes(config.story?.numberAllow)
  const beats = cut.beats ?? []
  const runs = voiceRuns(beats)
  const sync = { beforeSec: 0.5, afterSec: 1, ...(config.audio?.pictureSync ?? {}) }
  // what beat j's own picture shows, as one string
  const shownOf = j => {
    const b = beats[j]
    const vertical = portrait && b?.frame !== undefined
    const source = vertical ? [] : [...strings(b?.verify), ...strings(b?.fx?.target)]
    return [...strings(b?.numbersShown), ...strings(b?.namesShown), ...source, shotText(shots, j + 1, { beats: cut.beats, media: cut.media }), ocrByBeat?.[j + 1] ?? ''].join(' ')
  }
  beats.forEach((b, i) => {
    const voice = String(b?.voice ?? '').trim()
    if (!voice) return
    const vertical = portrait && b.frame !== undefined
    if (vertical && ocrByBeat?.[i + 1] === null) {
      out.push(`${where(i)}: no vertical render to check the line against; run yt cut focus`)
      return
    }
    const last = Math.max(i, runs.groupEnd[i])
    const group = []
    for (let j = i; j <= last; j++) group.push(j)
    const shownBy = group.map(shownOf)
    const shown = shownBy[0]
    const shownNumbers = new Set(numbersIn(shownBy.join(' '), { codes: true }))
    const numbers = [...new Set(numbersIn(withoutAllowed(voice, allowRes)))].filter(n => !shownNumbers.has(n))
    const isShown = n => {
      const low = n.toLowerCase()
      if (group.length === 1) return shown.toLowerCase().includes(low)
      const heard = nameTimes(n, timed?.words?.[i])
      if (!heard.length) return shownBy.some(t => t.toLowerCase().includes(low))
      // every time the name is heard, the beat on screen then must show it
      return heard.every(h => group.some((j, k) => {
        const span = timed.beats?.[j]
        return span && span.end > h.start - sync.beforeSec && span.start < h.end + sync.afterSec && shownBy[k].toLowerCase().includes(low)
      }))
    }
    const names = namesIn(voice, config.picture.ignoreWords).filter(n => !isShown(n))
    if (numbers.length) out.push(`${where(i)}: said but not on screen: ${numbers.join(', ')} (show it, or add it to numbersShown only if the picture really shows it)`)
    if (names.length) out.push(`${where(i)}: named but not on screen: ${names.join(', ')} (show it, or add it to namesShown only if the picture really shows it, such as a logo)`)
  })
  return out
}
