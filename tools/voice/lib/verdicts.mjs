// The owner's verdicts on voice lines (owner, 2026-12-15): gold lines they liked, reject lines they did not, per video and per
// channel. unclear and untrue are hard rejects (the line never comes back); flat and funny are one vote each. The writer gets the
// verdicts as examples, the auto panel scores against them. No model and no disk here but readVerdicts/addVerdict.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const KINDS = ['like', 'reject']
export const HARD = ['unclear', 'untrue']
export const VOTE = ['flat', 'funny']
const CUES = [
  ['unclear', /\b(?:don'?t get it|do not get it|unclear|confusing|what kind of line|can'?t follow|doesn'?t make sense)\b/i],
  ['untrue', /\b(?:untrue|not true|wrong|never happened|made up|invented|didn'?t happen)\b/i],
  ['flat', /\b(?:flat|boring|dull|dry|lifeless)\b/i],
  ['funny', /\b(?:funny|made me laugh|love(?:d)? (?:it|this|that)|great line|like(?:d)? (?:it|this|that))\b/i],
]

/**
 * What a verdict is worth (owner, 2026-12-15: "unclear/untrue = hard reject, flat/funny = one vote"). A hard reject is never a vote:
 * the line is dropped before the judges. A like, a flat reject and a funny like are one vote each. An "other" reject has no weight.
 */
export const WEIGHT = { hard: 'never', like: 1, flat: 1, funny: 1, other: 0 }
export const weightOf = (e) => (e.hard ? 0 : e.kind === 'like' ? WEIGHT.like : (WEIGHT[e.type] ?? 0))

export const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `

/** The type of a verdict from the owner's words: unclear, untrue, flat, funny or other. A reject with no cue is other. */
export function typeOf(words, kind) {
  for (const [t, re] of CUES) if (re.test(String(words ?? ''))) return kind === 'like' && HARD.includes(t) ? 'other' : t
  return 'other'
}

/** One verdict entry. Throws on a kind that is not like or reject, or on empty text. */
export function entryOf({ text, kind, words = '', beat = null, source = 'owner', scope = 'video', at = new Date().toISOString(), type: forced = null }) {
  if (!KINDS.includes(kind)) throw new Error(`a verdict is like or reject, not "${kind}"`)
  const line = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!line) throw new Error('no line to give a verdict on')
  const type = forced && [...HARD, ...VOTE, 'other'].includes(forced) && !(kind === 'like' && HARD.includes(forced)) ? forced : typeOf(words, kind)
  return { at, kind, type, hard: kind === 'reject' && HARD.includes(type), vote: VOTE.includes(type), beat, text: line, words: String(words), source, scope }
}

/** Entries from a file (video first, then channel); missing files give none. */
export function readVerdicts(...files) {
  const out = []
  for (const f of files) {
    if (!f || !existsSync(f)) continue
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'))
      for (const e of j.entries ?? []) out.push(e)
    } catch { /* a broken file is skipped; yt doctor owns it */ }
  }
  return out
}

/** Appends an entry (same line and kind twice is kept once, the later words win). */
export function addVerdict(file, entry) {
  const cur = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, entries: [] }
  cur.entries = cur.entries.filter((e) => !(norm(e.text) === norm(entry.text) && e.kind === entry.kind))
  cur.entries.push(entry)
  mkdirSync(dirname(file), { recursive: true })
  const part = `${file}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(cur, null, 2)}\n`)
  renameSync(part, file)
  return cur
}

const words = (t) => new Set(norm(t).split(' ').filter((w) => w.length > 2))
/** How alike two lines are, 0 to 1 (shared words over the shorter line). */
export function likeness(a, b) {
  const x = words(a)
  const y = words(b)
  if (!x.size || !y.size) return 0
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n / Math.min(x.size, y.size)
}

/** The hard rejects a text matches (same line, or 90% of its words): [] when it is fine. */
export const hardHits = (text, entries) => entries.filter((e) => e.hard && likeness(text, e.text) >= 0.9)

/** Net votes for a text: +weight per liked line it is near, -weight per flat reject it is near (weightOf). Near is 80% of the words. */
export function votesFor(text, entries) {
  let v = 0
  for (const e of entries) {
    if (e.hard || likeness(text, e.text) < 0.8) continue
    v += (e.kind === 'like' ? 1 : -1) * weightOf(e)
  }
  return v
}

/** The text the writer gets: gold lines to be like, reject lines to stay away from. Empty when there are none. */
export function examplesText(entries, { max = 6 } = {}) {
  const gold = entries.filter((e) => e.kind === 'like').slice(-max)
  const bad = entries.filter((e) => e.kind === 'reject').slice(-max)
  if (!gold.length && !bad.length) return ''
  return `${gold.length ? `Lines the owner liked (this is the bar, never copy them):\n${gold.map((e) => `- "${e.text}"${e.words ? ` (owner: ${e.words})` : ''}`).join('\n')}\n` : ''}${bad.length ? `Lines the owner rejected (never write anything like them):\n${bad.map((e) => `- "${e.text}" (${e.type}${e.words ? `, owner: ${e.words}` : ''})`).join('\n')}\n` : ''}`
}

/** The same for a judge: what to score down and what to score up. */
export const panelText = (entries) => (entries.length ? `The owner's own verdicts. A candidate close to a rejected line fails; a candidate that matches the feel of a liked line scores higher.\n${examplesText(entries)}` : '')

/**
 * Verdicts out of a scratchpad: a line that quotes a voice line and holds the owner's words with a cue (unclear, flat, funny...).
 * Only the quoted line and the cue; a line with no quote is not a verdict. Returns entries with source 'scratchpad'.
 */
export function seedFromScratchpad(text, { at = new Date().toISOString() } = {}) {
  const out = []
  for (const row of String(text ?? '').split('\n')) {
    if (!/owner/i.test(row)) continue
    const q = row.match(/"([^"]{12,200})"/g)
    if (!q || q.length < 1) continue
    const cue = CUES.find(([, re]) => re.test(row))
    if (!cue) continue
    const kind = ['unclear', 'untrue', 'flat'].includes(cue[0]) ? 'reject' : 'like'
    // the owner's own words are the last quote; the line is the first
    const line = q[0].slice(1, -1)
    const said = q.length > 1 ? q.at(-1).slice(1, -1) : ''
    out.push(entryOf({ text: line, kind, words: said || row.trim().slice(0, 160), source: 'scratchpad', at }))
  }
  return out
}
