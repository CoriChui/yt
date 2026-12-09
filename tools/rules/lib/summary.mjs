// The fail summary of one step's rules check, split into the two groups: YouTuber rules (strict) and our data (hints).
import { GROUPS, originOf, resolveId } from './bank.mjs'

/**
 * Groups the entries of a rules/<step>.json by origin. An id the bank no longer has counts as a YouTuber rule.
 * Returns { creator: { failed, waived, total }, study: { failed, waived, total } }, each list holding { id, short, why, at }.
 */
export function failGroups(bank, entries) {
  const out = { creator: { failed: [], waived: [], total: 0 }, study: { failed: [], waived: [], total: 0 } }
  for (const e of entries) {
    const p = resolveId(bank, e.id)
    const g = out[p ? originOf(p) : 'creator']
    g.total++
    const item = { id: e.id, short: p?.short ?? '(not in the bank)', why: e.why, at: e.at }
    if (e.verdict === 'fail') g.failed.push(item)
    else if (e.verdict === 'waived') g.waived.push(item)
  }
  return out
}

const itemLine = (i) => `- ${i.id}${i.at ? ` at ${i.at}` : ''}: ${i.why.replace(/[.\s]+$/, '')} (rule: ${i.short.replace(/[.\s]+$/, '')})`

/** The summary text the owner reads at the end of a step: what failed, in two groups. */
export function failSummary(bank, step, entries) {
  const g = failGroups(bank, entries)
  const count = (o) => `${GROUPS[o].title} ${g[o].failed.length} failed of ${g[o].total}`
  const out = [`${step} rules: ${count('creator')}; ${count('study')}`]
  for (const o of ['creator', 'study']) {
    if (!g[o].total) continue
    out.push(`${GROUPS[o].title} failed (${GROUPS[o].rule}):`)
    out.push(...(g[o].failed.length ? g[o].failed.map(itemLine) : ['- none']))
    if (g[o].waived.length) out.push(`${GROUPS[o].title} waived by the owner:`, ...g[o].waived.map(itemLine))
  }
  return out.join('\n')
}
