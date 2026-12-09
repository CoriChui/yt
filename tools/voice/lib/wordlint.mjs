// The wording lint (docs/how-to/draft-the-voice.md, "What lint looks for"): two tells a fix pass leaves behind that a script can
// see. name-repeat: the same name twice in one sentence where the second could be "it" or "its" ("ChatGPT sends ChatGPT's
// infantry"). edit-talk: the voice talking about the edit ("we're slowing it down here"); a slow-motion shot may be on screen,
// but the voice talks about what happens, not about the video. game-code: an internal id the game or the bot uses ("you have no
// HTNK"), which a viewer can't read. Warnings only. Used by yt voice lint and, for its fix step, by the fact check (yt voice
// factcheck and yt voice live). metaIn is not a lint: it spots a model reply that holds a note to the reader instead of only the
// spoken words, and every pass that calls a model throws such a reply out.
import { readFileSync } from 'node:fs'

/** What the voice says about the edit. Regular expressions, case-insensitive, the same shape as a channel's speech.scripted. */
export const EDIT_TALK = [
  '\\bslow(?:ing|s|ed)? (?:it|this|things|that|everything) down\\b',
  '\\bslow[- ]?(?:motion|mo)\\b',
  '\\bspeed(?:ing|s)? (?:it|this|things|that) up\\b',
  '\\b(?:sped|speeding) up (?:here|the footage|the replay)\\b',
  '\\bfast[- ]forward(?:ing|ed)?\\b',
  '\\brewind(?:ing)?\\b',
  '\\b(?:we|i)(?:[\'’]ll| will| can)? cut (?:to|away|back|here|it|this)\\b',
  '\\bcut(?:ting)? to\\b',
  '\\bin the edit\\b',
  '\\bthe edit\\b',
  '\\b(?:zoom|zooming|zoomed) (?:in|out)\\b',
  '\\bfreeze[- ]frame\\b',
  '\\b(?:let[\'’]s|we[\'’]ll) (?:replay|rewatch|watch (?:that|it) again)\\b',
  '\\bhere we go\\b',
  '\\b(?:this|the) (?:footage|clip|video) (?:is|was|shows)\\b',
]

const editRes = EDIT_TALK.map((p) => new RegExp(p, 'gi'))

/** The edit talk a line has: [{ text, at }], in order, overlaps dropped. */
export function editTalkIn(text) {
  const t = String(text ?? '')
  const got = editRes.flatMap((re) => [...t.matchAll(re)].map((m) => ({ text: m[0], at: m.index })))
  got.sort((a, b) => a.at - b.at || b.text.length - a.text.length)
  let end = -1
  return got.filter((g) => {
    if (g.at < end) return false
    end = g.at + g.text.length
    return true
  })
}

// a word before the second mention that makes it a thing among many, not a name "it" could stand for ("two Rhinos", "the Grizzly")
const COUNTED = new Set(['a', 'an', 'the', 'another', 'other', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'some', 'more', 'few', 'many', 'every', 'each', 'no', 'its', 'his', 'her', 'their', 'that', 'this', 'these', 'those', 'last', 'first', 'second', 'next'])
const NOT_NAMES = new Set(['I', "I'm", "I've", "I'd", "I'll", 'OK', 'Okay'])

const plain = (n) => /^.[^A-Z\d]*$/.test(n)
const sentencesOf = (text) => String(text ?? '').replace(/[’‘]/g, "'").split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean)

/** The words of a sentence with their name stem: "ChatGPT's" -> { word, name: "ChatGPT", owns: true }. */
function wordsOf(s) {
  return s.split(/\s+/).map((raw) => {
    const word = raw.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '')
    const owns = /'s$/.test(word)
    const stem = owns ? word.slice(0, -2) : word
    const name = /^[A-Z][A-Za-z0-9]*$/.test(stem) && !NOT_NAMES.has(stem) && !NOT_NAMES.has(word) ? stem : null
    return { word, name, owns }
  })
}

