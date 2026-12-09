// The cold judge's scores for one step's options (judge/<step>.json, schema/judgment.schema.json), held against the
// options as they are now (lib/options.mjs). Used by yt rules judgment, the steps' own commands and yt flow, so all of
// them see the same result. Pure reads except stampJudgment, which only writes the judgment file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { validate } from '../../core/lib/validate.mjs'
import { GROUPS, RULES_DIR, groupOf, loadBank, resolveId } from './bank.mjs'
import { setStamp, stepOptions } from './options.mjs'

const banks = new Map()
/** The bank of a rules folder, read once per process; null when it can't be read. */
function bankOf(dir) {
  if (!banks.has(dir)) {
    let bank = null
    try { if (existsSync(dir)) bank = loadBank(dir) } catch { /* no bank: no group check */ }
    banks.set(dir, bank)
  }
  return banks.get(dir)
}

/** The group of a rule id (creator, notes or study), or creator when the bank does not know it. */
const groupOfId = (bank, id) => {
  const p = bank && resolveId(bank, id)
  return p ? groupOf(bank, p) : 'creator'
}

export const judgmentFile = (root, step) => join(root, 'judge', `${step}.json`)
export const JUDGE_HOW = (step) => `the yt:judge agent for the ${step} step, then yt rules judgment ${step} --stamp`

const arr = (v) => (Array.isArray(v) ? v : [])
const list = (ids, max = 4) => ids.slice(0, max).join(', ') + (ids.length > max ? ` and ${ids.length - max} more` : '')

/** { doc, problems } of the judgment file; doc null when it is missing or broken. */
export function readJudgment(root, step) {
  const file = judgmentFile(root, step)
  if (!existsSync(file)) return { doc: null, problems: [], missing: true }
  let doc
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { doc: null, problems: [`judge/${step}.json is not valid JSON (${e.message})`], missing: false }
  }
  const problems = validate('judgment', doc).map((p) => p.replace(/^judgment\.json/, `judge/${step}.json`))
  if (!problems.length && doc.step !== step) problems.push(`judge/${step}.json is for the ${doc.step} step`)
  return { doc: problems.length ? null : doc, problems, missing: false }
}

/**
 * Where a step's judgment stands. state: none (the step shows no options, or none are written yet), missing, broken,
 * stale (the options changed after judging, or it was never stamped) or fresh. problems: the lines to print; empty only when
 * none or fresh with nothing wrong. byId: the judgment's entry per option id. dropped: ids the judge dropped.
 */
export function judgmentStatus({ root, config, step, foundationRoot, rulesDir = RULES_DIR }) {
  const options = stepOptions(step, { root, config, foundationRoot })
  const base = { step, options: options ?? [], doc: null, byId: new Map(), dropped: new Set(), changed: [], unjudged: [], gone: [] }
  if (options === null || !options.length) return { ...base, state: 'none', problems: [] }
  const r = readJudgment(root, step)
  if (r.missing) return { ...base, state: 'missing', problems: [`the ${step} options are not judged: ${JUDGE_HOW(step)}`] }
  if (!r.doc) return { ...base, state: 'broken', problems: r.problems }
  const doc = r.doc
  const byId = new Map(arr(doc.options).map((o) => [o.id, o]))
  const dropped = new Set(arr(doc.options).filter((o) => o.verdict === 'dropped').map((o) => o.id))
  const ids = new Set(options.map((o) => o.id))
  const unjudged = options.filter((o) => !byId.has(o.id)).map((o) => o.id)
  const changed = options.filter((o) => byId.has(o.id) && byId.get(o.id).of && byId.get(o.id).of !== o.of).map((o) => o.id)
  const gone = [...byId.keys()].filter((id) => !ids.has(id))
  const out = { ...base, doc, byId, dropped, changed, unjudged, gone }
  const problems = []
  if (!doc.stamp || arr(doc.options).some((o) => !o.of)) problems.push(`judge/${step}.json is not stamped: yt rules judgment ${step} --stamp`)
  else if (doc.stamp !== setStamp(options)) {
    const what = [changed.length && `changed: ${list(changed)}`, unjudged.length && `not judged: ${list(unjudged)}`, gone.length && `no longer there: ${list(gone)}`].filter(Boolean).join('; ')
    problems.push(`the ${step} options changed after judging (${what || 'their order changed'}): ${JUDGE_HOW(step)}`)
  }
  if (problems.length) return { ...out, state: 'stale', problems }
  const bank = bankOf(rulesDir)
  for (const o of arr(doc.options)) {
    // fails hold the strict YouTuber rules only; a YouTuber note or an our-data rule there is a note in the wrong place
    const misplaced = arr(o.fails).filter((f) => groupOfId(bank, f.id) !== 'creator')
    if (misplaced.length) problems.push(`${o.id} lists ${misplaced.map((f) => `${f.id} (${GROUPS[groupOfId(bank, f.id)].title})`).join(', ')} under fails; only strict YouTuber rules go there, move ${misplaced.length > 1 ? 'them' : 'it'} to notes`)
    const strict = arr(o.fails).filter((f) => groupOfId(bank, f.id) === 'creator')
    // the owner's pick is never changed by the judge: its fail waits in rules/<step>.json for the owner's fix or waiver
    if (o.verdict !== 'dropped' && o.verdict !== 'picked' && strict.length) problems.push(`${o.id} fails a YouTuber rule (${strict.map((f) => f.id).join(', ')}) and is not dropped; drop it or rewrite it (or mark it picked when the owner already picked it)`)
  }
  for (const b of arr(doc.best)) {
    const bad = b.options.filter((id) => !ids.has(id) || dropped.has(id))
    if (bad.length) problems.push(`a best combination names ${list(bad)}, which ${bad.length > 1 ? 'are' : 'is'} not a kept option`)
  }
  return { ...out, state: 'fresh', problems }
}

