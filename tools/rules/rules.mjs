#!/usr/bin/env node
// yt rules checklist <step> [--format build|commentary|character] [--batch k | --all] [--json]
//                                                                          every rule of one step in three groups (YouTuber rules strict, YouTuber notes, our data),
//                                                                          printed in batches of the bank's cap; --all prints every batch at once, --json gives every line.
//                                                                          In a video folder the format comes from the channel
// yt rules show <id> [--short]                                               one principle in full (a new id or an old R id); --short is id, rule, why, grade, tier and formats
// yt rules list <concept> [--all]                                            every id and short line of one concept, capped like a checklist unless --all
// yt rules lint [--audit <file>]                                             problems in the bank, one per line; exit 1 when there are any
// yt rules render [--write] [--creator-rules <file>]                         prints creator-rules.md; --write also writes bank/<concept>.md and creator-rules.md
// yt rules cite-check [<concept>] [--raw <file.jsonl>] [--window <sec>]     checks every cited video, time and quote against the transcripts; exit 1 on any problem
// yt rules summary <step> [<file>]                                         what failed in the step's check, in three groups: YouTuber rules (strict), YouTuber notes and our data (notes, hints)
// yt rules check <step> <file>                                              checks a rules/<step>.json against the schema and every id of the step's checklist, all three groups; exit 1 on any problem
// yt rules judgment <step> [--stamp] [--json]                             the judge's scores for the step's options against the options as they are now (judge/<step>.json);
//                                                                          --stamp writes the stamps after the judge wrote its scores. Exit 1 on any problem, the rules check's own included
// yt rules judgment also checks that judge/<step>.json carries a Codex stamp (yt codex ask --out): no stamp warns, and stops with --final
//   (or YT_FINAL=1) when the judge role says codex. --allow-claude --why "<reason>" records a Claude-made file as allowed.
// yt rules judgment <step> --options <file.json> [--set <name>] [--stamp] [--json]
//                                                                          the same for options drafted outside the step's own files (title drafts, say): the file is a list of
//                                                                          { id, text, derivedFrom? }. Judged in judge/<step>-<set>.json (set: the file's name), rules in rules/<step>-<set>.json
// yt rules waive <step> <option-id> <rule-id> --quote "<owner's words>"   record the owner's waiver of a strict fail; it holds for the option and the options derived from it
// yt rules waivers [--remove <step> <option-id> <rule-id>]                list the waivers (or take one back)
// yt rules raw-check <file.jsonl> [more files]                              problems in raw extraction files, one per line, then a per-concept summary; exit 1 on any problem
// yt rules helper [--voice]                                                the rules a helper agent holds (it skips the instructions file): what the video's
//                                                                          instructions file imports, without the lead's part of AGENTS.md; the voice file only with --voice
// yt rules add-video "<owner words>" --kind <min-hold|ends-before-cut|no-overlap|max-count|side-colour|manual> [--select events:k,k|shots:Name|overlay] [--a <sel> --b <sel>]
//                    [--min <s>] [--max <n> --per part|beat|video --mode total|alive] [--cut-props a,b] [--colours side=#hex,...|json] [--part <name>] [--why "<text>"] [--severity warn|error]
//                                                                          adds a rule to rules/video-rules.json in this video folder (the owner's words, today's local date, a declarative check)
// yt rules list-video                                                      the video's own rules, one line each, with the count of manual ones (not enforced)
// --rules-dir <dir> reads the bank from another folder (tests). The bank lives in rules/.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolveProjectRoot, loadConfig } from '../core/lib/project.mjs'
import { judgmentLines, stampJudgment } from './lib/judgment.mjs'
import { codexProblems, isFinal, writeStamp } from '../codex/lib/provenance.mjs'
import { isStep, readOptionsFile } from './lib/options.mjs'
import { addWaiver, readWaivers, removeWaiver } from './lib/waivers.mjs'
import { effectiveVerdicts } from './lib/verdicts.mjs'
import { stepCheck } from './lib/step-check.mjs'
import { basename, extname, join } from 'node:path'
import { FOUNDATION_ROOT, rtPaths } from '../core/lib/foundation.mjs'
import { helperRules } from './lib/helper.mjs'
import { RULES_DIR, loadBank, originOf, resolveId, tierOf } from './lib/bank.mjs'
import { capLines, checklist, lineOf } from './lib/checklist.mjs'
import { checkCites, checkRawCites, defaultRoots } from './lib/cites.mjs'
import { videoContext } from './lib/context.mjs'
import { checkRaw } from './lib/raw.mjs'
import { validate } from '../core/lib/validate.mjs'
import { lint, renderConcept, renderCreatorRules } from './lib/render.mjs'
import { failSummary } from './lib/summary.mjs'
import { addVideoRule, loadVideoRules, manualCount, ruleLine } from './lib/video-rules.mjs'

