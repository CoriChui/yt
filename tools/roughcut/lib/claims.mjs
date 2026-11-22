// The claim manifest: every fact a voice line states points at its source once, so no fact check has to
// be redone each round. The file is { beat label: [claim] } (schema/voice-claims.schema.json). A claim
// covers a part of the line (`says`), is observed or derived, and cites a moment (yt moments), a file with
// a quote, or a timestamp. checkClaims is a pure function: the caller reads the files and moments.
// An error is a contradiction: the source says something other than the line. A line with a number or a
// name and no claim is a warning. Times are the machine's local zone.
import { numberAllowRes, numbersIn, withoutAllowed } from './story.mjs'
import { namesIn } from './picture.mjs'

const CLOCK = /\b\d{2}:\d{2}(?::\d{2})?\b/g
const DURATION = /\b\d:\d{2}\b/g
const DEFAULT_TOL = { minuteSec: 60, secondSec: 2 }
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
const pad = (n) => String(n).padStart(2, '0')

/** The local clock of an instant (ms), as HH:MM:SS. */
export const localTime = (ms) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** An instant (ms) from "YYYY-MM-DD HH:MM[:SS]" (local zone) or an ISO time with a zone; null if it is neither. */
export function parseStamp(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?$/.exec(String(s).trim())
  if (!m) return null
  const t = m[7] ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}${m[7]}`) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime()
  return Number.isFinite(t) ? t : null
}

/** Is the clock ("22:18" or "22:18:29") within tol seconds of the instant's local clock? */
function clockMatches(clock, ms, tol) {
  const [h, mi, s] = clock.split(':').map(Number)
  const day = new Date(ms)
  for (const shift of [-1, 0, 1]) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift, h, mi, s ?? 0).getTime()
    if (Math.abs(at - ms) / 1000 <= (s === undefined ? tol.minuteSec : tol.secondSec)) return true
  }
  return false
}

// First person. The voice says "I" for the owner only, so each I, my or me outside a quote needs a claim
// over those words whose source is an owner event: a typed prompt or an OBS marker (moment kinds below),
// the owner's words in the voice-changes file, or a claim the owner approved with their words.
// Quoted text is on-screen text or someone's typed words and is left out.
const OWNER_KINDS = new Set(['prompt', 'marker', 'hand-marker'])
const FIRST_PERSON = /(?<![\p{L}\p{N}'’-])(?:I(?:['’](?:m|ve|d|ll))?|[Mm]y|[Mm]e|[Mm]ine|[Mm]yself)(?![\p{L}\p{N}-])/gu
const QUOTED = /"[^"]*"|“[^”]*”/g
const blank = (s) => ' '.repeat(s.length)

/** [{ at, word }] first-person words of a line outside quotes. */
export function firstPersonIn(line) {
  const text = String(line).replace(QUOTED, blank)
  return [...text.matchAll(FIRST_PERSON)].map((m) => ({ at: m.index, word: m[0] }))
}

const stripClocks = (s) => String(s).replace(CLOCK, ' ').replace(DURATION, ' ')
const sourcesOf = (c) => (c.source == null ? [] : [].concat(c.source))

/** Does a claim rest on the owner? { owner } or { reason } (why a source is not an owner event). */
function ownerEvent(c, srcs, byId, readFile, config) {
  if (c.approved && String(c.words ?? '').trim()) return { owner: true }
  const changes = String(config.voice?.changes ?? 'voice-changes.json')
  const reasons = []
  for (const s of srcs) {
    if (s.moment) {
      const m = byId.get(s.moment)
      if (m && OWNER_KINDS.has(m.kind)) return { owner: true }
      if (m) reasons.push(`${s.moment} is a ${m.kind} moment from ${m.side}, not an owner event`)
    } else if (s.file) {
      const same = s.file.replace(/^\.\//, '') === changes.replace(/^\.\//, '')
      if (!same) reasons.push(`${s.file} is not an owner event (only the owner's words in ${changes} are)`)
      else if (s.quote) {
        let list = []
        try {
          list = JSON.parse(readFile(s.file) ?? '[]')
        } catch { /* an unreadable file has no words */ }
        if ((Array.isArray(list) ? list : []).some((e) => norm(e?.words).includes(norm(s.quote)))) return { owner: true }
        reasons.push(`the quote is not in the owner's words in ${s.file}`)
      } else reasons.push(`a source in ${s.file} needs a quote of the owner's words`)
    } else reasons.push('a timestamp is not an owner event')
  }
  return { reason: reasons[0] }
}

