// Word-level edits of one recorded voice line, and the look-ups that go with them (pure: samples and word lists in,
// samples and plain objects out; no files, no whisper). The run module (line-edit-run.mjs) reads and writes files.
//
// An edit says what a line should start with, end with, or lose in the middle, by words, never by seconds:
//   { start: "I want", end: "the crowd grows", drop: ["and look"] }
// Each phrase is found in the line's whisper words, and the cut goes to the quietest 10 ms within windowSec of the word
// boundary. No dip below maxDb in that window means no cut: it is refused with the reason, never done blind.
import { normToken, levenshtein } from '../../audio/lib/whisper.mjs'

export const RATE = 48000
export const DEFAULTS = { windowSec: 0.15, maxDb: -38, winSec: 0.01, hopSec: 0.005, fadeSec: 0.005, leadSec: 0.07, edgeWords: 3 }

const round = (n) => Math.round(n * 1000) / 1000

/** Tokens of a phrase the way words are compared: lower case, letters and digits only. */
export const tokens = (text) => String(text ?? '').split(/\s+/).map(normToken).filter(Boolean)

/** True when a heard word and a wanted word are the same word (a one letter slip is allowed from five letters up). */
export function sameWord(heard, want) {
  const a = normToken(heard)
  const b = normToken(want)
  if (!a || !b) return false
  return a === b || (Math.min(a.length, b.length) >= 5 && levenshtein(a, b) <= 1)
}

/**
 * A phrase, as { text, nth } or "text" or "text#2" (the 2nd place it is said), the way an edit stores it.
 */
