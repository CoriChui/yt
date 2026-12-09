// The fail summary of one step's rules check, split into the three groups: YouTuber rules (strict), YouTuber notes
// (a fail is a note) and our data (hints).
import { GROUPS, groupOf, resolveId } from './bank.mjs'

const ORDER = ['creator', 'notes', 'study']

/**
 * Groups the entries of a rules/<step>.json by group (bank.mjs groupOf). An id the bank no longer has counts as a strict
 * YouTuber rule. Returns { creator, notes, study }, each { failed, waived, total } with lists of { id, short, why, at }.
 */
export function failGroups(bank, entries) {
  const out = Object.fromEntries(ORDER.map((o) => [o, { failed: [], waived: [], total: 0 }]))
  for (const e of entries) {
    const p = resolveId(bank, e.id)
    const g = out[p ? groupOf(bank, p) : 'creator']
    g.total++
    const item = { id: e.id, short: p?.short ?? '(not in the bank)', why: e.why, at: e.at }
    if (e.verdict === 'fail') g.failed.push(item)
    else if (e.verdict === 'waived') g.waived.push(item)
  }
  return out
}

const itemLine = (i) => `- ${i.id}${i.at ? ` at ${i.at}` : ''}: ${i.why.replace(/[.\s]+$/, '')} (rule: ${i.short.replace(/[.\s]+$/, '')})`

/** The summary text the owner reads at the end of a step: what failed, in three groups. An empty group is left out. */
export function failSummary(bank, step, entries) {
  const g = failGroups(bank, entries)
  const count = (o) => `${GROUPS[o].title} ${g[o].failed.length} failed of ${g[o].total}`
  const out = [`${step} rules: ${ORDER.filter((o) => o !== 'notes' || g.notes.total).map(count).join('; ')}`]
  for (const o of ORDER) {
    if (!g[o].total) continue
    out.push(`${GROUPS[o].title} failed (${GROUPS[o].rule}):`)
    out.push(...(g[o].failed.length ? g[o].failed.map(itemLine) : ['- none']))
    if (g[o].waived.length) out.push(`${GROUPS[o].title} waived by the owner:`, ...g[o].waived.map(itemLine))
  }
  return out.join('\n')
}
