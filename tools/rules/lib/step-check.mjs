// Is a step's rules work done? rules/<step>.json against the step's checklist and its files, plus the judge's scores
// for a step that shows the owner options. yt flow end and accept refuse a stage while this has problems; yt flow and
// yt rules judgment print them. Never throws: a bank that can't be read gives no problems (the bank's own lint says why).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { RULES_DIR, loadBank, resolveId } from './bank.mjs'
import { checklist } from './checklist.mjs'
import { videoContext } from './context.mjs'
import { judgmentStatus, splitStep } from './judgment.mjs'
import { stepFiles } from './options.mjs'
import { failGroups } from './summary.mjs'
import { effectiveVerdicts } from './verdicts.mjs'

const mtime = (f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0

/** The owner's own words in a waiver: something in quotes. */
export const hasOwnerWords = (why) => /["“][^"”]{2,}["”]/.test(String(why ?? ''))

/**
 * The rule concepts a part of a step answers for: a strict fail on a title rule does not hold back the thumbnail, which the
 * owner picked first. A rule of another concept stays with the whole step.
 */
export const PART_CONCEPTS = { packaging: { thumbnail: ['thumbnails', 'style-brand'], title: ['titles'] } }

/** The checklist ids of a step for this video, or null when the bank can't be read. */
function wantedIds(step, { root, rulesDir }) {
  try {
    if (!existsSync(rulesDir)) return null
    const bank = loadBank(rulesDir)
    if (!bank.steps?.steps?.[step]) return null
    const ctx = videoContext(bank, [], { root })
    return { bank, ids: checklist(bank, step, ctx).lines.map((l) => l.split(' ')[0]) }
  } catch {
    return null
  }
}

/**
 * Where rules/<step>.json lives. The idea step is checked in the idea's own folder before the video folder exists, so a
 * video whose video.json names that idea (idea.report) reads it there when the video folder has none of its own.
 */
export function rulesFile({ root, config, step, set = null }) {
  const own = join(root, 'rules', `${step}${set ? `-${set}` : ''}.json`)
  const report = config?.idea?.report
  if (step !== 'idea' || existsSync(own) || typeof report !== 'string' || !report) return own
  const there = join(dirname(report), 'rules', 'idea.json')
  return existsSync(there) ? there : own
}

/**
 * { problems, judgment } for one step. problems: rules/<step>.json missing, written for other ids, older than the step's
 * files (a step with no options; a step with options goes by its judgment's stamp instead), a YouTuber rule failed, a waiver
 * without the owner's words, and the judgment's own problems. judgment: the judgmentStatus, or null for a step without options.
 */
export function stepCheck({ root, config, step: name, rulesDir = RULES_DIR, foundationRoot, set = null, optionList = null }) {
  const { step, part } = splitStep(name)
  const problems = []
  const judgment = judgmentStatus({ root, config, step: name, foundationRoot, rulesDir, set, optionList })
  const want = wantedIds(step, { root, rulesDir })
  if (want && want.ids.length) {
    const file = rulesFile({ root, config, step, set })
    if (!existsSync(file)) problems.push(`rules check missing for ${step}: run yt rules checklist ${step} and write rules/${step}${set ? `-${set}` : ''}.json`)
    else {
      let entries = null
      try { entries = JSON.parse(readFileSync(file, 'utf8')) } catch { /* below */ }
      if (!Array.isArray(entries)) problems.push(`rules/${step}.json cannot be read: write it again from yt rules checklist ${step}`)
      else {
        const have = entries.map((e) => e?.id)
        const changed = want.ids.filter((id) => !have.includes(id)).length + have.filter((id) => !want.ids.includes(id)).length
        if (changed) problems.push(`rules check is stale for ${step} (${changed} ids changed): run yt rules checklist ${step}`)
        else if (judgment.state === 'none') {
          const newer = stepFiles(step, { root, config, foundationRoot }).filter((f) => mtime(f) > mtime(file))
          if (newer.length) problems.push(`rules check is stale for ${step}: ${newer.map((f) => f.slice(root.length + 1) || f).join(', ')} changed after rules/${step}.json`)
        }
        const concepts = part ? PART_CONCEPTS[step]?.[part] : null
        const ours = (e) => !concepts || concepts.includes(resolveId(want.bank, e.id)?.concept)
        const effective = effectiveVerdicts(want.bank, entries.filter((e) => e?.id && ours(e)), { root, config, step: name, rulesDir, foundationRoot, set, optionList, judgment })
        const g = failGroups(want.bank, effective).creator
        if (g.failed.length) problems.push(`${g.failed.length} YouTuber rules failed for ${step} (${g.failed.map((f) => f.id).join(', ')}): fix them or get the owner's waiver, yt rules summary ${step}`)
        const bare = g.waived.filter((w) => !hasOwnerWords(w.why))
        if (bare.length) problems.push(`waived for ${step} without the owner's words in quotes (${bare.map((w) => w.id).join(', ')}): a waiver holds what the owner said`)
      }
    }
  }
  problems.push(...judgment.problems)
  return { problems, judgment: judgment.state === 'none' ? null : judgment }
}
