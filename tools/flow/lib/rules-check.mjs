// Warnings, never blocks: a done stage whose rules step has no rules/<step>.json, or one written for other ids.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RULES_DIR, loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { videoContext } from '../../rules/lib/context.mjs'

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
      let have = []
      try { have = JSON.parse(readFileSync(file, 'utf8')).map((e) => e.id) } catch { /* unreadable counts as all changed */ }
      const changed = wanted.filter((id) => !have.includes(id)).length + have.filter((id) => !wanted.includes(id)).length
      if (changed) out.push(`rules check is stale for ${step} (${changed} ids changed): run yt rules checklist ${step}`)
    }
    return out
  } catch {
    return []
  }
}
