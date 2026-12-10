// Turns the bank into readable md (one file per concept, plus the stage file creator-rules.md) and lints the bank.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { originOf, resolveId } from './bank.mjs'

export const AUDIT_FILE = join(FOUNDATION_ROOT, 'workspace/features/learning-material/rules/audit.md')
export const STAGES = ['Idea', 'Hook', 'Script', 'Cut', 'Shorts', 'Packaging', 'After publish']
const MAX_LINE_WORDS = 40
const MAX_SHORT_WORDS = 15

const header = (videos, lines) => `# Creator rules by stage

Advice pulled from ${videos} how-to-YouTube videos, merged into ${lines} principles listed here. Each line says where it comes from: its id and its grade. The full bank is in \`rules/bank/\`, and \`yt rules show <id>\` prints one principle with its sources.
Grade A to D comes from the bank (\`rules/bank/\`): A is numbers from two creators or from YouTube staff, B is numbers from one creator or named examples, C is experience, D is opinion. The evidence is thin, so none of this blocks a build.
A line moves from Testing to its stage only when two of our videos agree and the owner says yes.`
const TESTING_INTRO = 'Open claims. Each has a measure written in `workspace/features/creator-rules/hypotheses.md`.'
const REJECTED_INTRO = 'Do not propose these again.'

const words = (s) => s.trim().split(/\s+/).length
const label = (p) => p.alias ?? p.id

/** Old R ids first in number order, then the new ids in text order. */
function byLabel(a, b) {
  const [x, y] = [label(a), label(b)]
  const [rx, ry] = [/^R(\d+)$/.exec(x), /^R(\d+)$/.exec(y)]
  if (rx && ry) return Number(rx[1]) - Number(ry[1])
  if (rx || ry) return rx ? -1 : 1
  return x.localeCompare(y, 'en', { numeric: true })
}

// Study rules (our own view studies) are kept out of the stage sections and get their own section.
const inStatus = (bank, status) => [...bank.principles.values()].filter((p) => p.status === status && originOf(p) !== 'study').sort(byLabel)
const studies = (bank) => [...bank.principles.values()].filter((p) => p.status === 'active' && originOf(p) === 'study').sort(byLabel)
const STUDY_INTRO = 'Hints from our own view studies, not from the YouTubers. None passed correction, so a fail is a note, never a block. Each line names the formats it fits.'
const fits = (p) => ['build', 'commentary', 'character'].filter((f) => p.formats?.[f]?.fit !== 'no').join(', ')
const studyLine = (p) => `- ${p.id} (${fits(p)}; ${p.stat}): ${p.rule}`

/** One line of the stage file, with the format of its section. */
// The stage file prints stageText and stageGrade (the wording the owner adapted) when a principle has them.
const textOf = (p) => p.stageText ?? p.rule
const gradeOf = (p) => p.stageGrade ?? p.evidence
function stageLine(p) {
  if (/^Gap \d+$/.test(p.alias ?? '')) return `- ${p.alias}: ${textOf(p)}${p.enforced ? ` ${p.enforced}` : ''}`
  return `- ${label(p)} (grade ${gradeOf(p)}, ${p.verdict}): ${textOf(p)}${p.enforced ? ` ${p.enforced}` : ''}`
}
const testingLine = (p) => `- ${label(p)} (grade ${gradeOf(p)}): ${textOf(p)} Measure: ${p.measure}`
const rejectedLine = (p) => `- ${label(p)} (grade ${gradeOf(p)}): ${textOf(p)} Why not: ${p.whyNot}`

/** Every line the stage file would hold, as { line, id }. */
function creatorRuleLines(bank) {
  const out = []
  for (const st of STAGES) for (const p of inStatus(bank, 'active').filter((x) => x.stage === st)) out.push({ id: p.id, line: stageLine(p) })
  for (const p of inStatus(bank, 'testing')) out.push({ id: p.id, line: testingLine(p) })
  for (const p of inStatus(bank, 'rejected')) out.push({ id: p.id, line: rejectedLine(p) })
  return out
}

/** The stage file skills/story-principles/creator-rules.md, built from the bank. */
export function renderCreatorRules(bank) {
  const out = [header(Object.keys(bank.sources.videos ?? {}).length, creatorRuleLines(bank).length), '']
  for (const st of STAGES) {
    const lines = inStatus(bank, 'active').filter((p) => p.stage === st).map(stageLine)
    out.push(`## ${st}`, ...lines, '')
  }
  out.push('## Testing', '', TESTING_INTRO, '', ...inStatus(bank, 'testing').map(testingLine), '')
  out.push('## Rejected', '', REJECTED_INTRO, '', ...inStatus(bank, 'rejected').map(rejectedLine))
  const study = studies(bank)
  if (study.length) out.push('', '## Our data', '', STUDY_INTRO, '', ...study.map(studyLine))
  return `${out.join('\n')}\n`
}

