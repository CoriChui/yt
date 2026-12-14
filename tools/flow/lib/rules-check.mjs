// Warnings, never blocks: a done stage whose rules step has no rules/<step>.json, one written for other ids,
// or one with failed YouTuber rules (the strict group). Failed rules from our data are hints and give no warning.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RULES_DIR, loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { videoContext } from '../../rules/lib/context.mjs'
import { failGroups } from '../../rules/lib/summary.mjs'
import { stepCheck } from '../../rules/lib/step-check.mjs'
import { splitStep } from '../../rules/lib/judgment.mjs'
import { effectiveVerdicts } from '../../rules/lib/verdicts.mjs'
import { settledBefore } from './legacy.mjs'
import { isFinal, stepsCodexProblems } from '../../codex/lib/provenance.mjs'

/** The stages that show the owner options, and the rules steps whose options they are: the judge scores them first. */
/** The thumbnail and the title are one packaging step, judged in one file; each stage stands on its own part of it. */
export const JUDGED = { hook: ['hook'], thumbnail: ['packaging:thumbnail'], title: ['packaging:title'], style: ['style'], lines: ['script'], storyboard: ['storyboard'], sound: ['music', 'sfx'] }

const asList = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : [])

/** The rules steps a stage stands on: its flowStages entry in rules/steps.json and the steps whose options it shows. */
export function stageSteps(stageId, rulesDir = RULES_DIR) {
  let mapped = []
  try { mapped = asList(JSON.parse(readFileSync(join(rulesDir, 'steps.json'), 'utf8')).flowStages?.[stageId]) } catch { /* no bank: only the judged steps */ }
  // a judged part ("packaging:thumbnail") stands in for its whole step, so the other part's options don't hold this stage
  const judged = asList(JUDGED[stageId])
  return [...new Set([...mapped.filter((s) => !judged.some((j) => j !== s && splitStep(j).step === s)), ...judged])]
}

/**
 * Why a stage can't be accepted yet (yt flow end of a done stage, yt flow accept): its rules check is missing, stale or has a
 * YouTuber fail without the owner's waiver, or its options are not judged as they are now. [] when nothing stands in the way.
 */
export function stageBlockers({ root, config, stageId, rulesDir = RULES_DIR, foundationRoot, final = isFinal() }) {
  return [...stageSteps(stageId, rulesDir).flatMap((step) => stepCheck({ root, config, step, rulesDir, foundationRoot }).problems), ...codexStage({ root, config, stageId, rulesDir, final }).stop]
}

/**
 * { warn, stop } for the Codex stamp of the judge, critic or beat-check file a stage stands on. A file with no stamp warns;
 * it stops only when the role says codex in `yt models` and this is a final (YT_FINAL=1, or yt build --final).
 */
export function codexStage({ root, config, stageId, rulesDir = RULES_DIR, final = isFinal() }) {
  const steps = stageSteps(stageId, rulesDir).map((s) => splitStep(s).step)
  if (stageId === 'data' || stageId === 'build') steps.push(stageId)
  return stepsCodexProblems({ root, config, steps, final })
}

/** Who writes rules/<step>.json for a step: the agent named in a reopened stage's how. */
const WRITER = {
  idea: 'the yt:judge agent for the idea step', hook: 'the yt:judge agent for the hook step', packaging: 'the yt:judge agent for the packaging step',
  style: 'the yt:judge agent for the style step', script: 'the yt:judge agent for the script step', storyboard: 'the yt:judge agent for the storyboard step',
  music: 'the yt:judge agent for the music step', sfx: 'the yt:judge agent for the sfx step', scenario: 'the yt:scenario-checker agent (task check)',
  build: 'the yt:critic agent', 'after-publish': 'the yt:analyst agent', shorts: 'the yt:judge agent for the shorts step',
}

/**
 * A done stage whose rules work does not stand is reopened: stale, by an agent, with the first blocker as why. Its rules
 * check is missing, written for other ids (the bank changed), or has a YouTuber fail without the owner's waiver, or its
 * options are not judged as they are now. So a stage finished before a rule or the judge existed comes back on its own.
 * A stage settled before the flow was switched on is left alone (an exported video is not reworked).
 */
export function reopenUnruled(stage, { root, config, rulesDir = RULES_DIR, foundationRoot, baseline = null }) {
  if (stage.state !== 'done' || stage.broken || settledBefore(stage, baseline)) return stage
  const steps = stageSteps(stage.id, rulesDir)
  if (!steps.length) return stage
  for (const name of steps) {
    const problems = stepCheck({ root, config, step: name, rulesDir, foundationRoot }).problems
    if (!problems.length) continue
    const step = splitStep(name).step
    const fails = problems[0].includes('YouTuber rules failed') || problems[0].includes('waived for')
    const how = fails ? `fix the failed rules or get the owner's waiver in their words (yt rules summary ${step})` : `${WRITER[step] ?? `the agent for the ${step} step`} writes rules/${step}.json (yt rules checklist ${step})${problems[0].includes('not judged') || problems[0].includes('after judging') ? `, scores the options and stamps them (yt rules judgment ${step} --stamp)` : ''}`
    return { ...stage, state: 'stale', by: fails ? 'owner' : 'agent', why: problems[0].replace(/: (run yt rules checklist|the yt:judge agent) .*$/, ''), how, evidence: true, reopened: step }
  }
  return stage
}

/** One line per done stage that maps to a rules step (rules/steps.json flowStages) and has no current check file. */
export function rulesWarnings({ root, config, stages, rulesDir = RULES_DIR }) {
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
      const effective = effectiveVerdicts(bank, entries.filter((e) => e?.id), { root, config, step, rulesDir })
      const failed = failGroups(bank, effective).creator.failed
      if (failed.length) out.push(`${failed.length} YouTuber rules failed for ${step} (${failed.map((f) => f.id).join(', ')}): fix them or get the owner's waiver, yt rules summary ${step}`)
    }
    return out
  } catch {
    return []
  }
}
