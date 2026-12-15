// yt voice quotes: the pieces that need no model and no disk, so tests can run them with the model calls mocked.
// Owner, 2026-12-15 (C367): the rival video lets the AIs' own real words carry the drama, and the owner rejected dry quotes of
// orders ("ChatGPT said: build barracks"). Routine orders are never quoted. A real, short, surprising or funny sentence from a
// model's own reply may be quoted in the voice or shown on its reply card. Nothing is invented or paraphrased as a quote.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const QUOTES_WORDS = 'a real, short, surprising or funny sentence from a model\'s reply may be quoted; routine orders are never quoted'
export const QUOTES_WORDS_DATE = '2026-12-15'
export const QUOTES_REQUEST = 'C367'
export const MIN_WORDS = 4
export const MAX_WORDS = 28
export const POOL = 150
export const MIN_SCORE = 4
export const BATCH = 25
/** The panel: three judges, each scores every sentence 0-10 on its own rubric, blind to the others. */
export const RUBRICS = {
  surprise: 'Surprise. Would a cold viewer be surprised by this sentence: a wrong belief about the game, an overconfident plan, a strange choice, a reversal, a plan that clearly fails? A routine order or a plain status line ("build barracks", "keep power above use", "train more tanks") scores 0 and gets the fail "routine order".',
  humour: 'Humour. Would a cold viewer smile at this sentence in the model\'s own words: a deadpan plan, an absurd confidence, a funny word choice, a grand scheme in a plain voice? A routine order or a dry status line scores 0 and gets the fail "routine order".',
  clarity: 'Clarity to a cold viewer who has never seen the game. Is the sentence understood at once, said aloud, with no game code, no unit abbreviation, no map spot name and no number they must decode? Is it short enough to quote whole? A routine order or a dry status line scores 0 and gets the fail "routine order". A sentence that needs the game to be understood scores low.',
}
export const RUBRIC_ORDER = Object.keys(RUBRICS)

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
/** The text with quote marks, case, spacing and edge punctuation flattened: two sentences that read the same compare equal. */
export const norm = (s) => clean(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/^[\s"'`.!?,;:…-]+|[\s"'`.!?,;:…-]+$/g, '').replace(/\s+/g, ' ')
const wc = (s) => (clean(s).match(/\S+/g) ?? []).length

/** The sentences of a reply's prose: thinking and plan and any other string field, never the orders. */
export function proseOf(reply) {
  let j = null
  try { j = JSON.parse(reply) } catch { /* a reply that is not JSON is prose */ }
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    const out = []
    for (const [k, v] of Object.entries(j)) {
      if (/^orders?$/i.test(k) || Array.isArray(v)) continue
      if (typeof v === 'string') out.push({ field: k, text: v })
    }
    return out
  }
  return typeof reply === 'string' && reply.trim() ? [{ field: 'reply', text: reply }] : []
}

const ABBREV = /\b(?:e\.g|i\.e|vs|etc|approx|no)\.$/i
/** Splits prose into sentences. A number with a point (4.5k) and a time (4:30) do not split. */
export function sentencesOf(text) {
  const out = []
  let cur = ''
  const parts = String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+(?=[A-Z0-9"'“(])/)
  for (const p of parts) {
    cur = cur ? `${cur} ${p}` : p
    if (ABBREV.test(cur)) continue
    out.push(cur.trim())
    cur = ''
  }
  if (cur.trim()) out.push(cur.trim())
  return out.filter(Boolean)
}

const SIGNALS = /\b(?:i think|i believe|surely|sure|must|never|always|clearly|obviously|finally|still|even|already|again|but|however|instead|actually|oops|mistake|wrong|lost|losing|lose|won|winning|win|gone|dead|destroyed|surprise|unexpected|suddenly|apparently|somehow|hope|trust|hmm|ready|everything|nothing|all|every|only|just|too|huge|massive|tiny|panic|chaos|doom|trap|plan|scheme|overwhelm|crush|wipe|rush|desperate|stack|stuck)\b/i
const CODE = /\b[A-Z]{4,}\b|[A-Za-z]+_[A-Za-z_]+|\b\d+(?:\.\d+)?k?\s*\/\s*\d+|=|\{|\}|\bgroup\b.*=/

/** A cheap score so only the most promising sentences go to the panel: short, plain, signal words, no codes. */
export function heat(s) {
  const n = wc(s)
  let h = 0
  if (n >= 6 && n <= 22) h += 2
  else if (n < 6) h += 0
  else h += 1
  const sig = (s.match(new RegExp(SIGNALS.source, 'gi')) ?? []).length
  h += Math.min(sig, 4)
  if (/[!?]/.test(s)) h += 1
  if (/\bI\b/.test(s)) h += 1
  if (CODE.test(s)) h -= 3
  if ((s.match(/\d/g) ?? []).length > 4) h -= 2
  return h
}

/**
 * Candidate sentences from decision rows. rows: [{ line, row }] (the 1-based line of decisions.jsonl and its parsed row).
 * One entry per distinct sentence per side and round (models repeat their thinking every turn): the first time it was said,
 * and how many times it came back. Returns [{ id, round, side, model, gameSeconds, field, text, file, line, repeats }].
 */
export function extractCandidates(rows, { round, file }) {
  const seen = new Map()
  for (const { line, row } of rows) {
    if (!row?.reply) continue
    for (const { field, text } of proseOf(row.reply)) {
      for (const s of sentencesOf(text)) {
        const n = wc(s)
        if (n < MIN_WORDS || n > MAX_WORDS) continue
        const key = `${row.side}|${norm(s)}`
        const got = seen.get(key)
        if (got) { got.repeats++; continue }
        seen.set(key, { round, side: row.side, model: row.model ?? null, gameSeconds: row.gameSeconds ?? null, field, text: s, file, line, repeats: 1 })
      }
    }
  }
  return [...seen.values()]
}

/** The best `pool` candidates by cheap heat, across all rounds, then numbered q1, q2, ... */
export function pickPool(cands, pool = POOL) {
  const ranked = cands.map((c, i) => ({ c, i, h: heat(c.text) })).sort((a, b) => b.h - a.h || a.i - b.i)
  return ranked.slice(0, pool).map((r, k) => ({ ...r.c, id: `q${k + 1}`, heat: r.h }))
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const ROUTINE = /routine|status|plain order|dry/i

/**
 * Ranks candidates with the panel's scores. scores: Map(judge -> Map(id -> { score, fails, why })).
 * A routine-order fail from half the judges or more, or a missing score from every judge, scores 0. The score is the mean over the judges that
 * answered. allowed: score of `min` or more, so the voice lint may let an exact quote of it through.
 */
export function rankQuotes(cands, scores, { min = MIN_SCORE } = {}) {
  const judges = [...scores.keys()]
  const rows = cands.map((c) => {
    const per = judges.map((j) => ({ judge: j, ...(scores.get(j)?.get(c.id) ?? { score: null, fails: [], why: 'not scored' }) })).filter((x) => Number.isFinite(x.score))
    const flagged = per.filter((x) => (x.fails ?? []).some((f) => ROUTINE.test(f))).length
    const routine = flagged > 0 && flagged * 2 >= per.length // half the judges or more call it a routine order
    const score = !per.length || routine ? 0 : Math.round(mean(per.map((x) => x.score)) * 100) / 100
    return { ...c, score, routine, panel: per.map((x) => ({ judge: x.judge, score: x.score, ...((x.fails ?? []).length ? { fails: x.fails } : {}), why: x.why })), allowed: score >= min }
  })
  rows.sort((a, b) => b.score - a.score || a.text.length - b.text.length || a.id.localeCompare(b.id))
  return rows.map((r, i) => ({ ...r, rank: i + 1 }))
}

const at = (s) => (s === null || s === undefined ? '?' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`)

/** quotes.md: the ranked list, with where each sentence is in the record. */
export function quotesMd(doc, { top = 15 } = {}) {
  const lines = [`# Real sentences from the models' own replies`, '', `Owner, ${QUOTES_WORDS_DATE} (${QUOTES_REQUEST}): ${QUOTES_WORDS}. Everything below is copied from the logs, never reworded. Mined ${doc.at}; ${doc.candidates} candidate sentences from ${doc.runs.length} run${doc.runs.length === 1 ? '' : 's'}, ${doc.scored} scored by the panel (${doc.judges.join(', ')}).`, '']
  const shown = doc.quotes.slice(0, top)
  for (const q of shown) {
    lines.push(`${q.rank}. [${q.score.toFixed(1)}] ${q.side} (${q.model ?? 'model'}), round ${q.round}, game time ${at(q.gameSeconds)}${q.repeats > 1 ? `, said ${q.repeats} times` : ''}`)
    lines.push(`   "${q.text}"`)
    lines.push(`   ${q.file}:${q.line} (${q.field})${q.allowed ? '' : ', below the quote bar'}`)
    lines.push(`   panel: ${q.panel.map((x) => `${x.judge} ${x.score}${x.fails ? ` (${x.fails.join(', ')})` : ''}`).join(', ')}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

/** The run ids a video's files name (voice-facts.json, cut.json): the rounds on record. */
export function runIdsIn(texts) {
  const ids = new Set()
  for (const t of texts) for (const m of String(t ?? '').matchAll(/runs\/(20\d\d-\d\d-\d\d-\d{4})/g)) ids.add(m[1])
  return [...ids].sort()
}

/** The allowed quotes of a video folder: normalised text -> quote. Missing or broken quotes.json is none. */
export function loadAllowed(root) {
  const f = join(root, 'quotes.json')
  if (!existsSync(f)) return new Map()
  try {
    const doc = JSON.parse(readFileSync(f, 'utf8'))
    return new Map((doc.quotes ?? []).filter((q) => q.allowed && q.text).map((q) => [norm(q.text), q]))
  } catch {
    return new Map()
  }
}

const QUOTED = /["“]([^"“”\r\n]+)["”]|(?<![\p{L}\p{N}])['‘](?=\S)([^\r\n]+?)['’](?![\p{L}\p{N}])/gu
const SPEECH_COLON = /\b(?:says?|said|reads?|writes?|wrote|repl(?:y|ies|ied)|responds?|responded|tells?|told|prints?|printed|announces?|announced|states?|stated)(?:\s+(?:me|us|this|that|the following|these words))*\s*:\s*(\S[^\r\n]*)/gi

/**
 * The text with every exact quote of a mined record sentence taken out, so the direct-speech check sees only what is left.
 * allowed: Map from norm(text). A quote is exact when the quoted words, with case and edge punctuation flattened, are one
 * mined sentence or a whole run of words cut from one (the quote of a part is fine, a changed word is not).
 */
export function withoutRecordQuotes(text, allowed) {
  if (!allowed?.size) return text
  const inRecord = (s) => {
    const n = norm(s)
    if (!n) return false
    if (allowed.has(n)) return true
    return n.split(' ').length >= 3 && [...allowed.keys()].some((k) => ` ${k} `.includes(` ${n} `))
  }
  return String(text)
    .replace(QUOTED, (m, a, b) => (inRecord(a ?? b) ? ' ' : m))
    .replace(/:\s+[.!?,;]+(?=\s|$)/g, ':')
    .replace(SPEECH_COLON, (m, rest) => (inRecord(rest) ? ' ' : m))
}
