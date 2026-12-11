// yt voice style list [--json]                          every voice style: id, title, speed, bank size, source
// yt voice style show [<id>] [--json]                    one style and the full path of each of its files (no id: the video's)
// yt voice style pick <id> --words "<owner's words>"     the owner's pick: voice.style and voice.styleWhy in video.json
// yt voice style new <id> --title "<title>" [--category "<words>"] [--about "<words>"] [--wpm 150-170]
//                                                        a new style folder with stubs, and its data folder for the research
// yt voice style check [<id>]                            a style is finished and clean (no id: every style)
// A style is voice-styles/<id>/ (no quotes) plus <outputBase>/voice-styles/<id>/ (bank.json, research/). See lib/styles.mjs
// and docs/how-to/pick-a-voice-style.md, docs/how-to/make-a-voice-style.md.
import { judgmentStatus, pickProblem } from '../rules/lib/judgment.mjs'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { findBannedWord, findEmDashes } from '../core/lib/text-rules.mjs'
import { validate } from '../core/lib/validate.mjs'
import { loadBank } from './lib/bank.mjs'
import { loadPassages, passageCounts } from './lib/passages.mjs'
import { ID, listStyles, PARTS, readStyle, STYLES_DIR, styleFiles, videoStyle } from './lib/styles.mjs'
import { localDate } from '../core/lib/local-date.mjs'

export const USAGE = 'usage: yt voice style list [--json] | show [<id>] [--json] | pick <id> --words "<the owner\'s words>" | new <id> --title "<title>" [--category "<words>"] [--about "<words>"] [--wpm 150-170] | check [<id>]'
/** What a fresh style's files say until the skill writes them; check refuses them. */
export const STUB = 'Not written yet: yt:voice-style writes this from the research.'
/** wpm.why until the owner confirms the speed; check refuses it. */
export const PENDING = 'not confirmed by the owner yet'

const fail = (msg, exit = 1) => Object.assign(new Error(msg), { exit })

function opt(args, name) {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  const v = args[i + 1]
  if (v === undefined || v.startsWith('--')) throw fail(`${name} needs a value`, 2)
  return v
}

/** The video folder and its config, or nulls outside one. A config that does not load is thrown as one line. */
function where({ cwd, env }) {
  const root = resolveProjectRoot({ cwd, env })
  if (!root) return { root: null, config: null }
  try {
    return { root, config: loadConfig(root).config }
  } catch (e) {
    throw fail(e.message)
  }
}

function bankCount(file) {
  if (!existsSync(file)) return { n: null, problem: null }
  try {
    return { n: loadBank(file).length, problem: null }
  } catch (e) {
    return { n: null, problem: e.message }
  }
}

const outputBaseOf = (config, home) => config?.paths?.outputBase ?? loadConfig(null, home ? { home } : undefined).config.paths.outputBase
const speed = (w) => (w.min ? `${w.min}-${w.max} wpm` : `up to ${w.max} wpm`)
const sourceLine = (s) => [s.videos != null ? `${s.videos} videos` : null, s.channels != null ? `${s.channels} channels` : null, s.made].filter(Boolean).join(', ')

function list(args, ctx, fr) {
  const { root, config } = where(ctx)
  const current = config ? videoStyle({ root, config, foundationRoot: fr }).id : null
  const base = outputBaseOf(config)
  const rows = listStyles({ foundationRoot: fr }).map(({ id, style, problems }) => {
    if (!style) return { id, problem: problems[0] }
    const bank = bankCount(styleFiles(style, { foundationRoot: fr, outputBase: base }).bank)
    return { id, title: style.title, wpm: style.wpm, bank: bank.n, source: style.source, current: id === current }
  })
  if (args.includes('--json')) return ctx.out(JSON.stringify(rows, null, 2))
  if (!rows.length) return ctx.out(`no voice styles in ${join(fr, STYLES_DIR)}`)
  for (const r of rows) {
    if (r.problem) ctx.out(`  ${r.id}  broken: ${r.problem}`)
    else ctx.out(`${r.current ? '*' : ' '} ${r.id}  ${r.title}  ${speed(r.wpm)}  ${r.bank === null ? 'no bank yet' : `bank ${r.bank}`}  ${sourceLine(r.source)}`)
  }
}