export function parsePhrase(p) {
  if (p && typeof p === 'object') return { text: String(p.text ?? ''), nth: Number.isInteger(p.nth) && p.nth > 0 ? p.nth : 1 }
  const m = /^(.*?)(?:#(\d+))?$/s.exec(String(p ?? '').trim())
  return { text: m[1].trim(), nth: m[2] ? Number(m[2]) : 1 }
}

/** All places the phrase's words come one after another in `words` (each { word }): [{ i, j }], j the last word's index. */
export function phrasePlaces(words, phrase) {
  const want = tokens(phrase)
  if (!want.length) return []
  const out = []
  for (let i = 0; i + want.length <= words.length; i++) {
    if (want.every((t, k) => sameWord(words[i + k].word, t))) out.push({ i, j: i + want.length - 1 })
  }
  return out
}

/** The one place of a phrase: throws a plain sentence when it is not said, or said twice and no #n was given. */
export function findPhrase(words, phrase, what = 'phrase') {
  const { text, nth } = parsePhrase(phrase)
  const places = phrasePlaces(words, text)
  if (!text.trim()) throw new Error(`${what} is empty`)
  if (!places.length) throw new Error(`${what} "${text}" is not in the line (heard: ${words.map((w) => w.word).join(' ')})`)
  if (places.length > 1 && !/#\d+\s*$/.test(String(phrase)) && !(typeof phrase === 'object' && phrase.nth)) {
    throw new Error(`${what} "${text}" is said ${places.length} times in the line; say which, like "${text}#2"`)
  }
  if (nth > places.length) throw new Error(`${what} "${text}" is said only ${places.length} time${places.length > 1 ? 's' : ''}, not ${nth}`)
  return { ...places[nth - 1], nth, text }
}

/** Level in dB of each window: [{ t (centre, s), db }], over [t0, t1] of the samples. */
export function windowLevels(x, rate, t0, t1, { winSec = DEFAULTS.winSec, hopSec = DEFAULTS.hopSec } = {}) {
  const win = Math.max(1, Math.round(winSec * rate))
  const hop = Math.max(1, Math.round(hopSec * rate))
  const a = Math.max(0, Math.round(t0 * rate))
  const b = Math.min(x.length, Math.round(t1 * rate))
  const out = []
  for (let i = a; i + win <= b; i += hop) {
    let s = 0
    for (let k = i; k < i + win; k++) s += x[k] * x[k]
    out.push({ t: (i + win / 2) / rate, db: 10 * Math.log10(s / win + 1e-12) })
  }
  return out
}

/**
 * The cut point for a word boundary: the quietest window within windowSec of `t` (inside [lo, hi] of the line). Among windows
 * within 0.5 dB of the quietest, the one nearest the boundary. Throws when even the quietest is louder than maxDb.
 * Returns { at (s), db, shift (s from the boundary) }.
 */
export function snapCut(x, rate, t, { lo = 0, hi = Infinity, windowSec = DEFAULTS.windowSec, maxDb = DEFAULTS.maxDb, what = 'the cut' } = {}) {
  const lv = windowLevels(x, rate, Math.max(lo, t - windowSec), Math.min(hi, t + windowSec))
  if (!lv.length) throw new Error(`${what} at ${round(t)} s: no audio to look at around it`)
  const min = Math.min(...lv.map((l) => l.db))
  if (min > maxDb) throw new Error(`${what} at ${round(t)} s: no pause there (the quietest 10 ms within ${Math.round(windowSec * 1000)} ms is ${min.toFixed(1)} dB, above ${maxDb} dB); no cut made`)
  const near = lv.filter((l) => l.db <= min + 0.5).sort((p, q) => Math.abs(p.t - t) - Math.abs(q.t - t))[0]
  return { at: round(near.t), db: round(near.db), shift: round(near.t - t) }
}

/**
 * Resolves an edit against one line. x: the file's samples; span: { from, to } of the line in the file (s); words: the file's
 * words ({ word, start, end }, only those of this line are used); text: the line's written text (optional);
 * edit: { start?, end?, drop?: [phrase] }.
 * Returns { keep: [{ from, to }] (file seconds, in order), cuts: [{ kind, phrase, word, boundary, at, db, shift }],
 * text, words: [{ word, start, end }] (the kept words, times from the start of the edited audio), sec }.
 */
export function resolveEdit({ x, rate = RATE, span, words, text = null, edit, opts = {} }) {
  const o = { ...DEFAULTS, ...opts }
  const mine = words.filter((w) => w.start >= span.from - 0.011 && w.end <= span.to + 0.011)
  if (!mine.length) throw new Error(`no words heard between ${round(span.from)} s and ${round(span.to)} s`)
  const snap = (t, what) => snapCut(x, rate, t, { lo: span.from, hi: span.to, windowSec: o.windowSec, maxDb: o.maxDb, what })
  const cuts = []
  const gone = [] // [from, to] file seconds removed
  const goneWords = [] // [i, j] word indexes removed
  const add = (kind, phrase, boundaryWord, boundary, side) => {
    const c = snap(boundary, `${kind} "${phrase.text}": the cut ${side}`)
    cuts.push({ kind, phrase: phrase.text, word: mine[boundaryWord].word, boundary: round(boundary), ...c })
    return c.at
  }
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
  if (edit.start != null) {
    const p = parsePhrase(edit.start)
    const pl = findPhrase(mine, edit.start, 'start')
    if (pl.i > 0) {
      const at = add('start', p, pl.i, mine[pl.i].start, 'before it')
      gone.push([span.from, at]); goneWords.push([0, pl.i - 1])
    }
  }
  if (edit.end != null) {
    const p = parsePhrase(edit.end)
    const pl = findPhrase(mine, edit.end, 'end')
    if (pl.j < mine.length - 1) {
      const at = add('end', p, pl.j, mine[pl.j].end, 'after it')
      gone.push([at, span.to]); goneWords.push([pl.j + 1, mine.length - 1])
    }
  }
  for (const d of asList(edit.drop)) {
    const p = parsePhrase(d)
    const pl = findPhrase(mine, d, 'drop')
    const from = add('drop', p, pl.i, mine[pl.i].start, 'before it')
    if (pl.j === mine.length - 1) {
      const to = add('drop', p, pl.j, mine[pl.j].end, 'after it')
      gone.push([from, to])
    } else {
      const to = add('drop', p, pl.j + 1, mine[pl.j + 1].start, 'after it')
      gone.push([from, to])
    }
    goneWords.push([pl.i, pl.j])
  }
  gone.sort((a, b) => a[0] - b[0])
  for (let k = 1; k < gone.length; k++) if (gone[k][0] < gone[k - 1][1]) throw new Error('two of the cuts overlap (a drop inside the start or end cut, or two drops on the same words)')
  for (const [a, b] of gone) if (!(b > a)) throw new Error(`a cut would remove nothing or run backwards (${round(a)} s to ${round(b)} s); the pause it needs is not where the words say`)
  const keep = []
  let cur = span.from
  for (const [a, b] of gone) { if (a > cur) keep.push({ from: round(cur), to: round(a) }); cur = b }
  if (span.to > cur) keep.push({ from: round(cur), to: round(span.to) })
  if (!keep.length) throw new Error('the edit leaves nothing of the line')
  const isGone = (k) => goneWords.some(([i, j]) => k >= i && k <= j)
  const toLocal = (t) => {
    let s = 0
    for (const g of keep) {
      if (t <= g.from) break
      s += Math.min(t, g.to) - g.from
    }
    return s
  }
  const kept = mine.map((w, k) => ({ w, k })).filter(({ k }) => !isGone(k))
  const outWords = kept.map(({ w }) => ({ word: w.word, start: round(toLocal(w.start)), end: round(toLocal(w.end)) }))
  const sec = round(keep.reduce((a, g) => a + (g.to - g.from), 0))
  return { keep, cuts, text: editedText(text ?? mine.map((w) => w.word).join(' '), mine, edit), words: outWords, sec }
}

/** The line's written text after the edit: the words before the start phrase, after the end phrase and the drops are taken out. */
export function editedText(text, heard, edit) {
  const raw = String(text).replace(/\s+/g, ' ').trim().split(' ')
  const norm = raw.map(normToken)
  const at = (phrase, tail) => {
    const { text: t, nth } = parsePhrase(phrase)
    const want = tokens(t)
    const places = []
    for (let i = 0; i + want.length <= raw.length; i++) if (want.every((w, k) => sameWord(norm[i + k], w) || norm[i + k] === w)) places.push(i)
    const i = places[Math.min(nth, places.length) - 1]
    if (i == null) throw new Error(`the words "${t}" are not in the line's text (${raw.join(' ')}); fix the text or the phrase`)
    return tail ? i + want.length - 1 : i
  }
  const drop = new Array(raw.length).fill(false)
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
  if (edit.start != null) for (let k = 0; k < at(edit.start, false); k++) drop[k] = true
  if (edit.end != null) for (let k = at(edit.end, true) + 1; k < raw.length; k++) drop[k] = true
  for (const d of asList(edit.drop)) {
    const { text: t } = parsePhrase(d)
    const i = at(d, false)
    for (let k = i; k < i + tokens(t).length; k++) drop[k] = true
  }
  const left = raw.filter((_, k) => !drop[k])
  if (!left.length) return ''
  if (edit.start != null) left[0] = left[0].replace(/[a-z]/i, (c) => c.toUpperCase())
  const last = left.length - 1
  if (!/[.!?]["')\]]*$/.test(left[last])) left[last] = `${left[last].replace(/[,;:\u2014-]+$/, '')}${edit.end != null || drop[raw.length - 1] ? '.' : ''}`
  return left.join(' ')
}

/** The kept stretches joined, each join and both ends faded over fadeSec so a cut never clicks. */
export function renderKept(x, rate, keep, { fadeSec = DEFAULTS.fadeSec } = {}) {
  const parts = keep.map((g) => Float32Array.from(x.subarray(Math.round(g.from * rate), Math.round(g.to * rate))))
  for (const p of parts) {
    const f = Math.min(Math.floor(p.length / 2), Math.round(fadeSec * rate))
    for (let i = 0; i < f; i++) { p[i] *= i / f; p[p.length - 1 - i] *= i / f }
  }
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/** RMS of the samples above `floor` (silence and room noise left out). 0 when there are none. */
export function speechRms(x, floor = 0.01) {
  let s = 0
  let n = 0
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > floor) { s += x[i] * x[i]; n++ }
  return n ? Math.sqrt(s / n) : 0
}

/** A new take at the level of the old line: gain by the speech RMS of both, leadSec of silence in front. */
export function matchLevel(fresh, old, { leadSec = DEFAULTS.leadSec, rate = RATE } = {}) {
  const a = speechRms(old)
  const b = speechRms(fresh)
  if (!a || !b) throw new Error(`cannot match the level: the ${!a ? 'old line' : 'new take'} has no speech above 0.01`)
  const gain = a / b
  const lead = Math.round(leadSec * rate)
  const out = new Float32Array(lead + fresh.length)
  for (let i = 0; i < fresh.length; i++) out[lead + i] = fresh[i] * gain
  return { samples: out, gainDb: round(20 * Math.log10(gain)) }
}

/**
 * The re-transcribe check: the edited line's heard words against its new text. The first and the last word must be the wanted
 * ones, and of the first and last edgeWords at most one may be off. Returns { ok, problems, heardStart, heardEnd }.
 */
export function checkEdited(heard, text, { edgeWords = DEFAULTS.edgeWords } = {}) {
  const want = String(text).split(/\s+/).filter((w) => normToken(w))
  const got = heard.map((w) => w.word).filter((w) => normToken(w))
  const problems = []
  if (!got.length) return { ok: false, problems: ['nothing was heard in the edited line'], heardStart: '', heardEnd: '' }
  const n = Math.min(edgeWords, want.length, got.length)
  const side = (name, w, g) => {
    if (!sameWord(g[0], w[0]) && name === 'start') problems.push(`starts with "${g[0]}", wanted "${w[0]}"`)
    if (!sameWord(g.at(-1), w.at(-1)) && name === 'end') problems.push(`ends with "${g.at(-1)}", wanted "${w.at(-1)}"`)
    const miss = w.filter((t, k) => !sameWord(g[k], t)).length
    if (miss > 1) problems.push(`the ${name} of the line was heard as "${g.join(' ')}", wanted "${w.join(' ')}"`)
  }
  side('start', want.slice(0, n), got.slice(0, n))
  side('end', want.slice(-n), got.slice(-n))
  const extra = got.length - want.length
  if (Math.abs(extra) > Math.max(2, Math.round(want.length * 0.25))) problems.push(`heard ${got.length} words, the new text has ${want.length}`)
  return { ok: problems.length === 0, problems, heardStart: got.slice(0, n).join(' '), heardEnd: got.slice(-n).join(' ') }
}

/**
 * Phrase to timeline time. lines: [{ beat, words: [{ word, t, end }] }] (t on the timeline, seconds). Returns the first place
 * (or the nth, from "phrase#n") of the phrase in that beat: { beat, t, end, words, from, to }, or throws a plain sentence.
 */
export function phraseTime(lines, beat, phrase) {
  const line = lines.find((l) => l.beat === beat)
  if (!line) throw new Error(`beat ${beat} has no voice line in the cut`)
  const pl = findPhrase(line.words.map((w) => ({ word: w.word })), phrase, 'phrase')
  const a = line.words[pl.i]
  const b = line.words[pl.j]
  return { beat, t: a.t, end: b.end, words: line.words.slice(pl.i, pl.j + 1).map((w) => w.word).join(' '), from: pl.i + 1, to: pl.j + 1 }
}

/** Timeline time to the line and word said there: { beat, index, word, t, context } or null when no voice is heard then. */
export function wordAtTime(lines, t, { slack = 0.05, around = 3 } = {}) {
  for (const l of lines) {
    const k = l.words.findIndex((w) => t >= w.t - slack && t <= w.end + slack)
    if (k < 0) continue
    // two words close together: the one whose start is nearest
    let best = k
    for (let m = k; m < l.words.length && l.words[m].t <= t + slack; m++) if (Math.abs(l.words[m].t - t) < Math.abs(l.words[best].t - t)) best = m
    const ctx = l.words.slice(Math.max(0, best - around), best + around + 1).map((w, i) => (Math.max(0, best - around) + i === best ? `[${w.word}]` : w.word)).join(' ')
    return { beat: l.beat, index: best + 1, word: l.words[best].word, t: l.words[best].t, context: ctx }
  }
  return null
}
