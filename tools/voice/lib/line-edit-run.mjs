// The files side of word-level line edits: the edits list (voice-edits.json in the video folder), rendering each edited line
// to its own wav with the re-transcribe check, splicing the edited lines into a copy of the recording, and the beat + phrase
// to timeline time index. The sample maths is in line-edit.mjs. Whisper and ffmpeg come in as functions, so tests pass fakes.
import fs from 'node:fs'
import path from 'node:path'

import { RATE, checkEdited, matchLevel, renderKept, resolveEdit } from './line-edit.mjs'

export const EDITS_NAME = 'voice-edits.json'
export const editsFile = (root) => path.join(root, EDITS_NAME)
export const outDir = (config) => path.join(config.paths.output, 'audio', 'line-edits')
export const resolvedFile = (config) => path.join(config.paths.output, 'audio', 'line-edits.json')
/** The recording with the edited lines spliced in: yt voice edit apply writes it, and yt audio transcribe takes it from there. */
export const editedRecording = (config) => path.join(config.paths.output, 'audio', 'voice-edited.wav')

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** The edits list as { version: 1, lines: { "<beat>": { start?, end?, drop?, replace?, said? } } }; a missing file is an empty list. */
export function readEdits(file) {
  if (!fs.existsSync(file)) return { version: 1, lines: {} }
  let e
  try {
    e = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    throw new Error(`could not read ${file}: ${err.message}`)
  }
  const problems = editProblems(e)
  if (problems.length) throw new Error(`${file}: ${problems.join('; ')}`)
  return e
}

export function writeEdits(file, edits) {
  fs.writeFileSync(file, `${JSON.stringify(edits, null, 1)}\n`)
}

/** Plain-sentence problems with an edits list (empty when it can be used). */
export function editProblems(e) {
  const out = []
  if (!e || typeof e !== 'object' || e.version !== 1 || typeof e.lines !== 'object' || !e.lines) return ['it must be { "version": 1, "lines": { "<beat>": { ... } } }']
  const phrase = (p) => typeof p === 'string' ? p.trim() !== '' : p && typeof p === 'object' && typeof p.text === 'string' && p.text.trim() !== ''
  for (const [beat, l] of Object.entries(e.lines)) {
    if (!/^[1-9]\d*$/.test(beat)) out.push(`"${beat}" is not a beat number`)
    if (!l || typeof l !== 'object') { out.push(`beat ${beat}: not an object`); continue }
    for (const k of Object.keys(l)) if (!['start', 'end', 'drop', 'replace', 'said'].includes(k)) out.push(`beat ${beat}: unknown key "${k}"`)
    if (l.start != null && !phrase(l.start)) out.push(`beat ${beat}: start must be a phrase`)
    if (l.end != null && !phrase(l.end)) out.push(`beat ${beat}: end must be a phrase`)
    if (l.drop != null && !(Array.isArray(l.drop) && l.drop.length && l.drop.every(phrase))) out.push(`beat ${beat}: drop must be a list of phrases`)
    if (l.replace != null) {
      if (typeof l.replace?.file !== 'string' || !l.replace.file) out.push(`beat ${beat}: replace needs a file`)
      if (l.start != null || l.end != null || l.drop != null) out.push(`beat ${beat}: replace stands alone (a new take is the whole line); drop the other edits or the replace`)
    } else if (l.start == null && l.end == null && l.drop == null) out.push(`beat ${beat}: nothing to do (no start, end, drop or replace)`)
  }
  return out
}

/** Sets or changes one beat's edit. patch: { start, end, drop: [..] (added), replace, said }. Returns the new list. */
export function setEdit(edits, beat, patch) {
  const cur = { ...(edits.lines[String(beat)] ?? {}) }
  for (const k of ['start', 'end', 'replace', 'said']) if (patch[k] != null) cur[k] = patch[k]
  if (patch.drop?.length) cur.drop = [...(cur.drop ?? []), ...patch.drop]
  if (patch.replace != null) { delete cur.start; delete cur.end; delete cur.drop }
  else if (cur.replace && (patch.start != null || patch.end != null || patch.drop?.length)) delete cur.replace
  const next = { ...edits, lines: { ...edits.lines, [String(beat)]: cur } }
  const problems = editProblems(next)
  if (problems.length) throw new Error(problems.join('; '))
  return next
}

/**
 * Renders every edited line. in: {
 *   edits, spans [{ beat, from, to }] (the line's place in the recording), words (the recording's words), samples (the
 *   recording), lines { beat: written text }, decode(file) -> samples, writeWav(file, samples), transcribe(wavFile) -> words,
 *   dir (where the line wavs go), opts (line-edit.mjs DEFAULTS), only (a list of beats) }
 * Returns [{ beat, kind, ok, problems, oldText, text, wav, sec, cuts, keep, words, from, to, check }]. A problem with one line (no pause,
 * a phrase not heard, the check failing) is on that line; it never stops the others. A line that failed to cut writes no wav.
 */