/**
 * Names said twice in one sentence where the second could be "it" or "its": [{ name, text }]. A name is a capitalised word that
 * is not "I"; the second mention counts only when the sentence names no other bare name before it (then "it" would be unclear, as
 * in "ChatGPT skips Gemini's army and raids Gemini's economy") and no counting word stands before it ("two Rhinos").
 */
export function nameRepeats(text) {
  const out = []
  const sentences = sentencesOf(text)
  // names said inside a sentence: a capitalised first word is a name only when it is one of those, has a second capital or a
  // digit (ChatGPT, R2), or comes again in its sentence; "A", "Then", "When" are not
  const inner = new Set(sentences.flatMap((s) => wordsOf(s).slice(1).map((w) => w.name).filter(Boolean)))
  for (const s of sentences) {
    const ws = wordsOf(s)
    const lead = ws[0]
    if (lead?.name && !inner.has(lead.name) && plain(lead.name) && !ws.slice(1).some((w) => w.name === lead.name)) lead.name = null
    // a name is counted when a counting word stands before it, or before the name it follows ("the Construction Yard")
    for (let i = 0; i < ws.length; i++) {
      const before = ws[i - 1]
      ws[i].counted = !!ws[i].name && before !== undefined && (COUNTED.has(before.word.toLowerCase()) || /^\d/.test(before.word) || (!!before.name && before.counted))
    }
    const seen = new Map()
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i]
      if (!w.name || w.counted) continue
      const first = seen.get(w.name)
      if (first !== undefined) {
        const other = ws.slice(0, i).some((x) => x.name && x.name !== w.name && !x.counted)
        if (!other && !out.some((o) => o.name === w.name && o.text === s)) out.push({ name: w.name, text: s })
      }
      seen.set(w.name, i)
    }
  }
  return out
}

// A word list, when the system has one (macOS and most Linux do): a capitalised token that is a word ("WAIT") is not a code.
let dict
function knownWord(w) {
  if (dict === undefined) {
    dict = null
    for (const f of ['/usr/share/dict/words', '/usr/dict/words']) {
      try {
        dict = new Set(readFileSync(f, 'utf8').split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean))
        break
      } catch {}
    }
  }
  const l = w.toLowerCase()
  return !!dict && (dict.has(l) || (l.endsWith('s') && dict.has(l.slice(0, -1))))
}

/** Capitalised short words a viewer reads as words or knows: never a game code. */
export const CODE_ALLOW = ['AI', 'AIs', 'RTS', 'API', 'APIs', 'OK', 'GPT', 'USA', 'PC', 'TV', 'GPU', 'CPU', 'FPS', 'NES', 'SNES', 'GTA', 'RPG', 'MMO', 'LOL', 'OMG', 'WOW', 'YES', 'NO']