const USAGE = 'usage: yt rules checklist <step> [--format f] [--batch k | --all] [--json] | yt rules show <id> [--short] | yt rules list <concept> [--all] | yt rules lint | yt rules render [--write] | yt rules cite-check [<concept>] [--raw <file.jsonl>] | yt rules check <step> [<file>] | yt rules summary <step> [<file>] | yt rules judgment <step> [--options <file> [--set <name>]] [--stamp] [--final] [--allow-claude --why "<reason>"] [--json] | yt rules waive <step> <option-id> <rule-id> --quote "<words>" | yt rules waivers [--remove <step> <option-id> <rule-id>] | yt rules raw-check <file.jsonl> [more] | yt rules helper [--voice] | yt rules add-video "<owner words>" --kind <kind> ... | yt rules list-video'

function fail(msg, code = 1) {
  console.error(`yt rules: ${msg}`)
  process.exit(code)
}

function option(args, name, hasValue = true) {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  if (!hasValue) return args.splice(i, 1) && true
  const v = args[i + 1]
  if (v === undefined || v.startsWith('--')) fail(`${name} needs a value`)
  args.splice(i, 2)
  return v
}

function cmdChecklist(bank, args) {
  const json = option(args, '--json', false)
  const all = option(args, '--all', false)
  const flag = option(args, '--format')
  const b = option(args, '--batch')
  const batch = b === undefined ? 1 : Number(b)
  if (b !== undefined && (!Number.isInteger(batch) || batch < 1)) fail('--batch needs a whole number from 1')
  if (all && b !== undefined) fail('--batch and --all do not go together')
  const [step] = args
  if (!step) fail(USAGE)
  const notes = []
  const ctx = videoContext(bank, notes)
  let result
  try {
    result = checklist(bank, step, { format: flag ?? ctx.format, voiceStyle: ctx.voiceStyle, batch, ...(all ? { cap: Infinity } : {}) })
  } catch (e) {
    fail(e.message)
  }
  result.notes.unshift(...notes)
  if (json) return console.log(JSON.stringify(result, null, 2))
  for (const n of result.notes) console.log(`note: ${n}`)
  console.log(result.text)
}

function sourceText(bank, label, s) {
  const title = bank.sources.videos?.[s.video]?.title
  return `${label}: ${s.speaker}, ${s.video}${title ? ` (${title})` : ''} at ${s.at}${s.quote ? `: "${s.quote}"` : ''}`
}

/** The short form of show: id, rule, why, grade, tier and the formats, one line each. */
function shortText(bank, p, asked) {
  const out = []
  if (asked !== p.id) out.push(`${asked} is now ${p.id}`)
  out.push(`${p.id} (${originOf(p) === 'study' ? `our data, ${p.stat}` : `grade ${p.evidence}, best source ${tierOf(bank, p).best}`})`, `rule: ${p.rule}`, `why: ${p.why.text}`)
  for (const [f, v] of Object.entries(p.formats ?? {})) out.push(`format ${f}: ${v.fit}${v.how ? `, ${v.how}` : ''}`)
  return out.join('\n')
}