function show(args, ctx, fr) {
  const id = args.find((a) => !a.startsWith('--'))
  const { root, config } = where(ctx)
  let style
  let how = null
  if (id) style = readStyle(id, { foundationRoot: fr })
  else {
    if (!config) throw fail('run it in a video folder, or name a style: yt voice style show <id>')
    const s = videoStyle({ root, config, foundationRoot: fr })
    if (!s.style) throw fail(s.note ?? 'this video has no voice style')
    style = s.style
    how = s.source === 'picked' ? `this video picked ${s.id}` : s.note
  }
  const files = styleFiles(style, { foundationRoot: fr, outputBase: outputBaseOf(config) })
  const bank = bankCount(files.bank)
  if (args.includes('--json')) return ctx.out(JSON.stringify({ ...style, how, files, bankSize: bank.n }, null, 2))
  const w = style.wpm
  const src = style.source
  const lines = [
    `${style.id}: ${style.title}`,
    ...(how ? [how] : []),
    `for: ${style.about}`,
    `speed: ${w.min ? `${w.min} to ${w.max}` : `up to ${w.max}`} words a minute (${w.why})`,
    `source: ${[src.category, sourceLine(src), src.words ? `${src.words} words` : null].filter(Boolean).join(', ')}`,
    ...(src.notes ? [`  ${src.notes}`] : []),
    ...(src.measured ?? []).map((m) => `  ${m.channel}: ${[m.videos != null ? `${m.videos} videos` : null, m.wpm != null ? `${m.wpm} wpm` : null, m.wordsPerSentence != null ? `${m.wordsPerSentence} words a sentence` : null, m.firstPerson != null ? `I ${m.firstPerson} per 1,000` : null, m.energy].filter(Boolean).join(', ')}`),
    'files:',
    ...[...PARTS, 'bank', 'passages', 'calibration', 'research'].map((k) => {
      const f = files[k]
      const note = !existsSync(f) ? ' (missing)' : k === 'bank' ? (bank.problem ? ` (broken: ${bank.problem})` : ` (${bank.n} entries)`) : ''
      return `  ${k.padEnd(9)} ${f}${note}`
    }),
  ]
  for (const l of lines) ctx.out(l)
}

