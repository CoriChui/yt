// Warnings, never blocks: a done stage whose rules step has no rules/<step>.json, one written for other ids,
// or one with failed YouTuber rules (the strict group). Failed rules from our data are hints and give no warning.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RULES_DIR, loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { videoContext } from '../../rules/lib/context.mjs'
import { failGroups } from '../../rules/lib/summary.mjs'

/** One line per done stage that maps to a rules step (rules/steps.json flowStages) and has no current check file. */
export function rulesWarnings({ root, stages, rulesDir = RULES_DIR }) {
  try {
    if (!existsSync(rulesDir)) return []
    const bank = loadBank(rulesDir)
    const map = bank.steps?.flowStages ?? {}
    const ctx = videoContext(bank, [], { root })
    const out = []
    const seen = new Set()
    for (const s of stages) {
      const step = map[s.id]
      if (s.state !== 'done' || !step || seen.has(step)) continue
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