const CODE = /(?<![A-Za-z0-9'’-])([A-Z]{3,6})(s?)(?![A-Za-z0-9-])/g
const STOP = new Set(['a', 'an', 'the', 'its', 'their', 'his', 'her', 'my', 'our', 'your', 'this', 'that', 'these', 'those', 'first', 'second', 'last', 'enemy', 'one', 'two', 'three', 'another', 'some', 'of', 'and', 'or', 'with', 'to', 'for', 'in', 'on', 'at', 'is', 'are', 'was', 'lost', 'loses', 'sees', 'built', 'builds'])

// the plain name just before a code: up to three words, stopping at a small word or a comma ("a sentry gun" -> "sentry gun")
function nameBefore(text) {
  const t = text.replace(/^.*\b(?:is|are|was) (?:the|a|an) /i, '')
  const ws = t.trim().split(/\s+/)
  const out = []
  for (let i = ws.length - 1; i >= 0 && out.length < 3; i--) {
    const w = ws[i]
    if (/[,;:.!?"“”]$/.test(w) && out.length) break
    const bare = w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
    if (!bare || STOP.has(bare.toLowerCase()) || /^[A-Z]{3,6}$/.test(bare)) break
    out.unshift(bare)
    if (/^[,;:.!?"“”(]/.test(w)) break
  }
  return out.join(' ')
}

/**
 * What the code lint knows from a video's facts: { allow: Set of capitalised tokens the facts use as words, names: Map of code ->
 * its plain name }. texts: the facts' text (and the owner's must-say lines). A token counts as a word only where the facts say it
 * outside quotes and parentheses (a quoted reply or a "(NALASR)" holds the codes); "a sentry gun (NALASR)" and "(the Laser tower is
 * the sentry gun, NALASR)" name it. terms: the video's voice.terms; its names are allowed too.
 */
export function codeContext(texts = [], terms = []) {
  const allow = new Set(CODE_ALLOW)
  const names = new Map()
  for (const raw of texts) {
    const t = String(raw ?? '')
    const plainText = t.replace(/"[^"]*"|“[^”]*”/g, ' ').replace(/\([^()]*\)/g, ' ')
    for (const m of plainText.matchAll(CODE)) allow.add(m[1])
    for (const m of t.matchAll(/\(([^()]*)\)/g)) {
      const inner = m[1].trim()
      const code = inner.match(/(?:^|,\s*)([A-Z]{3,6})$/)?.[1]
      if (!code || names.has(code)) continue
      const name = inner === code ? nameBefore(t.slice(0, m.index)) : nameBefore(inner.slice(0, inner.length - code.length).replace(/,\s*$/, ''))
      if (name) names.set(code, name)
    }
  }
  for (const term of terms ?? []) for (const w of [term.say, ...(term.not ?? [])]) for (const m of String(w ?? '').matchAll(CODE)) allow.add(m[1])
  return { allow, names }
}

/** Game codes in a line: [{ code, text, name }], name the plain one the facts give or null. ctx: codeContext's. */
export function codesIn(text, ctx = codeContext()) {
  const out = []
  for (const m of String(text ?? '').matchAll(CODE)) {
    const [whole, code] = m
    if (ctx.allow.has(code) || ctx.allow.has(whole) || knownWord(code) || /(.)\1\1/.test(code)) continue
    if (!out.some((o) => o.code === code)) out.push({ code, text: whole, name: ctx.names.get(code) ?? null })
  }
  return out
}

/**
 * A model reply that is not only spoken words: a bracketed note ("[Note, not for voice-over: ...]"), a word count, talk about the
 * piece, the cap or the voice-over. Returns the words that give it away, or null.
 */
export function metaIn(text) {
  const t = String(text ?? '')
  const pats = [
    /\[[^\]]*\]?|\]/,
    /\{[^}]*\}?/,
    /\((?:note|n\.b\.|nb|edit|\d+ words?)[^)]*\)?/i,
    /\bvoice[- ]?over\b/i,
    /\b\d+[- ]words?\b(?! (?:of|to|from|in)\b)/i,
    /\bword (?:limit|cap|count)\b/i,
    /\b(?:this|the) (?:piece|line) (?:must|has to|can't|cannot|is \d+)\b/i,
    /^\s*(?:here(?:'s| is) (?:the|a|your) (?:shorter |fixed |new |rewritten )?(?:piece|line|version|text)|sure[,!]|certainly[,!])/i,
    /^\s*note:/im,
  ]
  for (const re of pats) {
    const m = t.match(re)
    if (m) return m[0].length > 80 ? `${m[0].slice(0, 77)}...` : m[0]
  }
  return null
}

/** The checks for one line: [{ id, text, detail }]. codes: codeContext's (the game-code lint), else the default allow list. */
export function wordFindings(text, { codes = codeContext() } = {}) {
  return [
    ...nameRepeats(text).map((r) => ({ id: 'name-repeat', text: r.text, detail: `"${r.name}" twice in one sentence; name it once, then say "it" or "its"` })),
    ...editTalkIn(text).map((e) => ({ id: 'edit-talk', text: e.text, detail: `"${e.text}" talks about the edit; say what happens in the game, not what the video does` })),
    ...codesIn(text, codes).map((c) => ({ id: 'game-code', text: c.text, detail: `"${c.code}" is a game code a viewer can't read; say the plain name${c.name ? `, "${c.name}"` : ''} ("you have no dogs", not "you have no ADOG")` })),
  ]
}