/** Errors for the I, my and me of one line that no owner-sourced claim covers. */
function firstPersonErrors(label, voice, ownerClaims, notOwner) {
  if (!firstPersonIn(voice).length) return []
  const text = String(voice).replace(/\s+/g, ' ')
  const lower = text.toLowerCase()
  const ranges = ownerClaims.flatMap((c) => {
    const s = norm(c.says)
    const at = lower.length === text.length ? lower.indexOf(s) : -1
    return at < 0 ? [] : [[at, at + s.length]]
  })
  // hits are found in the whitespace-collapsed line so they share positions with the claims
  const open = firstPersonIn(text).filter((h) => !ranges.some(([a, b]) => h.at >= a && h.at < b))
  if (!open.length) return []
  const words = [...new Set(open.map((h) => `"${h.word}"`))].join(', ')
  return [`${label}: first person ${words} with no owner event as its source (a typed prompt, an OBS marker, or the owner's words in voice-changes). "I" in the voice is for the owner only.${notOwner.length ? ` ${notOwner[0]}` : ''}`]
}

/**
 * lines: { beat label: voice line }. claims: the manifest. moments: the moments.json list, or null when
 * there is none. readFile(path): the text of a cited file, or null when it does not exist.
 * Returns { errors, warnings }, plain lines. draft (yt build --draft): an "I" with no owner event is a warning marked
 * "draft:", since the owner has not recorded or approved the lines yet; every other claim error stays an error.
 */