function fullText(bank, p, asked) {
  const out = []
  if (asked !== p.id) out.push(`${asked} is now ${p.id}`)
  const tier = tierOf(bank, p)
  const from = originOf(p) === 'study' ? `our data, ${p.stat}` : `YouTuber rules, grade ${p.evidence}, best source ${tier.best}`
  out.push(`${p.id} (${p.concept}, ${p.status}, ${from})`)
  out.push(`rule: ${p.rule}`, `short: ${p.short}`, `detail: ${p.detail}`)
  out.push(`why (${p.why.basis}): ${p.why.text}`)
  for (const s of p.why.sources ?? []) out.push(sourceText(bank, 'why source', s))
  for (const s of p.sources ?? []) out.push(sourceText(bank, 'source', s))
  for (const [f, v] of Object.entries(p.formats ?? {})) out.push(`format ${f}: ${v.fit}${v.how ? `, ${v.how}` : ''}`)
  if (p.ourData) out.push(`our data: ${p.ourData.verdict}, ${p.ourData.note} (${p.ourData.source}, ${p.ourData.date})`)
  for (const k of ['measure', 'whyNot', 'mergedInto', 'alias', 'enforced', 'owner']) if (p[k]) out.push(`${k}: ${p[k]}`)
  out.push(`related: ${(p.related ?? []).join(', ') || 'none'}`)
  out.push(`checkable: ${p.checkable}, stage: ${p.stage}, verdict: ${p.verdict}`)
  return out.join('\n')
}

function cmdShow(bank, args) {
  const short = option(args, '--short', false)
  const [id] = args
  if (!id) fail(USAGE)
  const p = resolveId(bank, id)
  if (!p) fail(`no principle ${id}`)
  console.log((short ? shortText : fullText)(bank, p, id))
}

function cmdList(bank, args) {
  const all = option(args, '--all', false)
  const [concept] = args
  if (!concept) fail(USAGE)
  if (!bank.concepts.includes(concept)) fail(`no concept "${concept}" in the bank (concepts: ${bank.concepts.join(', ') || 'none'})`)
  const lines = [...bank.principles.values()].filter((p) => p.concept === concept).map((p) => lineOf(bank, p))
  if (all) return console.log(lines.join('\n'))
  const cap = bank.steps?.cap ?? 6000
  const { kept, cut } = capLines(lines, cap, (c) => `${c} more not shown: yt rules list ${concept} --all`)
  console.log([...kept, ...(cut ? [`${cut} more not shown: yt rules list ${concept} --all`] : [])].join('\n'))
}

function cmdLint(bank, args) {
  const auditFile = option(args, '--audit')
  const problems = lint(bank, { auditFile, dir })
  for (const p of problems) console.log(p)
  if (problems.length) process.exit(1)
  console.log('bank is clean')
}

function cmdRender(bank, args) {
  const write = option(args, '--write', false)
  const target = option(args, '--creator-rules') ?? join(FOUNDATION_ROOT, 'skills/story-principles/creator-rules.md')
  const text = renderCreatorRules(bank)
  if (!write) return process.stdout.write(text)
  for (const c of bank.concepts) writeFileSync(join(dir, 'bank', `${c}.md`), renderConcept(bank, c))
  console.log(`wrote ${bank.concepts.length} concept files in ${join(dir, 'bank')}`)
  if (!bank.principles.size) return console.log('bank is empty, so creator-rules.md is left as it is')
  writeFileSync(target, text)
  console.log(`wrote ${target}`)
}

