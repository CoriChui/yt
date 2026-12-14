// The name check of the clarity rule (VS58, docs/how-to/draft-the-voice.md "Clear at once"): a name a line says before the
// picture or an earlier line has set it up is a name a first-time viewer has not heard. Warns only; the owner decides.
import { CODE_ALLOW } from './wordlint.mjs'

const ALLOW = new Set([...CODE_ALLOW, 'I', "I'm", "I've", "I'd", "I'll", 'Okay', 'Look', 'Well', 'Honestly', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((w) => w.toLowerCase()))

const sentencesOf = (t) => String(t ?? '').replace(/[’‘]/g, "'").split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean)

/** The names a line says: capitalised words that do not open a sentence, "'s" dropped, in order, once each. */
export function namesIn(text) {
  const out = []
  for (const s of sentencesOf(text)) {
    s.split(/\s+/).slice(1).forEach((raw) => {
      const w = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').replace(/'s$/, '')
      if (/^[A-Z][A-Za-z0-9]*$/.test(w) && !ALLOW.has(w.toLowerCase()) && !out.includes(w)) out.push(w)
    })
  }
  return out
}

const has = (hay, name) => new RegExp(`(^|[^A-Za-z0-9])${name}(?=$|[^A-Za-z0-9])`, 'i').test(hay)

/**
 * Names a line says that nothing set up: [{ label, id, name }]. lines: [{ label, id, text, context }] in cut order; context is what
 * the beat's picture, notes and facts say. A name is set up when an earlier line said it or the line's own context holds it;
 * known (voice.terms names, the video's and channel's own) never counts. A name is reported once, on the first line that says it.
 */
export function unintroducedNames(lines, { known = [] } = {}) {
  const set = new Set(known.map((k) => String(k).toLowerCase()))
  const said = new Set()
  const out = []
  for (const l of lines) {
    const ctx = String(l.context ?? '')
    for (const name of namesIn(l.text)) {
      const k = name.toLowerCase()
      if (said.has(k)) continue
      said.add(k)
      if (!set.has(k) && !has(ctx, name)) out.push({ label: l.label, id: l.id, name })
    }
  }
  return out
}

export const unintroducedDetail = (name) => `"${name}" is a name no earlier line or the picture sets up; a first-time viewer has not heard it, so say what it is or introduce it first`