export function checkClaims({ lines, claims, moments, readFile, config = {}, draft = false }) {
  const errors = []
  const warnings = []
  const tol = { ...DEFAULT_TOL, ...(config.voice?.claimTol ?? {}) }
  const byId = new Map((moments ?? []).map((m) => [m.id, m]))
  const allowRes = numberAllowRes(config.story?.numberAllow)
  let warnedNoMoments = false
  const ownerBy = {}
  const notOwnerBy = {}

  for (const [label, list] of Object.entries(claims ?? {})) {
    if (!(label in lines)) {
      errors.push(`${label}: no voice line for this beat, but the claim file has claims for it`)
      continue
    }
    const line = norm(lines[label])
    const ownerClaims = (ownerBy[label] = [])
    const notOwner = (notOwnerBy[label] = [])
    list.forEach((c, i) => {
      const at = `${label}: claim ${i + 1} ("${String(c.says).slice(0, 40)}")`
      if (!line.includes(norm(c.says))) errors.push(`${at}: "says" is not in the line`)
      const srcs = sourcesOf(c)
      if (!srcs.length) return errors.push(`${at}: no source`)
      if (c.basis === 'derived' && !String(c.how ?? '').trim()) errors.push(`${at}: a derived claim says how it was worked out ("how")`)

      let broken = false
      let unchecked = false
      const instants = []
      const texts = []
      const bad = (msg) => {
        errors.push(`${at}: ${msg}`)
        broken = true
      }
      for (const s of srcs) {
        if (!s.moment && !s.file && !s.at) {
          bad('a source needs a moment, a file or a timestamp')
          continue
        }
        if (s.moment) {
          if (!moments) {
            if (!warnedNoMoments) warnings.push('no moments.json: cited moment ids are not checked (run yt moments)')
            warnedNoMoments = true
            unchecked = true
          } else if (!byId.has(s.moment)) bad(`${s.moment} is not in moments.json`)
          else {
            const m = byId.get(s.moment)
            if (s.kind && m.kind !== s.kind) bad(`${s.moment} kind is "${m.kind}", not "${s.kind}"`)
            if (s.side && m.side !== s.side) bad(`${s.moment} side is "${m.side}", not "${s.side}"`)
            instants.push({ ms: Date.parse(m.at), name: s.moment })
            texts.push(m.text ?? '')
          }
        }
        if (s.file) {
          const body = readFile(s.file)
          if (body == null) bad(`${s.file} does not exist`)
          else if (s.quote && !norm(body).includes(norm(s.quote))) bad(`the quote is not in ${s.file}`)
          else texts.push(s.quote ?? body)
        }
        if (s.at) {
          const ms = parseStamp(s.at)
          if (ms == null) bad(`"${s.at}" is not a timestamp (use YYYY-MM-DD HH:MM:SS, local time)`)
          else instants.push({ ms, name: s.at })
        }
      }
      if (!broken && !unchecked) {
        const why = ownerEvent(c, srcs, byId, readFile, config)
        if (why.owner) ownerClaims.push(c)
        else if (why.reason) notOwner.push(`${at}: ${why.reason}`)
      } else if (unchecked && !broken) ownerClaims.push(c)
      if (broken || unchecked || c.basis === 'derived') return

      const text = texts.join(' ')
      const hay = norm(text)
      for (const clock of c.says.match(CLOCK) ?? []) {
        if (instants.length) {
          if (!instants.some((x) => clockMatches(clock, x.ms, tol))) {
            errors.push(`${at}: says ${clock} but ${instants.map((x) => `${x.name} is at ${localTime(x.ms)}`).join(', ')} (local time)`)
          }
        } else if (!text.includes(clock)) errors.push(`${at}: says ${clock} but ${clock} is not in the cited text`)
      }
      const cited = new Set(numbersIn(text, { codes: true }))
      for (const n of new Set(numbersIn(stripClocks(c.says)))) {
        if (!texts.length) errors.push(`${at}: says ${n} but the source has no text, so there is nothing to match it`)
        else if (!cited.has(n)) errors.push(`${at}: says ${n} but ${n} is not in the cited text`)
      }
      for (const name of namesIn(c.says, config.picture?.ignoreWords)) {
        if (!hay.includes(name.toLowerCase())) errors.push(`${at}: names ${name} but it is not in the cited text`)
      }
      if (!texts.length && !instants.length) errors.push(`${at}: nothing to match`)
    })
    list.forEach((c, i) => {
      if (c.basis === 'derived' && !c.approved) {
        warnings.push(`${label}: claim ${i + 1}: derived claim "${String(c.says).slice(0, 40)}" is not approved by the owner (set approved and words)`)
      }
    })
  }

  for (const [label, voice] of Object.entries(lines)) {
    const fp = firstPersonErrors(label, voice, ownerBy[label] ?? [], notOwnerBy[label] ?? [])
    if (draft) warnings.push(...fp.map((e) => `draft: ${e}`))
    else errors.push(...fp)
  }

  // numbers and names in a line that no claim covers
  for (const [label, voice] of Object.entries(lines)) {
    const says = (claims?.[label] ?? []).map((c) => c.says)
    const saidNumbers = new Set(says.flatMap((s) => numbersIn(stripClocks(s))))
    const saidText = norm(says.join(' '))
    const clocks = (String(voice).match(CLOCK) ?? []).filter((k) => !says.some((s) => s.includes(k)))
    const numbers = [...new Set(numbersIn(stripClocks(withoutAllowed(voice, allowRes))))].filter((n) => !saidNumbers.has(n))
    const names = namesIn(voice, config.picture?.ignoreWords).filter((n) => !saidText.includes(n.toLowerCase()))
    const missing = [...clocks, ...numbers, ...names]
    if (missing.length) warnings.push(`${label}: said with no claim: ${missing.join(', ')} (add a claim with its source to the claim file)`)
  }
  return { errors, warnings }
}
