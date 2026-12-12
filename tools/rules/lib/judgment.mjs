// The cold judge's scores for one step's options (judge/<step>.json, schema/judgment.schema.json), held against the
// options as they are now (lib/options.mjs). Used by yt rules judgment, the steps' own commands and yt flow, so all of
// them see the same result. Pure reads except stampJudgment, which only writes the judgment file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { validate } from '../../core/lib/validate.mjs'
import { GROUPS, RULES_DIR, groupOf, loadBank, resolveId } from './bank.mjs'
import { setStamp, stepOptions } from './options.mjs'
import { lineageOf, readWaivers, waiverOf } from './waivers.mjs'
import { glanceStatus } from '../../packaging/lib/glance.mjs'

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

/**
 * A step may name one part of its options: "packaging:thumbnail" is the thumbnail ideas of the packaging step, which the
 * owner picks before the titles exist (yt flow's thumbnail stage), "packaging:title" the titles. A part is judged in the same
 * judge/<step>.json; it reads as fresh when its own options are as judged, whatever the other part does.
 */
export const PARTS = { packaging: { thumbnail: 'thumbnail-', title: 'title-' } }
export function splitStep(name) {
  const [step, part = null] = String(name ?? '').split(':')
  return { step, part: part && PARTS[step]?.[part] ? part : null, prefix: part ? PARTS[step]?.[part] ?? null : null }
}

/** judge/<step>.json, or judge/<step>-<set>.json for a set of options drafted outside the step's own files (yt rules judgment <step> --options). */
export const judgmentFile = (root, step, set = null) => join(root, 'judge', `${splitStep(step).step}${set ? `-${set}` : ''}.json`)
export const JUDGE_HOW = (name, set = null) => {
  const step = splitStep(name).step
  const more = set ? ` --set ${set} --options <file>` : ''
  return `the yt:judge agent for the ${step} step, then yt rules judgment ${step}${more} --stamp`
}

const arr = (v) => (Array.isArray(v) ? v : [])
const list = (ids, max = 4) => ids.slice(0, max).join(', ') + (ids.length > max ? ` and ${ids.length - max} more` : '')

const candidatesOf = (root) => {
  try {
    return JSON.parse(readFileSync(join(root, 'packaging', 'candidates.json'), 'utf8'))
  } catch {
    return null
  }
}

/** The glance status of the packaging candidates (tools/packaging/lib/glance.mjs), or null with no candidates file. */
export function packagingGlance(root) {
  const doc = candidatesOf(root)
  return doc ? glanceStatus(root, doc) : null
}

/** What reads "nothing seen": a first-glance answer that can't pass. */
const NOTHING = /^\s*(nothing|none|no single|no one|unclear|not readable|specks?|can'?t tell|n\/?a)\b/i
export const GLANCE_RULE = 'TH90'

/**
 * The first-glance answers and the image-rule na verdicts of a packaging judgment whose glance is fresh. Every thumbnail
 * with an image needs glance { seen, feeling, verdict }; a fail (or "nothing" seen) must list TH90 under fails. In
 * rules/packaging.json a picture rule (bank field image: picture) may be na only when no thumbnail has an image.
 */
export function firstGlanceProblems({ root, doc, glance, bank }) {
  const problems = []
  const byId = new Map(arr(doc.options).map((o) => [o.id, o]))
  const shown = glance.images.filter((i) => i.rel)
  for (const i of shown) {
    const e = byId.get(i.id)
    if (!e) continue
    const g = e.glance
    if (!g) {
      problems.push(`${i.id} has no first-glance answer (glance: seen, feeling, verdict) although it has an image (${i.rel}): the judge reads packaging/glance.png and answers it`)
      continue
    }
    const listed = arr(e.fails).some((f) => f.id === GLANCE_RULE)
    if (g.verdict === 'pass' && NOTHING.test(g.seen)) problems.push(`${i.id} passes the first glance with "${g.seen}" seen; nothing readable or no single focus fails ${GLANCE_RULE}`)
    else if (g.verdict === 'fail' && !listed) problems.push(`${i.id} fails the first glance but does not list ${GLANCE_RULE} under fails`)
  }
  if (!shown.length || !bank) return problems
  let entries = null
  try {
    entries = JSON.parse(readFileSync(join(root, 'rules', 'packaging.json'), 'utf8'))
  } catch { /* the rules check names a missing or broken file */ }
  const na = arr(entries).filter((e) => e?.verdict === 'na' && resolveId(bank, e.id)?.image === 'picture').map((e) => e.id)
  if (na.length) {
    const finals = [...bank.principles.values()].filter((p) => p.image === 'final' && p.status === 'active').map((p) => p.id)
    problems.push(`rules/packaging.json marks ${list(na, 12)} na, but ${shown.map((i) => i.id).join(', ')} ${shown.length > 1 ? 'have images' : 'has an image'} (packaging/glance.png): judge ${na.length > 1 ? 'them' : 'it'} on the picture. na is only for a thumbnail with no image, or what only the final design decides (${finals.join(', ')})`)
  }
  return problems
}

/** { doc, problems } of the judgment file; doc null when it is missing or broken. */
export function readJudgment(root, step, set = null) {
  const file = judgmentFile(root, step, set)
  const rel = `judge/${step}${set ? `-${set}` : ''}.json`
  if (!existsSync(file)) return { doc: null, problems: [], missing: true }
  let doc
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { doc: null, problems: [`${rel} is not valid JSON (${e.message})`], missing: false }
  }
  const problems = validate('judgment', doc).map((p) => p.replace(/^judgment\.json/, rel))
  if (!problems.length && doc.step !== step) problems.push(`${rel} is for the ${doc.step} step`)
  if (!problems.length && set && doc.set && doc.set !== set) problems.push(`${rel} is for the set ${doc.set}`)
  return { doc: problems.length ? null : doc, problems, missing: false }
}