function cmdCiteCheck(bank, args) {
  const rawFile = option(args, '--raw')
  const win = option(args, '--window')
  const windowSec = win === undefined ? 60 : Number(win)
  if (!Number.isFinite(windowSec) || windowSec < 0) fail('--window needs a number of seconds')
  const [concept] = args
  if (concept && !rawFile && !bank.concepts.includes(concept)) fail(`no concept "${concept}" in the bank (concepts: ${bank.concepts.join(', ') || 'none'})`)
  const roots = defaultRoots()
  let problems
  if (rawFile) {
    let lines
    try {
      lines = readFileSync(rawFile, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
    } catch (e) {
      fail(`${rawFile} cannot be read: ${e.message}`)
    }
    problems = checkRawCites(lines, roots, { windowSec }).map((p) => `line ${p.line + 1}: ${p.video} at ${p.at}: ${p.problem}`)
  } else {
    problems = checkCites(bank, roots, { windowSec, concept }).map((p) => `${p.id}: ${p.video} at ${p.at}: ${p.problem}`)
  }
  for (const p of problems) console.log(p)
  if (problems.length) process.exit(1)
  console.log('all citations check out')
}

function cmdCheck(bank, args) {
  const [step, file = step && join('rules', `${step}.json`)] = args
  if (!step) fail(USAGE)
  let entries
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`${file} cannot be read: ${e.message}`)
  }
  // judge/<step>.json is an object { step, judge, options }; the check wants the array in rules/<step>.json
  if (entries && !Array.isArray(entries) && typeof entries === 'object' && Array.isArray(entries.options)) {
    fail(`${file} is a judge file (an object with options), not a rules file. Check rules/${step}.json instead: an array with one { id, verdict, why } entry per checklist id`)
  }
  const problems = validate('rules-check', entries)
  let counts = ''
  if (!problems.length) {
    const ctx = videoContext(bank, [])
    let result
    try {
      result = checklist(bank, step, { format: ctx.format, voiceStyle: ctx.voiceStyle })
    } catch (e) {
      fail(e.message)
    }
    const wanted = result.lines.map((l) => l.split(' ')[0])
    counts = `${result.strictLines.length} YouTuber rules, ${result.noteLines.length} YouTuber notes, ${result.studyLines.length} our data`
    const have = new Map()
    for (const e of entries) {
      if (have.has(e.id)) problems.push(`${e.id} appears more than once`)
      have.set(e.id, e)
    }
    const groupOfId = new Map([...result.strictLines.map((l) => [l.split(' ')[0], 'YouTuber rule']), ...result.noteLines.map((l) => [l.split(' ')[0], 'YouTuber note']), ...result.studyLines.map((l) => [l.split(' ')[0], 'our-data rule'])])
    for (const id of wanted) if (!have.has(id)) problems.push(`${id} (${groupOfId.get(id)}) is on the ${step} checklist and has no entry`)
    for (const id of have.keys()) if (!wanted.includes(id)) problems.push(`${id} is not on the ${step} checklist`)
  }
  for (const p of problems) console.log(p)
  if (problems.length) process.exit(1)
  entries = reportVerdicts(bank, step, entries)
  console.log(`${file} covers the ${step} checklist (${counts})`)
  const n = { pass: 0, fail: 0, na: 0, waived: 0 }
  for (const e of entries) if (e.verdict in n) n[e.verdict]++
  console.log(`${n.pass} pass, ${n.fail} fail, ${n.na} na${n.waived ? `, ${n.waived} waived` : ''}`)
  if (entries.length && n.na > entries.length / 3) console.log(`warning: ${n.na} of ${entries.length} entries are na, more than a third; check they really do not apply`)
  console.log(failSummary(bank, step, entries))
}

function reportVerdicts(bank, step, entries) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) ?? process.cwd()
  const { config } = existsSync(join(root, 'video.json')) ? loadConfig(root, { lenient: true, failSoft: true }) : { config: {} }
  return effectiveVerdicts(bank, entries, { root, config, step })
}

function cmdSummary(bank, args) {
  const [step, file = join('rules', `${step}.json`)] = args
  if (!step) fail(USAGE)
  let entries
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`${file} cannot be read: ${e.message}. Run yt rules checklist ${step} and write it first`)
  }
  const problems = validate('rules-check', entries)
  if (problems.length) fail(`${file}: ${problems.join('; ')}`)
  console.log(failSummary(bank, step, reportVerdicts(bank, step, entries)))
}

function cmdRawCheck(files) {
  if (!files.length) fail(USAGE)
  let bad = 0
  let count = 0
  const perConcept = {}
  for (const file of files) {
    let lines
    try {
      lines = readFileSync(file, 'utf8').split('\n')
    } catch (e) {
      fail(`${file} cannot be read: ${e.message}`)
    }
    for (const p of checkRaw(lines)) {
      console.log(`${file}:${p.replace(/^line /, '')}`)
      bad++
    }
    for (const l of lines) {
      if (!l.trim()) continue
      count++
      try {
        const c = JSON.parse(l)?.concept
        if (typeof c === 'string') perConcept[c] = (perConcept[c] ?? 0) + 1
      } catch {}
    }
  }
  const per = Object.entries(perConcept).sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => `${c} ${n}`).join(', ')
  console.log(`${count} lines${per ? ` (${per})` : ''}, ${bad} problems`)
  if (bad) process.exit(1)
}