/** A pick of option id on this status: a problem line, or null. */
export function pickProblem(status, id) {
  if (status.state === 'none') return null
  if (status.state !== 'fresh') return `the pick stands on options that are not judged as they are now (${status.problems[0]}); show the owner the judged options and ask again`
  if (status.dropped.has(id)) return `${id} was dropped by the judge (${arr(status.byId.get(id)?.fails).map((f) => f.id).join(', ') || 'a YouTuber rule'}); ask the owner again`
  return null
}

/** The score text printed next to an option: "[7/10]", "[3/10, dropped: TI2]", or "[not judged]". */
export function scoreText(status, id) {
  if (!status || ['none', 'missing', 'broken'].includes(status.state)) return '[not judged]'
  const e = status.byId.get(id)
  if (!e) return '[not judged]'
  const parts = [`${e.score}/10`]
  if (e.verdict === 'dropped') parts.push(`dropped: ${arr(e.fails).map((f) => f.id).join(', ')}`)
  else if (e.verdict === 'rewritten') parts.push('rewritten')
  else if (e.verdict === 'picked') parts.push('picked, fails wait for the owner')
  if (arr(e.notes).length) parts.push(`notes: ${e.notes.map((n) => n.id).join(', ')}`)
  if (status.changed.includes(id)) parts.push('changed since judged')
  return `[${parts.join(', ')}]`
}

/** Every option with its score and reason, for the owner, as lines. */
export function judgmentLines(status) {
  const out = []
  if (!status) return out
  for (const o of status.options) {
    const e = status.byId.get(o.id)
    out.push(`  ${o.id}  ${scoreText(status, o.id)}  ${o.label}`)
    if (e?.why) out.push(`      ${e.why}`)
    if (e?.rewrite) out.push(`      rewritten from: ${e.rewrite.from} (${e.rewrite.why})`)
    for (const f of arr(e?.fails)) out.push(`      fails ${f.id}: ${f.why}`)
    for (const n of arr(e?.notes)) out.push(`      note ${n.id}: ${n.why}`)
  }
  for (const b of arr(status.doc?.best)) out.push(`  best: ${b.options.join(' + ')}  [${b.score}/10]  ${b.why}`)
  return out
}

/**
 * Writes stamp and each option's of into judge/<step>.json from the options as they are now, and judge.at when empty.
 * Refuses (returns problems, writes nothing) when an option has no entry or an entry names no option.
 */
export function stampJudgment({ root, config, step, foundationRoot, now = Date.now() }) {
  const options = stepOptions(step, { root, config, foundationRoot })
  if (options === null) return { problems: [`the ${step} step shows the owner no options; it has nothing to judge`] }
  if (!options.length) return { problems: [`the ${step} step has no options written yet`] }
  const r = readJudgment(root, step)
  if (r.missing) return { problems: [`no judge/${step}.json: the judge writes it first`] }
  if (!r.doc) return { problems: r.problems }
  const byId = new Map(r.doc.options.map((o) => [o.id, o]))
  const ids = new Set(options.map((o) => o.id))
  const problems = [
    ...options.filter((o) => !byId.has(o.id)).map((o) => `${o.id} has no score in judge/${step}.json`),
    ...[...byId.keys()].filter((id) => !ids.has(id)).map((id) => `judge/${step}.json scores ${id}, which is not an option (yt rules judgment ${step} lists them)`),
  ]
  if (problems.length) return { problems }
  const doc = {
    ...r.doc,
    stamp: setStamp(options),
    judge: { ...r.doc.judge, at: r.doc.judge.at || new Date(now).toISOString() },
    options: options.map((o) => ({ ...byId.get(o.id), of: o.of })),
  }
  const file = judgmentFile(root, step)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(doc, null, 2) + '\n')
  return { problems: [], doc }
}
