// Apply recorded option waivers to the step's aggregate verdicts without rewriting the judge's work.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { groupOf, resolveId } from './bank.mjs'
import { judgmentStatus, splitStep } from './judgment.mjs'
import { stepOptions } from './options.mjs'
import { lineageOf, readWaivers, waiverOf } from './waivers.mjs'

const json = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

/**
 * rules/<step>.json has one verdict per rule, while rules/waivers.json names options. A recorded pick scopes that
 * verdict to the current option, even when the judgment still marks earlier picks as picked. Before a pick, every
 * kept option failing the rule needs its own waiver. Missing or stale judgments still block in stepCheck.
 */
export function effectiveVerdicts(bank, entries, { root, step: name, judgment, ...args }) {
  const { step } = splitStep(name)
  const waivers = readWaivers(root).filter((w) => w.step === step)
  if (!waivers.length) return entries
  const status = judgment ?? judgmentStatus({ root, step: name, ...args })
  const options = args.optionList ?? stepOptions(step, { root, ...args }) ?? []
  const hookPick = !args.set && step === 'hook' ? json(join(root, 'hook', 'pick.json'))?.id : null
  const packagingPick = !args.set && step === 'packaging' ? json(join(root, 'packaging', 'candidates.json'))?.pick : null
  return entries.map((e) => {
    const rule = resolveId(bank, e.id)
    if (e.verdict !== 'fail' || (rule && groupOf(bank, rule) !== 'creator')) return e
    let ids
    if (hookPick) ids = [hookPick]
    else if (packagingPick) {
      const parts = rule?.concept === 'titles' ? ['title'] : ['thumbnails', 'style-brand'].includes(rule?.concept) ? ['thumbnail'] : ['title', 'thumbnail']
      // An unpicked part must not be covered by the other part's waiver.
      ids = parts.flatMap((part) => packagingPick[part] ? [`${part}-${packagingPick[part]}`] : options.filter((o) => o.id.startsWith(`${part}-`)).map((o) => o.id))
    } else {
      const live = status.options.filter((o) => !status.dropped.has(o.id))
      const failing = live.filter((o) => status.byId.get(o.id)?.fails?.some((f) => f.id === e.id))
      ids = (failing.length ? failing : live).map((o) => o.id)
    }
    if (!ids.length || ids.some((id) => !options.some((o) => o.id === id))) return e
    const hits = ids.map((id) => waiverOf(waivers, step, lineageOf(options, id), e.id))
    if (hits.some((w) => !w)) return e
    const words = [...new Set(hits)].map((w) => `waived on ${w.at} by ${JSON.stringify(w.quote)} (given on ${w.option})`).join('; ')
    return { ...e, verdict: 'waived', why: `${e.why.replace(/[.\s]+$/, '')}; ${words}` }
  })
}