export function renderLineEdits(inp) {
  const { edits, spans, words, samples, lines, decode, writeWav, transcribe, dir, opts = {}, only = null } = inp
  const rate = inp.rate ?? RATE
  fs.mkdirSync(dir, { recursive: true })
  const out = []
  for (const [key, edit] of Object.entries(edits.lines)) {
    const beat = Number(key)
    if (only && !only.includes(beat)) continue
    const span = spans.find((s) => s.beat === beat)
    const base = { beat, kind: edit.replace ? 'replace' : 'edit', ok: false, problems: [], oldText: oneLine(lines[beat]), said: edit.said ?? null }
    if (!span || span.from == null) { out.push({ ...base, problems: [`beat ${beat} has no voice line heard in the recording`] }); continue }
    const wav = path.join(dir, `${beat}.wav`)
    const old = samples.subarray(Math.round(span.from * rate), Math.round(span.to * rate))
    try {
      let line
      if (edit.replace) {
        const file = edit.replace.file
        if (!fs.existsSync(file)) throw new Error(`the new take ${file} is not there`)
        const m = matchLevel(decode(file), old, { rate, leadSec: opts.leadSec })
        const text = oneLine(edit.replace.text ?? lines[beat])
        line = { samples: m.samples, text, cuts: [], keep: [], gainDb: m.gainDb }
      } else {
        const r = resolveEdit({ x: samples, rate, span, words, text: lines[beat] ?? null, edit, opts })
        line = { samples: renderKept(samples, rate, r.keep, { fadeSec: opts.fadeSec }), text: r.text, cuts: r.cuts, keep: r.keep, mapped: r.words }
      }
      writeWav(wav, line.samples)
      const heard = transcribe(wav)
      const check = checkEdited(heard, line.text, { edgeWords: opts.edgeWords })
      // the words as heard in the new audio, from the first word on (the lookups use them)
      const t0 = heard[0]?.start ?? 0
      const hw = heard.map((w) => ({ word: w.word, start: +(w.start - t0).toFixed(3), end: +(w.end - t0).toFixed(3) }))
      out.push({ ...base, ok: check.ok, problems: check.problems, text: line.text, wav, sec: +(line.samples.length / rate).toFixed(3), cuts: line.cuts, keep: line.keep, gainDb: line.gainDb, words: line.mapped ?? hw, heardWords: hw, from: span.from, to: span.to, check: { heardStart: check.heardStart, heardEnd: check.heardEnd } })
    } catch (e) {
      out.push({ ...base, text: base.oldText, problems: [e.message] })
    }
  }
  return out
}

/** What goes in <output>/audio/line-edits.json: the lines that cut, with their cuts, so later steps and a reader can see them. */
export const resolvedRecord = (results, { voice }) => ({ version: 1, voice, lines: results.filter((r) => r.wav && r.ok).map(({ beat, kind, oldText, text, wav, sec, cuts, keep, words, from, to, said, gainDb }) => ({ beat, kind, oldText, text, wav, sec, cuts, keep, words, from, to, said, gainDb })) })

/**
 * The recording with the edited lines put in their own places: each edited line's wav at its line's start, the rest of its old
 * slot silent, so no other line moves (yt audio retime and tighten close the gap after). rendered: resolvedRecord lines.
 * allSpans: every line's span, to know how much room a longer new take has (up to 0.05 s before the next line).
 */
export function spliceRecording(samples, rendered, allSpans, { decode, rate = RATE }) {
  const out = Float32Array.from(samples)
  const sorted = allSpans.filter((s) => s.from != null).sort((a, b) => a.from - b.from)
  const done = []
  const problems = []
  for (const r of rendered) {
    const a = Math.round(r.from * rate)
    const b = Math.round(r.to * rate)
    const next = sorted.find((s) => s.from > r.from + 1e-6)
    const room = Math.min(out.length, next ? Math.round((next.from - 0.05) * rate) : out.length)
    const x = decode(r.wav)
    if (a + x.length > room) { problems.push(`beat ${r.beat}: the new line is ${(x.length / rate).toFixed(2)} s and the room before the next line is ${((room - a) / rate).toFixed(2)} s`); continue }
    out.fill(0, a, Math.max(b, a + x.length))
    out.set(x, a)
    done.push(r.beat)
  }
  return { samples: out, done, problems }
}

/**
 * Every voiced beat's words on the timeline: [{ beat, start, words: [{ word, t, end }] }], t in seconds from the cut's start.
 * pieces: voicePieces() of the cut (needs toTimeline), words: the recording's words, resolved: the edit record (or null),
 * editedIn: true when the recording already has the edits in it (then its own words are used, never the record's).
 * A line edited but not yet spliced into the recording has its words moved to where the edit puts them: the line still starts
 * where the retime put it, and the words kept after a cut come earlier by what was cut out.
 */
export function timelineLines(pieces, words, { resolved = null, editedIn = false } = {}) {
  return pieces.map((p) => {
    const heard = words.filter((w) => w.start >= p.from - 0.011 && w.end <= p.to + 0.011)
    const r = !editedIn && resolved?.lines?.find((l) => l.beat === p.beat)
    if (r?.words?.length) {
      const t0 = p.toTimeline(p.from)
      const first = r.words[0].start
      return { beat: p.beat, edited: true, words: r.words.map((w) => ({ word: w.word, t: +(t0 + w.start - first).toFixed(3), end: +(t0 + w.end - first).toFixed(3) })) }
    }
    return { beat: p.beat, edited: false, words: heard.map((w) => ({ word: w.word, t: +p.toTimeline(w.start).toFixed(3), end: +p.toTimeline(w.end).toFixed(3) })) }
  })
}