/**
 * Where a step's judgment stands. state: none (the step shows no options, or none are written yet), missing, broken,
 * stale (the options changed after judging, or it was never stamped) or fresh. problems: the lines to print; empty only when
 * none or fresh with nothing wrong. byId: the judgment's entry per option id. dropped: ids the judge dropped.
 */
export function judgmentStatus({ root, config, step: name, foundationRoot, rulesDir = RULES_DIR, set = null, optionList = null }) {
  const { step, part, prefix } = splitStep(name)
  const rel = `judge/${step}${set ? `-${set}` : ''}.json`
  const all = optionList ?? stepOptions(step, { root, config, foundationRoot })
  const mine = (id) => !prefix || String(id).startsWith(prefix)
  const options = all === null ? null : all.filter((o) => mine(o.id))
  const base = { step, part, options: options ?? [], doc: null, byId: new Map(), dropped: new Set(), changed: [], unjudged: [], gone: [] }
  if (options === null || !options.length) return { ...base, state: 'none', problems: [] }
  // packaging: the glance comes before the judge; the titles part shows no pictures
  const pictures = step === 'packaging' && part !== 'title' && !set
  const r = readJudgment(root, step, set)
  if (r.missing) {
    const g = pictures ? packagingGlance(root) : null
    const first = g && g.state !== 'none' ? g.problems : []
    return { ...base, state: 'missing', problems: [...first, `the ${step}${set ? ` ${set}` : ''} options are not judged: ${JUDGE_HOW(step, set)}`], ...(first.length ? { how: `yt packaging glance, then ${JUDGE_HOW(step)}` } : {}) }
  }
  if (!r.doc) return { ...base, state: 'broken', problems: r.problems }
  const doc = r.doc
  const entries = arr(doc.options).filter((o) => mine(o.id))
  const byId = new Map(entries.map((o) => [o.id, o]))
  const dropped = new Set(entries.filter((o) => o.verdict === 'dropped').map((o) => o.id))
  const ids = new Set(options.map((o) => o.id))
  const unjudged = options.filter((o) => !byId.has(o.id)).map((o) => o.id)
  const changed = options.filter((o) => byId.has(o.id) && byId.get(o.id).of && byId.get(o.id).of !== o.of).map((o) => o.id)
  const gone = [...byId.keys()].filter((id) => !ids.has(id))
  const out = { ...base, doc, byId, dropped, changed, unjudged, gone }
  const problems = []
  const what = () => [changed.length && `changed: ${list(changed)}`, unjudged.length && `not judged: ${list(unjudged)}`, gone.length && `no longer there: ${list(gone)}`].filter(Boolean).join('; ')
  if (!doc.stamp || entries.some((o) => !o.of)) problems.push(`${rel} is not stamped: yt rules judgment ${step}${set ? ` --set ${set} --options <file>` : ''} --stamp`)
  else if (part ? changed.length || unjudged.length || gone.length : doc.stamp !== setStamp(options)) {
    problems.push(`the ${step} options changed after judging (${what() || 'their order changed'}): ${JUDGE_HOW(step, set)}`)
  }
  const glance = pictures ? packagingGlance(root) : null
  if (glance && glance.state !== 'none') {
    if (glance.problems.length) problems.push(...glance.problems)
    else if (doc.glance !== glance.stamp) problems.push(`the judgment was not made on the glance as it is now (packaging/glance.png): the yt:judge agent for the packaging step reads it again, then yt rules judgment packaging --stamp`)
  }
  if (problems.length) return { ...out, state: 'stale', problems, ...(glance?.problems.length ? { how: `yt packaging glance, then ${JUDGE_HOW(step)}` } : {}) }
  const bank = bankOf(rulesDir)
  const waivers = readWaivers(root)
  const waived = new Map()
  if (glance) problems.push(...firstGlanceProblems({ root, doc, glance, bank }))
  for (const o of entries) {
    // fails hold the strict YouTuber rules only; a YouTuber note or an our-data rule there is a note in the wrong place
    const misplaced = arr(o.fails).filter((f) => groupOfId(bank, f.id) !== 'creator')
    if (misplaced.length) problems.push(`${o.id} lists ${misplaced.map((f) => `${f.id} (${GROUPS[groupOfId(bank, f.id)].title})`).join(', ')} under fails; only strict YouTuber rules go there, move ${misplaced.length > 1 ? 'them' : 'it'} to notes`)
    const strictAll = arr(o.fails).filter((f) => groupOfId(bank, f.id) === 'creator')
    const lineage = lineageOf(options, o.id)
    const hits = strictAll.map((f) => [f.id, waiverOf(waivers, step, lineage, f.id)]).filter(([, w]) => w)
    if (hits.length) waived.set(o.id, new Map(hits))
    const strict = strictAll.filter((f) => !waived.get(o.id)?.has(f.id))
    // the owner's pick is never changed by the judge: its fail waits in rules/<step>.json for the owner's fix or waiver
    if (o.verdict !== 'dropped' && o.verdict !== 'picked' && strict.length) problems.push(`${o.id} fails a YouTuber rule (${strict.map((f) => f.id).join(', ')}) and is not dropped; drop it or rewrite it (or mark it picked when the owner already picked it)`)
  }
  // a best combination spans the parts, so only the whole step checks it
  if (!part) for (const b of arr(doc.best)) {
    const bad = b.options.filter((id) => !ids.has(id) || dropped.has(id))
    if (bad.length) problems.push(`a best combination names ${list(bad)}, which ${bad.length > 1 ? 'are' : 'is'} not a kept option`)
  }
  return { ...out, waived, state: 'fresh', problems }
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
  else if (e.verdict === 'picked') parts.push(arr(e.fails).some((f) => !status.waived?.get(id)?.has(f.id)) ? 'picked, fails wait for the owner' : 'picked')
  if (status.waived?.has(id)) parts.push(`waived: ${[...status.waived.get(id).keys()].join(', ')}`)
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
    if (e?.glance) out.push(`      first glance: ${e.glance.seen}; ${e.glance.feeling} (${e.glance.verdict})`)
    if (e?.rewrite) out.push(`      rewritten from: ${e.rewrite.from} (${e.rewrite.why})`)
    for (const f of arr(e?.fails)) {
      const w = status.waived?.get(o.id)?.get(f.id)
      out.push(`      fails ${f.id}: ${f.why}${w ? ` (waived on ${w.at} by "${w.quote}"${w.option !== o.id ? `, given on ${w.option}` : ''})` : ''}`)
    }
    for (const n of arr(e?.notes)) out.push(`      note ${n.id}: ${n.why}`)
  }
  for (const b of arr(status.doc?.best)) out.push(`  best: ${b.options.join(' + ')}  [${b.score}/10]  ${b.why}`)
  return out
}