/** The readable md of one concept file: every principle in full. */
export function renderConcept(bank, concept) {
  const list = [...bank.principles.values()].filter((p) => p.concept === concept).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
  const out = [`# ${concept}`, '', 'Generated from the JSON of the same name. Edit the JSON, then run `yt rules render --write`.', '']
  for (const p of list) {
    out.push(`## ${p.id}: ${p.short}`, '', `- Rule: ${p.rule}`, `- Why (${p.why?.basis}): ${p.why?.text}`, `- Detail: ${p.detail}`)
    out.push(`- From: ${originOf(p) === 'study' ? `our data, ${p.stat}` : originOf(p) === 'owner' ? 'the owner (strict)' : 'YouTuber rules'}`)
    out.push(`- Status: ${p.status}, grade ${p.evidence}, ${p.verdict}, stage ${p.stage}, checkable ${p.checkable}`)
    for (const k of ['alias', 'mergedInto', 'measure', 'whyNot', 'enforced', 'owner', 'image', 'ownerWords']) if (p[k]) out.push(`- ${k}: ${p[k]}`)
    for (const [f, v] of Object.entries(p.formats ?? {})) out.push(`- Format ${f}: ${v.fit}${v.how ? `, ${v.how}` : ''}`)
    if (p.ourData) out.push(`- Our data: ${p.ourData.verdict}, ${p.ourData.note} (${p.ourData.source}, ${p.ourData.date})`)
    if (p.related?.length) out.push(`- Related: ${p.related.join(', ')}`)
    for (const s of p.sources ?? []) out.push(`- Source: ${s.speaker}, ${s.video} at ${s.at}${s.quote ? `: "${s.quote}"` : ''}`)
    out.push('')
  }
  return `${out.join('\n')}\n`
}

const TEXT_FIELDS = ['rule', 'stageText', 'short', 'detail', 'measure', 'whyNot', 'enforced']

/** Problems in the bank: schema, links, text rules, sources, generated files, audit ids. Empty means clean. */
export function lint(bank, { auditFile = AUDIT_FILE, dir } = {}) {
  const problems = [...bank.problems]
  for (const p of bank.principles.values()) {
    const at = `${p.file}: ${p.id}`
    if (p.concept !== p.file.replace(/\.json$/, '')) problems.push(`${at}: concept "${p.concept}" is not the file name`)
    for (const r of p.related ?? []) if (!resolveId(bank, r)) problems.push(`${at}: related id ${r} does not resolve`)
    if (p.alias && bank.aliases[p.alias] !== p.id) problems.push(`${at}: alias ${p.alias} is not in aliases.json pointing at ${p.id}`)
    if (p.mergedInto && !bank.principles.has(p.mergedInto)) problems.push(`${at}: mergedInto ${p.mergedInto} does not resolve`)
    if (p.status === 'merged' && !p.mergedInto) problems.push(`${at}: status merged needs mergedInto`)
    if (p.status === 'rejected' && !p.whyNot) problems.push(`${at}: status rejected needs whyNot`)
    if (p.status === 'testing' && !p.measure) problems.push(`${at}: status testing needs measure`)
    if (originOf(p) === 'owner' && !p.ownerWords) problems.push(`${at}: an owner rule needs ownerWords`)
    if (originOf(p) === 'study' && (!p.stat || !p.ourData)) problems.push(`${at}: a study rule needs stat and ourData`)
    if (typeof p.short === 'string' && words(p.short) > MAX_SHORT_WORDS) problems.push(`${at}: short is over ${MAX_SHORT_WORDS} words`)
    const texts = [...TEXT_FIELDS.map((k) => p[k]), p.why?.text, p.ourData?.note].filter((t) => typeof t === 'string')
    if (texts.some((t) => findEmDashes(t).length)) problems.push(`${at}: has an em-dash`)
    if (texts.some((t) => findBannedWord(t).length)) problems.push(`${at}: names the runtime`)
    for (const s of [...(p.sources ?? []), ...(p.why?.sources ?? [])]) {
      if (!bank.sources.videos?.[s.video]) problems.push(`${at}: source video ${s.video} is not in sources.json`)
    }
  }
  for (const { id, line } of creatorRuleLines(bank)) {
    if (words(line) > MAX_LINE_WORDS) problems.push(`${id}: stage line is over ${MAX_LINE_WORDS} words`)
  }
  for (const [step, concepts] of Object.entries(bank.steps?.steps ?? {})) {
    for (const c of concepts) if (!bank.concepts.includes(c)) problems.push(`steps.json: step ${step} names concept ${c}, which has no file`)
  }
  for (const [old, id] of Object.entries(bank.aliases)) {
    const target = bank.principles.get(id)
    if (!target) problems.push(`aliases.json: ${old} points to ${id}, which is not in the bank`)
    else if (target.status !== 'merged' && !target.alias) problems.push(`aliases.json: ${old} points to ${id}, whose alias field is missing`)
  }
  if (!existsSync(auditFile)) problems.push(`audit file not found: ${auditFile}`)
  else {
    const ids = [...readFileSync(auditFile, 'utf8').matchAll(/^R(\d+) \(/gm)].map((m) => `R${m[1]}`)
    for (const id of ids) {
      if (!bank.aliases[id] && ![...bank.principles.values()].some((p) => p.alias === id)) problems.push(`audit ${id} has no alias`)
    }
  }
  if (dir) {
    for (const c of bank.concepts) {
      const file = join(dir, 'bank', `${c}.md`)
      if (!existsSync(file)) problems.push(`bank/${c}.md is missing, run yt rules render --write`)
      else if (readFileSync(file, 'utf8') !== renderConcept(bank, c)) problems.push(`bank/${c}.md differs from bank/${c}.json, run yt rules render --write`)
    }
  }
  return problems
}
