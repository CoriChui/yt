// The shape of a drafted talk, before any line is picked. Three warnings, all heuristics for plain English like the by-ear
// checks, all only warnings (the owner decides):
//   caption-like  most lines are one short sentence on one beat, and no line runs on over several beats: a row of captions
//                 where a talk should be. A line is a caption when it is a single sentence of captionWordsMax words or fewer,
//                 with a span of one beat. It warns when more than captionPctMax percent of the lines are (and there are at
//                 least talkMinLines lines).
//   thin-talk     the talk is too thin for the cut: under talkMinWpm words a minute over the beats the draft speaks for
//                 (own-sound beats and beats the facts list as silent left out), or a run of beats with no line longer than talkSilentMaxSec seconds.
//   repeat-line   a line says again what an earlier line said: the same content words once the numbers are blanked, so
//                 "Red has 12, Blue has 9" and "Red has 14, Blue has 11" are one line. Similarity is the share of
//                 content words the two lines have in common (repeatSimilarity), over the nearest repeatLookback lines.
// Numbers come from the two drafts the owner judged (config/defaults.json story.why has them). The line of a beat is the
// picked one (as edited), else the writer's `suggest`, else its first version. A version's `span` is the list of beat labels
// its line covers, its own first (see schema/voice-draft.schema.json), so a draft can be measured before a line is picked.
import { countWords } from '../../core/lib/reading.mjs'
import { saidIn } from './draft.mjs'

export const TALK = { captionPctMax: 50, captionWordsMax: 12, talkMinLines: 6, talkMinWpm: 90, talkSilentMaxSec: 30, repeatSimilarity: 0.6, repeatLookback: 40, repeatMinWords: 3 }

const STOP = new Set(('a an the and or but so then to of in on at for with by from up out it its is are was were be been am i you he she we they ' +
  'this that these those there here as if just also very really now can could will would do does did has have had not no too one ' +
  'my your our their his her me us them what which who when while into than').split(' '))
const FILLER = new Set('okay look well yeah honestly basically actually kind sort'.split(' '))

/** The line a beat will say, as {id, text, span} (span: the labels it covers after its own) or null for a beat left silent. */
export function chosenLine(d) {
  if (!d.versions.length && d.picked === undefined) return null
  const v = d.versions.find((x) => x.id === d.picked) ?? d.versions.find((x) => x.id === d.suggest) ?? d.versions[0]
  const text = saidIn(d) ?? v?.text
  return text === undefined ? null : { id: v?.id ?? d.picked, text, span: (v?.span ?? []).slice(1) }
}

const sentenceCount = (t) => t.split(/[.!?…]+(?:\s|$)/).map((s) => s.trim()).filter(Boolean).length

/** The content words of a line, numbers blanked to one "#" so a score readout reads the same whatever the score. */
export function contentWords(text) {
  const w = String(text).toLowerCase().replace(/['’]/g, '').match(/[a-z]+|\d+/g) ?? []
  return new Set(w.map((x) => (/^\d/.test(x) ? '#' : x)).filter((x) => x === '#' || (!STOP.has(x) && !FILLER.has(x) && x.length > 1)))
}

/** The share of the smaller line's content words that the other line has too, 0 to 1. */
export function similarity(a, b) {
  const [x, y] = [contentWords(a), contentWords(b)]
  const small = Math.min(x.size, y.size)
  if (!small) return 0
  let same = 0
  for (const w of x) if (y.has(w)) same++
  return same / small
}

/** [{ id, beat, version, detail }]. beats: sheetBeats; t: the thresholds over TALK. */
export function talkShape({ draft, beats }, t = {}) {
  const th = { ...TALK, ...Object.fromEntries(Object.keys(TALK).filter((k) => t[k] !== undefined && t[k] !== null).map((k) => [k, t[k]])) }
  const out = []
  const at = new Map(beats.map((b, i) => [b.label, i]))
  const lines = draft.beats.map((d) => ({ d, i: at.get(d.label), line: chosenLine(d) })).filter((x) => x.i !== undefined).sort((a, b) => a.i - b.i)
  const said = lines.filter((x) => x.line)
  if (!said.length) return out

  // caption-like
  if (said.length >= th.talkMinLines) {
    const caption = said.filter((x) => !x.line.span.length && sentenceCount(x.line.text) <= 1 && countWords(x.line.text) <= th.captionWordsMax)
    const pct = Math.round((caption.length / said.length) * 100)
    if (pct > th.captionPctMax) out.push({ id: 'caption-like', beat: null, version: null, detail: `${caption.length} of ${said.length} lines (${pct}%) are one short sentence on one beat, and ${said.filter((x) => x.line.span.length).length} run on over beats; write one talk where a line carries a story moment over several beats, joined to the line before` })
  }

  // thin-talk (the same minimum: a draft of a few beats says nothing about the shape of a talk). dur of a beat is the gap to
  // the next one (a beat's own `sec` may hold a whole voice group)
  const dur = beats.map((b, i) => (i + 1 < beats.length ? beats[i + 1].start - b.start : b.sec))
  const voiced = new Array(beats.length).fill(false)
  for (const x of said) {
    voiced[x.i] = true
    for (const l of x.line.span) if (at.has(l)) voiced[at.get(l)] = true
  }
  beats.forEach((b, i) => { if (b.covered) voiced[i] = true })
  // only beats the draft speaks for count (a beat it never mentions is `beat-missing`'s business): beats it lists, the beats its
  // lines run over, and beats the cut already covers. A beat the facts list as silent on purpose is not a gap; a draft entry with no version still is.
  const listed = new Set(lines.map((x) => x.i))
  const open = beats.map((b, i) => !b.ownSound && !b.silent && (listed.has(i) || voiced[i]))
  const total = beats.reduce((a, b, i) => a + (open[i] ? dur[i] : 0), 0)
  const wordTotal = said.reduce((a, x) => a + countWords(x.line.text), 0)
  const judge = listed.size >= th.talkMinLines
  const wpm = total > 0 ? (wordTotal * 60) / total : 0
  if (judge && total > 0 && wpm < th.talkMinWpm) out.push({ id: 'thin-talk', beat: null, version: null, detail: `${wordTotal} words over ${Math.round(total)} s of cut is ${Math.round(wpm)} words a minute, under ${th.talkMinWpm}; a talk runs 150 to 180 over the voiced runtime, so add lines for the silent beats or run lines over them` })
  let run = 0
  let from = -1
  const flush = (i) => {
    if (judge && run > th.talkSilentMaxSec) out.push({ id: 'thin-talk', beat: beats[from].label, version: null, detail: `${Math.round(run)} s with no line from here to "${beats[i - 1].label}", over ${th.talkSilentMaxSec} s; give it a line or run the line before over it` })
    run = 0
    from = -1
  }
  beats.forEach((b, i) => {
    if (open[i] && !voiced[i]) {
      if (from < 0) from = i
      run += dur[i]
    } else flush(i)
  })
  flush(beats.length)

  // repeat-line
  const seen = []
  for (const x of said) {
    if (contentWords(x.line.text).size >= th.repeatMinWords) {
      const hit = seen.slice(-th.repeatLookback).find((y) => contentWords(y.line.text).size >= th.repeatMinWords && similarity(x.line.text, y.line.text) >= th.repeatSimilarity)
      if (hit) out.push({ id: 'repeat-line', beat: x.d.label, version: x.line.id, detail: `says what "${hit.d.label}" already said (${Math.round(similarity(x.line.text, hit.line.text) * 100)}% of its content words); give it something new or cut it` })
    }
    seen.push(x)
  }
  return out
}
