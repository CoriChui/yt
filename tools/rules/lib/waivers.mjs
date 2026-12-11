// The owner's waivers of a strict YouTuber rule, kept per option and carried to the options made from it.
// rules/waivers.json: { waivers: [{ step, option, rule, quote, at }] }. A waiver given on an option holds for that option
// and for every option whose derivedFrom chain reaches it (a re-rolled title or thumbnail), so the owner is not asked again.
// It does not look at what changed in the new option: the judgment prints where the waiver came from, and the owner can
// withdraw it (yt rules waivers --remove).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const waiversFile = (root) => join(root, 'rules', 'waivers.json')

/** The waivers on file; [] when the file is missing or broken. */
export function readWaivers(root) {
  try {
    const doc = JSON.parse(readFileSync(waiversFile(root), 'utf8'))
    return (Array.isArray(doc?.waivers) ? doc.waivers : []).filter((w) => w && w.step && w.option && w.rule && w.quote)
  } catch {
    return []
  }
}

/** The option id, then the ids it was derived from, nearest first. options: [{ id, derivedFrom? }]. Safe against loops. */
export function lineageOf(options, id) {
  const by = new Map((options ?? []).map((o) => [o.id, o]))
  const out = [id]
  for (let cur = by.get(id)?.derivedFrom; cur && !out.includes(cur); cur = by.get(cur)?.derivedFrom) out.push(cur)
  return out
}

/** The waiver of rule for any option in the lineage (nearest first), or null. */
export function waiverOf(waivers, step, lineage, rule) {
  for (const id of lineage) {
    const w = waivers.find((x) => x.step === step && x.option === id && x.rule === rule)
    if (w) return w
  }
  return null
}

/** Records a waiver. quote is the owner's words and is required. A second waiver of the same rule on the same option replaces the first. */
export function addWaiver(root, { step, option, rule, quote, now = new Date() }) {
  const q = String(quote ?? '').trim()
  if (!q) throw new Error('a waiver holds the owner\'s words: give --quote "<what they said>"')
  const all = readWaivers(root).filter((w) => !(w.step === step && w.option === option && w.rule === rule))
  const w = { step, option, rule, quote: q, at: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }
  const file = waiversFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ waivers: [...all, w] }, null, 2) + '\n')
  return w
}

/** Takes a waiver back. Returns true when there was one. */
export function removeWaiver(root, { step, option, rule }) {
  const all = readWaivers(root)
  const keep = all.filter((w) => !(w.step === step && w.option === option && w.rule === rule))
  if (keep.length === all.length) return false
  if (existsSync(waiversFile(root))) writeFileSync(waiversFile(root), JSON.stringify({ waivers: keep }, null, 2) + '\n')
  return true
}