/**
 * Writes stamp and each option's of into judge/<step>.json from the options as they are now, and judge.at when empty.
 * Refuses (returns problems, writes nothing) when an option has no entry or an entry names no option.
 */
export function stampJudgment({ root, config, step: name, foundationRoot, now = Date.now(), set = null, optionList = null }) {
  const step = splitStep(name).step
  const rel = `judge/${step}${set ? `-${set}` : ''}.json`
  const options = optionList ?? stepOptions(step, { root, config, foundationRoot })
  if (options === null) return { problems: [`the ${step} step shows the owner no options; it has nothing to judge`] }
  if (!options.length) return { problems: [`the ${step} step has no options written yet`] }
  const r = readJudgment(root, step, set)
  if (r.missing) return { problems: [`no ${rel}: the judge writes it first`] }
  if (!r.doc) return { problems: r.problems }
  const byId = new Map(r.doc.options.map((o) => [o.id, o]))
  const ids = new Set(options.map((o) => o.id))
  const problems = [
    ...options.filter((o) => !byId.has(o.id)).map((o) => `${o.id} has no score in ${rel}`),
    ...[...byId.keys()].filter((id) => !ids.has(id)).map((id) => `${rel} scores ${id}, which is not an option (yt rules judgment ${step}${set ? ` --set ${set} --options <file>` : ''} lists them)`),
  ]
  if (problems.length) return { problems }
  // packaging: thumbnails with images are judged on a fresh glance, and the judgment records which one
  const glance = step === 'packaging' && !set ? packagingGlance(root) : null
  if (glance && glance.state !== 'none' && glance.problems.length) return { problems: glance.problems.map((p) => `not stamped: ${p}`) }
  const doc = {
    ...r.doc,
    ...(set ? { set } : {}),
    ...(glance && glance.state === 'fresh' ? { glance: glance.stamp } : {}),
    stamp: setStamp(options),
    judge: { ...r.doc.judge, at: r.doc.judge.at || new Date(now).toISOString() },
    options: options.map((o) => ({ ...byId.get(o.id), of: o.of })),
  }
  const file = judgmentFile(root, step, set)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(doc, null, 2) + '\n')
  return { problems: [], doc }
}