function videoRoot() {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('no video folder here (no video.json found)')
  return root
}

function cmdAddVideo(args) {
  const get = (n) => option(args, n)
  const kind = get('--kind')
  const p = { select: get('--select'), a: get('--a'), b: get('--b'), min: get('--min'), max: get('--max'), per: get('--per'), mode: get('--mode'), cutProps: get('--cut-props'), colours: get('--colours'), part: get('--part'), why: get('--why'), severity: get('--severity') }
  const [quote, ...extra] = args
  if (!kind) fail(USAGE, 2)
  if (extra.length) fail(`unexpected argument "${extra[0]}"`, 2)
  try {
    const r = addVideoRule(videoRoot(), kind, p, { quote })
    console.log(`added ${r.id} ${r.kind} (${r.date}) to rules/video-rules.json`)
    if (r.kind === 'manual') console.log('manual: yt doctor lists it as not enforced')
  } catch (e) {
    fail(e.message)
  }
}

function cmdListVideo() {
  const { rules, problems } = loadVideoRules(videoRoot())
  for (const p of problems) console.log(`problem: ${p}`)
  for (const r of rules) console.log(ruleLine(r))
  const c = manualCount(rules)
  console.log(`${rules.length ? `${c.manual} of ${c.total} rules are manual (not enforced)` : 'no video rules (yt rules add-video "<owner words>" --kind ...)'}`)
  if (problems.length) process.exit(1)
}

function cmdJudgment(rulesDir, args) {
  const stamp = option(args, '--stamp', false)
  const allowClaude = option(args, '--allow-claude', false)
  const why = option(args, '--why')
  const final = option(args, '--final', false) || isFinal()
  if (allowClaude && !(why ?? '').trim()) fail('--allow-claude needs --why "<reason>": the reason is recorded', 2)
  const json = option(args, '--json', false)
  const optionsFile = option(args, '--options')
  let set = option(args, '--set') ?? null
  const [step] = args
  if (!step || args.length > 1) fail(USAGE, 2)
  if (!isStep(step)) fail(`no step "${step}"`, 2)
  if (set && !optionsFile) fail('--set needs --options <file>: the options live in that file', 2)
  let optionList = null
  if (optionsFile) {
    const r = readOptionsFile(optionsFile)
    if (r.problems.length) fail(r.problems.join('\n'))
    optionList = r.options
    set = (set ?? basename(optionsFile, extname(optionsFile))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    if (!set) fail('give the set a name with --set', 2)
  }
  const rel = `judge/${step}${set ? `-${set}` : ''}.json`
  // the idea step can run before video.json exists: the folder it runs in holds judge/idea.json
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) ?? process.cwd()
  const { config } = existsSync(join(root, 'video.json')) ? loadConfig(root, { lenient: true, failSoft: true }) : { config: {} }
  if (stamp) {
    const r = stampJudgment({ root, config, step, set, optionList })
    if (r.problems.length) fail(r.problems.join('\n'))
    console.log(`stamped ${rel}: ${r.doc.options.length} options, stamp ${r.doc.stamp}`)
  }
  // the judge's text work is Codex's: a file with no Codex stamp warns, and stops a final when the judge role says codex
  const judgeFile = join(root, rel)
  if (allowClaude && existsSync(judgeFile)) {
    writeStamp(judgeFile, { engine: 'claude', allowed: true, why: why.trim(), model: null })
    console.log(`recorded: ${rel} made on Claude, allowed (${why.trim()})`)
  }
  const gate = existsSync(judgeFile) ? codexProblems({ file: judgeFile, rel, config, role: 'judge', final }) : { warn: [], stop: [] }
  for (const w of gate.warn) console.log(`warning: ${w}`)
  if (gate.stop.length) fail(gate.stop.join('\n'))
  const { problems, judgment } = stepCheck({ root, config, step, rulesDir, set, optionList })
  if (json) console.log(JSON.stringify({ step, set, state: judgment?.state ?? 'none', problems, options: judgment ? judgment.options.map((o) => ({ ...o, judged: judgment.byId.get(o.id) ?? null })) : [] }, null, 2))
  else {
    console.log(`yt rules judgment ${step}${set ? ` (${set})` : ''}: ${judgment ? judgment.state : 'no options to judge'}${judgment?.doc ? ` (${judgment.doc.judge.model}, ${judgment.doc.judge.at})` : ''}`)
    if (judgment) for (const l of judgmentLines(judgment)) console.log(l)
    for (const p of problems) console.log(`  problem: ${p}`)
    if (!problems.length) console.log('  passed')
  }
  if (problems.length) process.exit(1)
}

