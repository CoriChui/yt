// Warnings, never blocks: a done stage whose rules step has no rules/<step>.json, one written for other ids,
// or one with failed YouTuber rules (the strict group). Failed rules from our data are hints and give no warning.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RULES_DIR, loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { videoContext } from '../../rules/lib/context.mjs'
import { failGroups } from '../../rules/lib/summary.mjs'
import { stepCheck } from '../../rules/lib/step-check.mjs'

/** The stages that show the owner options, and the rules steps whose options they are: the judge scores them first. */
export const JUDGED = { hook: ['hook'], candidates: ['packaging'], style: ['style'], lines: ['script'], storyboard: ['storyboard'], sound: ['music', 'sfx'] }

const asList = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : [])

/** The rules steps a stage stands on: its flowStages entry in rules/steps.json and the steps whose options it shows. */
export function stageSteps(stageId, rulesDir = RULES_DIR) {
  let mapped = []
  try { mapped = asList(JSON.parse(readFileSync(join(rulesDir, 'steps.json'), 'utf8')).flowStages?.[stageId]) } catch { /* no bank: only the judged steps */ }
  return [...new Set([...mapped, ...asList(JUDGED[stageId])])]
}

/**
 * Why a stage can't be accepted yet (yt flow end of a done stage, yt flow accept): its rules check is missing, stale or has a
 * YouTuber fail without the owner's waiver, or its options are not judged as they are now. [] when nothing stands in the way.
 */
export function stageBlockers({ root, config, stageId, rulesDir = RULES_DIR, foundationRoot }) {
  return stageSteps(stageId, rulesDir).flatMap((step) => stepCheck({ root, config, step, rulesDir, foundationRoot }).problems)
}

/** One line per done stage that maps to a rules step (rules/steps.json flowStages) and has no current check file. */
export function rulesWarnings({ root, stages, rulesDir = RULES_DIR }) {
  try {
    if (!existsSync(rulesDir)) return []
    const bank = loadBank(rulesDir)
    const map = bank.steps?.flowStages ?? {}
    const ctx = videoContext(bank, [], { root })
    const out = []
    const seen = new Set()
    for (const s of stages) for (const step of asList(map[s.id])) {
      if (s.state !== 'done' || seen.has(step)) continue
      seen.add(step)
      const wanted = checklist(bank, step, ctx).lines.map((l) => l.split(' ')[0])
      if (!wanted.length) continue
      const file = join(root, 'rules', `${step}.json`)
      if (!existsSync(file)) {
        out.push(`rules check missing for ${step}: run yt rules checklist ${step}`)
        continue
      }
      let entries = []
      try { entries = JSON.parse(readFileSync(file, 'utf8')) } catch { /* unreadable counts as all changed */ }
      if (!Array.isArray(entries)) entries = []
      const have = entries.map((e) => e?.id)
      const changed = wanted.filter((id) => !have.includes(id)).length + have.filter((id) => !wanted.includes(id)).length
      if (changed) out.push(`rules check is stale for ${step} (${changed} ids changed): run yt rules checklist ${step}`)
      const failed = failGroups(bank, entries.filter((e) => e?.id)).creator.failed
      if (failed.length) out.push(`${failed.length} YouTuber rules failed for ${step} (${failed.map((f) => f.id).join(', ')}): fix them or get the owner's waiver, yt rules summary ${step}`)
    }
    return out
  } catch {
    return []
  }
}