function pick(args, ctx, fr) {
  const id = args[0]
  if (!id || id.startsWith('--')) throw fail(USAGE, 2)
  const words = opt(args, '--words')?.trim()
  if (!words) throw fail('the pick is the owner\'s: yt voice style pick <id> --words "<their words>"')
  const { root, config } = where(ctx)
  if (!root) throw fail('run it in a video folder (no video.json found)')
  if (config.voice?.mode === 'none') throw fail('voice.mode is none: this video has no voice to style')
  readStyle(id, { foundationRoot: fr })
  // the judge scores the styles before the owner sees them: a dropped one is refused, an unjudged list is said
  const judged = judgmentStatus({ root, config, step: 'style', foundationRoot: fr })
  if (judged.dropped.has(id)) throw fail(`${id} was dropped by the judge (${(judged.byId.get(id)?.fails ?? []).map((f) => f.id).join(', ')}); ask the owner again`)
  const unjudged = pickProblem(judged, id)
  if (unjudged) ctx.out(`warning: ${unjudged}`)
  const before = videoStyle({ root, config, foundationRoot: fr })
  const file = join(root, 'video.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const day = localDate(ctx.now)
  raw.voice = { ...(raw.voice ?? {}), style: id, styleWhy: `owner, ${day}: "${words}"` }
  const bad = validate('video', raw)
  if (bad.length) throw fail(bad.slice(0, 4).join('\n'))
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`)
  ctx.out(`voice.style is ${id} (${raw.voice.styleWhy})`)
  if (before.id !== id && existsSync(join(root, 'voice-draft.json'))) ctx.out(`voice-draft.json was written with ${before.id ?? 'the channel\'s own voice files'}: ask the script writer for new versions if it should sound like ${id}`)
}

function parseWpm(v) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(v ?? '')
  if (!m) throw fail('--wpm is a range like 150-170, or a top speed like 170', 2)
  const [a, b] = [Number(m[1]), m[2] ? Number(m[2]) : null]
  return b === null ? { max: a } : { min: Math.min(a, b), max: Math.max(a, b) }
}

function create(args, ctx, fr) {
  const id = args[0]
  if (!id || id.startsWith('--')) throw fail(USAGE, 2)
  if (!ID.test(id)) throw fail(`"${id}" is not a style id (lower case words joined by -)`)
  const title = opt(args, '--title')
  if (!title) throw fail('a new style needs --title "<title>"', 2)
  const dir = join(fr, STYLES_DIR, id)
  if (existsSync(join(dir, 'style.json'))) throw fail(`voice style "${id}" is already there (${dir})`)
  const category = opt(args, '--category')
  const wpm = { ...parseWpm(opt(args, '--wpm') ?? '150-170'), why: PENDING }
  const style = {
    id, title,
    about: opt(args, '--about') ?? `Videos about ${category ?? title.toLowerCase()}.`,
    wpm,
    source: { made: localDate(ctx.now), ...(category ? { category } : {}) },
  }
  const bad = validate('voice-style', style)
  if (bad.length) throw fail(bad.join('\n'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'style.json'), `${JSON.stringify(style, null, 2)}\n`)
  const heads = { 'rules.md': 'how the voice talks', 'moves.md': 'the moves the writer bends', 'patterns.md': 'what the narrators do, measured' }
  for (const [f, what] of Object.entries(heads)) writeFileSync(join(dir, f), `# ${title}: ${what}\n\n${STUB}\n`)
  const { config } = where(ctx)
  const research = join(outputBaseOf(config), STYLES_DIR, id, 'research')
  mkdirSync(join(research, 'caps'), { recursive: true })
  ctx.out(`made ${dir} (style.json, rules.md, moves.md, patterns.md)`)
  ctx.out(`research goes in ${research}; the bank in ${join(outputBaseOf(config), STYLES_DIR, id, 'bank.json')}`)
}

/** { errors, warnings, bank } for one style. */
export function checkStyle(id, { foundationRoot = FOUNDATION_ROOT, outputBase }) {
  const errors = []
  const warnings = []
  let style
  try {
    style = readStyle(id, { foundationRoot })
  } catch (e) {
    return { errors: e.message.split('\n'), warnings, bank: null, passages: null }
  }
  let files
  try {
    files = styleFiles(style, { foundationRoot, outputBase })
  } catch (e) {
    return { errors: [e.message], warnings, bank: null, passages: null }
  }
  if (style.wpm.why === PENDING) errors.push('wpm is not confirmed by the owner yet: ask them, then write their range and words in wpm.why')
  if (style.wpm.min && style.wpm.min > style.wpm.max) errors.push(`wpm.min ${style.wpm.min} is over wpm.max ${style.wpm.max}`)
  const texts = [['style.json', join(files.dir, 'style.json')], ...PARTS.map((p) => [p, files[p]])]
  for (const [part, f] of texts) {
    const name = relative(foundationRoot, f)
    if (!existsSync(f)) {
      if (part === 'rules' || part === 'moves') errors.push(`no ${name}`)
      else if (part !== 'style.json') warnings.push(`no ${name}`)
      continue
    }
    const text = readFileSync(f, 'utf8')
    if (text.includes(STUB)) errors.push(`${name} is still the stub`)
    if (findBannedWord(text).length) errors.push(`${name} names the runtime's vendor; this repo's commits can't`)
    if (findEmDashes(text).length) errors.push(`${name} has an em-dash`)
    if (part === 'lexicon') errors.push(...lexiconProblems(text).map((p) => `${name}: ${p}`))
  }
  const bank = bankCount(files.bank)
  if (bank.problem) errors.push(bank.problem)
  else if (bank.n === null) warnings.push(`no bank yet at ${files.bank}`)
  else if (style.situations?.length) {
    const have = new Map()
    for (const e of loadBank(files.bank)) have.set(e.situation, (have.get(e.situation) ?? 0) + 1)
    const off = [...have.keys()].filter((s) => !style.situations.includes(s))
    if (off.length) warnings.push(`bank situations not in the style's list: ${off.join(', ')}`)
    const empty = style.situations.filter((s) => !have.has(s))
    if (empty.length) warnings.push(`situations with no bank entries yet: ${empty.join(', ')}`)
  }
  const passages = passagesCheck(files.passages, errors, warnings)
  calibrationCheck(files.calibration, errors, warnings)
  return { errors, warnings, bank: bank.n, passages }
}

/** The passage bank: an error when it is broken, a warning when it is missing or thin. Returns its size or null. */
function passagesCheck(file, errors, warnings) {
  if (!existsSync(file)) {
    warnings.push(`no passage bank yet at ${file}: yt voice measure passages <caps> --out ${file}`)
    return null
  }
  let list
  try {
    list = loadPassages(file)
  } catch (e) {
    errors.push(e.message)
    return null
  }
  const held = list.filter((p) => p.holdout).length
  if (list.length - held < 20) warnings.push(`only ${list.length - held} passages for the writer; 20 or more is better`)
  if (held < 6) warnings.push(`only ${held} passages held out for the judge; 6 or more is needed for a pack`)
  const miss = ['setup', 'failure', 'turn', 'comeback', 'verdict', 'ending'].filter((s) => !passageCounts(list)[s])
  if (miss.length) warnings.push(`no passages for: ${miss.join(', ')}`)
  return list.length
}

/** The calibration set (scripted voice-overs read aloud, for the fair test's calibration group): a warning when missing or thin. */
function calibrationCheck(file, errors, warnings) {
  if (!existsSync(file)) {
    warnings.push(`no calibration set yet at ${file}: 3 to 5 videos whose voice-over is a script read aloud, then yt voice measure passages <their caps> --out ${file}`)
    return
  }
  let list
  try {
    list = loadPassages(file)
  } catch (e) {
    errors.push(e.message)
    return
  }
  if (new Set(list.map((p) => p.video)).size < 3) warnings.push(`the calibration set has ${new Set(list.map((p) => p.video)).size} videos; 3 to 5 is better`)
}

/** What is wrong with a lexicon.json: { field: { channels, videos, words }, markers: { group: { marker: per 1,000 } }, ngrams? }. */
export function lexiconProblems(text) {
  let lex
  try {
    lex = JSON.parse(text)
  } catch (e) {
    return [`not valid JSON: ${e.message}`]
  }
  const out = []
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  if (!lex?.field || !['channels', 'videos', 'words'].every((k) => num(lex.field[k]))) out.push('field needs channels, videos and words as numbers')
  if (!lex?.markers || typeof lex.markers !== 'object') out.push('no markers')
  else for (const [g, m] of Object.entries(lex.markers)) for (const [k, v] of Object.entries(m ?? {})) if (!num(v)) out.push(`markers.${g}.${k} is not a number`)
  return out
}

function check(args, ctx, fr) {
  const id = args[0]
  const { config } = where(ctx)
  const ids = id ? [id] : listStyles({ foundationRoot: fr }).map((s) => s.id)
  let bad = 0
  for (const one of ids) {
    const r = checkStyle(one, { foundationRoot: fr, outputBase: outputBaseOf(config) })
    if (r.errors.length) bad++
    const w = r.warnings.length ? `, ${r.warnings.length} warning${r.warnings.length > 1 ? 's' : ''}` : ''
    ctx.out(`${one}: ${r.errors.length ? `${r.errors.length} problem${r.errors.length > 1 ? 's' : ''}` : 'ok'}${r.bank !== null ? `, bank ${r.bank}` : ''}${r.passages !== null ? `, passages ${r.passages}` : ''}${w}`)
    for (const e of r.errors) ctx.out(`  ${e}`)
    for (const e of r.warnings) ctx.out(`  warning: ${e}`)
  }
  return bad ? 1 : 0
}

/** The command. Returns the exit code; a refusal is thrown with .exit. */
export function main(argv, { cwd = process.cwd(), env = process.env, foundationRoot = FOUNDATION_ROOT, now = Date.now(), out = console.log, err = console.error } = {}) {
  const [sub, ...rest] = argv
  const ctx = { cwd, env, now, out, err }
  const run = { list, show, pick, new: create, check }[sub]
  if (!run) throw fail(USAGE, 2)
  return run(rest, ctx, foundationRoot) ?? 0
}

export function runStyle(argv) {
  try {
    process.exitCode = main(argv)
  } catch (e) {
    console.error(`yt voice style: ${e.message}`)
    process.exitCode = e.exit ?? 1
  }
}