function cmdWaive(args) {
  const quote = option(args, '--quote')
  const [step, id, rule] = args
  if (!step || !id || !rule || args.length > 3 || quote === undefined) fail('usage: yt rules waive <step> <option-id> <rule-id> --quote "<what the owner said>"', 2)
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) ?? process.cwd()
  try {
    const w = addWaiver(root, { step, option: id, rule, quote })
    console.log(`waived ${w.rule} on ${w.step} ${w.option} (${w.at}): "${w.quote}"; it holds for the options derived from it`)
  } catch (e) {
    fail(e.message, 2)
  }
}

function cmdWaivers(args) {
  const i = args.indexOf('--remove')
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) ?? process.cwd()
  if (i >= 0) {
    const [step, option, rule] = args.slice(i + 1)
    if (!step || !option || !rule) fail('usage: yt rules waivers --remove <step> <option-id> <rule-id>', 2)
    if (!removeWaiver(root, { step, option, rule })) fail(`no waiver of ${rule} on ${step} ${option}`)
    console.log(`took back the waiver of ${rule} on ${step} ${option}`)
    return
  }
  const all = readWaivers(root).filter((w) => !args[0] || w.step === args[0])
  if (!all.length) console.log('no waivers')
  for (const w of all) console.log(`${w.step} ${w.option} ${w.rule}  ${w.at}  "${w.quote}"`)
}

const args = process.argv.slice(2)
const dir = option(args, '--rules-dir') ?? RULES_DIR
const [sub, ...rest] = args
if (!sub) fail(USAGE, 2)
if (sub === 'raw-check') {
  cmdRawCheck(rest)
  process.exit(0)
}
if (sub === 'helper') {
  const voice = option(rest, '--voice', false)
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { /* outside a video: the foundation rules only */ }
  const file = root ? join(root, rtPaths().instructionsFileName) : null
  const instructions = file && existsSync(file) ? readFileSync(file, 'utf8') : null
  let videoJson = null
  try { if (root) videoJson = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8')) } catch { /* no or broken video.json: no extra files */ }
  process.stdout.write(helperRules({ root: root ?? FOUNDATION_ROOT, instructions, videoJson, foundationRoot: FOUNDATION_ROOT, voice: Boolean(voice) }))
  process.exit(0)
}
if (sub === 'add-video') {
  cmdAddVideo(rest)
  process.exit(0)
}
if (sub === 'list-video') {
  cmdListVideo()
  process.exit(0)
}
if (sub === 'waive') {
  cmdWaive(rest)
  process.exit(0)
}
if (sub === 'waivers') {
  cmdWaivers(rest)
  process.exit(0)
}
if (sub === 'judgment') {
  cmdJudgment(dir, rest)
  process.exit(0)
}
if (!['checklist', 'show', 'list', 'lint', 'render', 'cite-check', 'check', 'summary'].includes(sub)) fail(`unknown subcommand "${sub}". ${USAGE}`, 2)
if (!existsSync(dir)) fail(`no bank folder at ${dir}`)
const bank = loadBank(dir)
for (const p of bank.problems) console.error(`yt rules: bank problem: ${p}`)
if (sub === 'checklist') cmdChecklist(bank, rest)
else if (sub === 'show') cmdShow(bank, rest)
else if (sub === 'lint') cmdLint(bank, rest)
else if (sub === 'render') cmdRender(bank, rest)
else if (sub === 'cite-check') cmdCiteCheck(bank, rest)
else if (sub === 'check') cmdCheck(bank, rest)
else if (sub === 'summary') cmdSummary(bank, rest)
else cmdList(bank, rest)
