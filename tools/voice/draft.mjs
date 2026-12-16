// yt voice live [...]: the default way to draft the lines (live.mjs)
// yt voice factcheck [voice-draft.json] [--fix]: the draft against the beats' facts (factcheck.mjs)
// yt voice bank [--part N | --situation <name>] | sheet [cut.json] | lint [voice-draft.json] | spoken [voice-draft.json] | pick [voice-draft.json] [--port N] | talk | pass | swap
// The steps before a recording: the phrase bank, the sheet (the writer's in lines mode, a talking sheet in free mode), the
// warnings about a draft and the page the owner picks on (pick.mjs). None of them touches cut.json. See docs/how-to/draft-the-voice.md.
import { keptCutLines, keptOffStyle, offStyleVersions, restyleCommand, ruleIn } from './lib/style-gate.mjs'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { localDate } from '../core/lib/local-date.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { ownerLines } from '../roughcut/lib/voice-source.mjs'
import { termsOf } from '../core/lib/speech.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { bankFile, bankText, loadBank } from './lib/bank.mjs'
import { draftProblems, lintDraft, lintLines } from './lib/draft.mjs'
import { factProblems, sampleFrom, sheetBeats, sheetText } from './lib/sheet.mjs'
import { shortRefusal } from './lib/short-guard.mjs'
import { pickedCutLines, withNightPick } from './lib/pick.mjs'
import { SOFT_LINT } from './lib/auto.mjs'
import { allVerdicts } from './lib/verdict-run.mjs'
import { hardHits } from './lib/verdicts.mjs'
import { loadPassages, passagesText } from './lib/passages.mjs'
import { spokenReport, spokenTargets, trackLines } from './lib/spoken.mjs'
import { pictureReport } from './lib/picture.mjs'
import { styleFiles, videoStyle } from './lib/styles.mjs'
import { loadAllowed } from './lib/quotes.mjs'

function fail(msg) {
  console.error(`yt voice: ${msg}`)
  process.exit(1)
}

/** Runs fn and turns a thrown error into one line and exit 1. */
function orFail(fn) {
  try {
    return fn()
  } catch (e) {
    return fail(e.message)
  }
}

function project() {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  return { root, config: loadConfigOrExit(root, 'yt voice').config }
}

function readJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

/**
 * The video's voice style (lib/styles.mjs). need: bank and sheet refuse a new video with no pick; every command refuses a
 * pick that is not a style. A video drafted before styles reads as its channel's and says so on stderr.
 */
function styleFor({ root, config }, { need = false } = {}) {
  const s = videoStyle({ root, config })
  if (s.source === 'unknown' || (need && s.source === 'none')) fail(s.note)
  if (s.source === 'before') console.error(s.note)
  return s
}

/** Words a second of room per beat: the style's top speed, or the old default. */
const roomOf = (s) => (s.style ? s.style.wpm.max / 60 : undefined)

/** The owner's spoken sample: from the style's rules, else the channel's voice.md. */
function sampleOf(p, s) {
  const files = [s.style ? styleFiles(s.style, { outputBase: p.config.paths.outputBase }).rules : null, join(FOUNDATION_ROOT, 'channels', p.config.channel.id, 'voice.md')]
  for (const f of files) if (f && existsSync(f)) {
    const sample = sampleFrom(readFileSync(f, 'utf8'))
    if (sample) return sample
  }
  return null
}

/** The beats of a cut with their facts; stops on a broken facts file. */
function loadBeats({ root, config }, cutFile, cmd, { wordsPerSec } = {}) {
  const noShort = shortRefusal(cutFile, root, cmd)
  if (noShort) fail(noShort)
  if (!existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const raw = readJson(cutFile, 'the cut list')
  const factsFile = join(root, 'voice-facts.json')
  const facts = existsSync(factsFile) ? readJson(factsFile, 'the facts') : {}
  const bad = validate('voice-facts', facts)
  if (bad.length) fail(bad.join('\n'))
  const beats = orFail(() => sheetBeats(raw, config, facts, { wordsPerSec }))
  return { beats, problems: factProblems(facts, beats.map((b) => b.label)) }
}

export function runBank(args) {
  const p = project()
  const { config } = p
  const s = styleFor(p, { need: true })
  const situations = s.style?.situations ?? []
  const usage = 'usage: yt voice bank [--part N | --situation <name>] | yt voice bank --passages [--situation <name>]'
  if (args[0] === '--passages') {
    if (args.length > 3 || (args.length > 1 && (args[1] !== '--situation' || args[2] === undefined))) fail(usage)
    if (!s.style) fail('the passages are a voice style\'s: this video has none picked')
    const file = styleFiles(s.style, { outputBase: config.paths.outputBase }).passages
    return console.log(orFail(() => passagesText(loadPassages(file), { situation: args[2] ?? null })))
  }
  const [flag, value, ...more] = args
  if (more.length || (flag !== undefined && (!['--part', '--situation'].includes(flag) || value === undefined))) fail(usage)
  const opt = { situations, ...(flag === '--part' ? { part: Number(value) } : flag === '--situation' ? { situation: value } : {}) }
  console.log(orFail(() => bankText(loadBank(bankFile(config)), opt)))
}

export function runSheet(args) {
  if (args.length > 1 || args[0]?.startsWith('--')) fail('usage: yt voice sheet [cut.json]')
  const p = project()
  const s = styleFor(p, { need: true })
  const { beats, problems } = loadBeats(p, resolve(p.root, expandHome(args[0] ?? 'cut.json')), 'sheet', { wordsPerSec: roomOf(s) })
  const sample = sampleOf(p, s)
  const free = isFree(p.config)
  const dir = join(p.config.paths.output, 'audio')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'voice-sheet.md')
  writeFileSync(file, sheetText(beats, { free, sample }))
  for (const w of problems) console.log(`warning: ${w}`)
  console.log(`wrote ${file}: ${beats.length} beats, ${free ? 'a talking sheet (free mode)' : 'the writer\'s sheet (lines mode)'}`)
  const bare = beats.filter((b) => !b.facts.length && !b.ownSound && !b.covered).map((b) => b.label)
  if (bare.length) console.log(`no facts: ${bare.join(', ')}`)
}

/** The style's spoken targets (lib/spoken.mjs), or null: no picked style, or a style with no lexicon.json. */
function spokenFor(p, s) {
  if (!s.style) return null
  const file = styleFiles(s.style, { outputBase: p.config.paths.outputBase }).lexicon
  return existsSync(file) ? spokenTargets(readJson(file, 'the lexicon'), s.style.spoken) : null
}

/** The style's passage bank, or null: no style, or none made yet. A broken one is said. */
function passagesFor(p, s) {
  if (!s.style) return null
  const file = styleFiles(s.style, { outputBase: p.config.paths.outputBase }).passages
  return existsSync(file) ? orFail(() => loadPassages(file)) : null
}

/** The voice draft, checked: it exits on a missing, invalid or inconsistent one. */
function loadDraft(p, args) {
  const file = resolve(p.root, expandHome(args[0] ?? 'voice-draft.json'))
  if (!existsSync(file)) fail(`no voice draft at ${file}`)
  const draft = readJson(file, 'the voice draft')
  return { draft, file }
}

export function runSpoken(args) {
  if (args.length > 1 || args[0]?.startsWith('--')) fail('usage: yt voice spoken [voice-draft.json]')
  const p = project()
  const { draft } = loadDraft(p, args)
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) fail(wrong.join('\n'))
  const s = styleFor(p)
  if (!s.style) fail(`${s.note ?? 'no voice style'}: the spoken check needs a style with a lexicon`)
  const targets = spokenFor(p, s)
  if (!targets) return console.log(`${s.id} has no lexicon, so no spoken check`)
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'spoken', { wordsPerSec: roomOf(s) })
  console.log(spokenReport(trackLines(draft, beats), targets, { style: s.id }))
}

export function runLint(args) {
  if (args.length > 1 || args[0]?.startsWith('--')) fail('usage: yt voice lint [voice-draft.json | lines.json]')
  const p = project()
  const { draft } = loadDraft(p, args)
  const s = styleFor(p)
  // A guide lines file: by-ear, pace and the style's picture wording checks.
  if (Array.isArray(draft?.lines) && !draft.beats) {
    const found = lintLines(draft.lines, { quotes: loadAllowed(p.root), ear: p.config.story?.thresholds, maxWpm: s.source === 'picked' ? s.style.wpm.max : p.config.audio?.maxWpm, picture: s.style?.picture, quotes: loadAllowed(p.root) })
    console.log(pictureReport(draft.lines, s.style?.picture))
    for (const w of found) console.log([w.slug ?? (w.n != null ? `line ${w.n}` : null), `${w.id}: ${w.detail}`].filter(Boolean).join(' '))
    console.log(`${found.length} warning${found.length === 1 ? '' : 's'} on ${draft.lines.length} line${draft.lines.length === 1 ? '' : 's'}`)
    return
  }
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) fail(wrong.join('\n'))
  const { beats, problems } = loadBeats(p, join(p.root, 'cut.json'), 'lint', { wordsPerSec: roomOf(s) })
  const f = bankFile(p.config)
  const bank = existsSync(f) ? orFail(() => loadBank(f)) : null
  const found = lintDraft({ draft, beats, bank, opening: p.config.speech?.opening, ear: p.config.story?.thresholds, speech: p.config.speech, terms: termsOf(p.config.voice), spoken: spokenFor(p, s), passages: passagesFor(p, s), picture: s.style?.picture, quotes: loadAllowed(p.root) })
  console.log(pictureReport(trackLines(draft, beats), s.style?.picture))
  for (const w of problems) console.log(`warning: ${w}`)
  const at = new Map(beats.map((b) => [b.label, fmtTimeline(b.start)]))
  for (const w of found) console.log([w.beat ? at.get(w.beat) ?? `"${w.beat}"` : null, w.version, `${w.id}: ${w.detail}`].filter(Boolean).join(' '))
  const n = draft.beats.reduce((a, b) => a + b.versions.length, 0)
  console.log(`${found.length} warning${found.length === 1 ? '' : 's'} on ${n} version${n === 1 ? '' : 's'}`)
  // every line an agent writes is made by yt voice live in the video's style (owner, 2026-12-14); the owner's own words are exempt
  const off = offStyleVersions(draft, ruleIn(p.root, p.config))
  const kept = keptOffStyle(draft, ruleIn(p.root, p.config))
  for (const k of kept) console.log(`kept by the owner: ${at.get(k.label) ?? ''} "${k.label}" ${k.version} is off style, kept (${k.date}: "${k.words}")`.replace(/: {2}/, ': '))
  for (const k of keptCutLines(draft, ruleIn(p.root, p.config))) console.log(`kept by the owner: ${at.get(k.label) ?? ''} "${k.label}" the cut's own line is off style, kept (${k.date}: "${k.words}")`.replace(/: {2}/, ': '))
  for (const x of off) console.log(`error: ${at.get(x.label) ?? ''} "${x.label}" ${x.id} is ${x.why}; fix: ${restyleCommand([x.label])}`.replace(/error:  /, 'error: '))
  if (off.length) {
    console.log(`${off.length} error${off.length === 1 ? '' : 's'}: version${off.length === 1 ? '' : 's'} not in the style "${ruleIn(p.root, p.config).style}"; fix them all with ${restyleCommand([...new Set(off.map((x) => x.label))])}`)
    process.exitCode = 1
  }
}

export async function runPick(args) {
  await (await import('./pick.mjs')).runPickPage(args, { fail, project, loadBeats, styleFor, roomOf })
}

/** yt voice picks: the picked lines as the cut needs them (a live line over several beats is a voiceSpan on its first beat). --night: an overnight build's night picks too, each marked night: true. */
export function runPicks(args) {
  const night = args.includes('--night')
  args = args.filter((a) => a !== '--night')
  if (args.length > 1 || args[0]?.startsWith('--')) fail('usage: yt voice picks [voice-draft.json] [--night]')
  const p = project()
  const { draft } = loadDraft(p, args)
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) fail(wrong.join('\n'))
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'picks')
  const { lines, problems } = pickedCutLines(draft, beats, { night })
  console.log(JSON.stringify({ lines }, null, 2))
  for (const w of problems) console.error(`warning: ${w}`)
}

const NIGHT_USAGE = 'usage: yt voice night-pick <beat label> <version id> --night <night folder> --words "<the owner\'s standing words>" [--score N] [voice-draft.json]'

/**
 * yt voice night-pick: an overnight build takes the top-scored version for a beat the owner has not picked, under the owner's
 * standing words (owner, 2026-12-13). Only from a running night (its folder has state.json and is not finished). The owner's
 * pick, or any answer of theirs on yt voice pick, replaces it.
 */
export function runNightPick(args) {
  const opt = (name) => {
    const i = args.indexOf(name)
    if (i < 0) return undefined
    const v = args[i + 1]
    if (v === undefined || v.startsWith('--')) fail(NIGHT_USAGE)
    args = args.filter((_, k) => k !== i && k !== i + 1)
    return v
  }
  const nightDir = opt('--night')
  const words = opt('--words')
  const score = opt('--score')
  if (!nightDir || !words || args.length < 2 || args.length > 3 || args.some((a) => a.startsWith('--'))) fail(NIGHT_USAGE)
  if (score !== undefined && !Number.isFinite(Number(score))) fail('--score needs a number')
  const stateFile = join(resolve(expandHome(nightDir)), 'state.json')
  const state = existsSync(stateFile) ? orFail(() => JSON.parse(readFileSync(stateFile, 'utf8'))) : null
  if (!state) fail(`${nightDir} is not a night folder (no state.json): a night pick is made only during an overnight build`)
  if (state.finished) fail(`the night in ${nightDir} is finished: picks after it are the owner's`)
  const p = project()
  if (isFree(p.config)) fail('night-pick is for lines mode; in free mode the owner talks over the picture')
  const [label, picked, file] = args
  const { draft, file: draftFile } = loadDraft(p, file ? [file] : [])
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'picks')
  const out = orFail(() => withNightPick(draft, { label, picked, words, night: resolve(expandHome(nightDir)), score: score === undefined ? undefined : Number(score), at: new Date().toISOString() }, beats))
  const after = validate('voice-draft', out)
  if (after.length) fail(after[0])
  const part = `${draftFile}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(out, null, 2)}\n`)
  renameSync(part, draftFile)
  console.log(`night pick: "${label}" takes ${picked} under the owner's words "${words.replace(/\s+/g, ' ').trim()}"; the owner can swap it with yt voice pick`)
}

const helpers = { fail, project, loadBeats }
export const runTalk = async (args) => (await import('./pass.mjs')).runTalk(args, helpers)
export const runSwap = async (args) => (await import('./pass.mjs')).runSwap(args, helpers)
export const runPass = async (args) => (await import('./pass.mjs')).runPass(args, helpers)
export const runPace = async (args) => (await import('./pace.mjs')).runPace(args, helpers)
export const runLive = async (args) => (await import('./live.mjs')).runLive(args, { ...helpers, styleFor, roomOf, sampleOf, passagesFor })
export const runFactcheck = async (args) => (await import('./factcheck.mjs')).runFactcheck(args, { fail, project })
export const runJudge = async (args) => (await import('./judge.mjs')).runJudge(args, { ...helpers, styleFor })

/** The lint gate of yt voice auto: Map(label -> Map(version id -> why)) of the versions lint or the style refuses. Soft findings stay. */
function lintOf(p, s, draft, beats) {
  const f = bankFile(p.config)
  const bank = existsSync(f) ? orFail(() => loadBank(f)) : null
  const found = lintDraft({ draft, beats, bank, opening: p.config.speech?.opening, ear: p.config.story?.thresholds, speech: p.config.speech, terms: termsOf(p.config.voice), spoken: spokenFor(p, s), passages: passagesFor(p, s), picture: s.style?.picture, quotes: loadAllowed(p.root) })
  const out = new Map()
  const drop = (label, id, why) => {
    if (!label || !id) return
    if (!out.has(label)) out.set(label, new Map())
    out.get(label).set(id, why)
  }
  for (const w of found) if (!SOFT_LINT.has(w.id)) drop(w.beat, w.version, `${w.id}: ${w.detail}`)
  for (const x of offStyleVersions(draft, ruleIn(p.root, p.config))) drop(x.label, x.id, `off style: ${x.why}`)
  const verdicts = allVerdicts(p.root, p.config)
  for (const d of draft.beats) for (const ver of d.versions) if (d.picked !== ver.id && hardHits(ver.text, verdicts).length) drop(d.label, ver.id, 'the owner rejected this line (unclear or untrue)')
  return out
}

/** The voice style's rules and the owner's sample, for the "spoken" judge. */
function rulesTextOf(p, s) {
  const files = s.style ? styleFiles(s.style, { outputBase: p.config.paths.outputBase }) : null
  const parts = [files?.rules && existsSync(files.rules) ? readFileSync(files.rules, 'utf8') : '', existsSync(join(FOUNDATION_ROOT, 'channels', p.config.channel.id, 'voice.md')) ? readFileSync(join(FOUNDATION_ROOT, 'channels', p.config.channel.id, 'voice.md'), 'utf8') : '']
  return parts.filter(Boolean).join('\n\n')
}
const VERDICT_USAGE = 'usage: yt voice verdict <beat label | "line"> like|reject "<the owner\'s words>" | yt voice verdict --seed | yt voice verdict --list'

/**
 * yt voice verdict: the owner's gold lines and rejects (owner, 2026-12-15). unclear and untrue are hard rejects, the line never
 * comes back; flat and funny are one vote each. Stored in voice-verdicts.json (video) and the channel's file.
 */
const KEEP_USAGE = 'usage: yt voice keep --all-picked --words "<the owner\'s words>" | yt voice keep --beats <label,...> --words "<the owner\'s words>"'

/** yt voice keep: the owner keeps the picked lines that are off style (owner, 2026-12-15, C387). Only the current pick is exempt, and only while it stays the pick. */
export async function runKeep(args) {
  const { keepPicks } = await import('./lib/provenance.mjs')
  const flag = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1] }
  const words = flag('--words')
  if (!words || words.startsWith('--')) fail(`--words "<the owner's words>" is required: a keep is the owner's call\n${KEEP_USAGE}`)
  const all = args.includes('--all-picked')
  const list = flag('--beats')
  if (all === !!list) fail(KEEP_USAGE)
  const p = project()
  const rule = ruleIn(p.root, p.config)
  if (!rule.style) fail('no voice style is picked for this video, so nothing is off style')
  const file = join(p.root, 'voice-draft.json')
  if (!existsSync(file)) fail('no voice-draft.json here')
  const draft = readJson(file, 'the voice draft')
  const beats = list ? list.split(',').map((x) => x.trim()).filter(Boolean) : null
  const skip = new Set((flag('--except') ?? '').split(',').map((x) => x.trim()).filter(Boolean))
  const labels = beats ?? draft.beats.map((d) => d.label).filter((l) => !skip.has(l))
  const cutFile = join(p.root, 'cut.json')
  const cut = list && existsSync(cutFile) ? readJson(cutFile, 'cut.json').beats?.map((b) => ({ label: String(b?.label ?? ''), voice: b?.voice, covered: b?.covered })) : null
  const done = keepPicks(draft, rule, { beats: labels, words, date: localDate(), cut, owner: ownerLines(p.root, p.config) })
  writeFileSync(file, `${JSON.stringify(draft, null, 2)}\n`)
  const lines = done.filter((x) => !x.version).length
  console.log(`kept ${done.length} off-style pick${done.length === 1 ? '' : 's'}${lines ? ` (${lines} the cut's own line, no draft version)` : ''}: ${words}`)
}

export async function runVerdict(args) {
  const v = await import('./lib/verdicts.mjs')
  const r = await import('./lib/verdict-run.mjs')
  const p = project()
  if (args[0] === '--list') {
    const all = r.allVerdicts(p.root, p.config)
    for (const e of all) console.log(`${e.kind} (${e.type}${e.hard ? ', hard' : ''}) ${e.beat ?? ''}: ${e.text}${e.words ? `  [${e.words}]` : ''}`)
    return console.log(`${all.length} verdict${all.length === 1 ? '' : 's'}`)
  }
  if (args[0] === '--seed') {
    const text = r.readText(join(p.root, 'scratchpad.md'))
    const found = v.seedFromScratchpad(text)
    for (const e of found) r.record(p.root, p.config, e)
    return console.log(`seeded ${found.length} verdict${found.length === 1 ? '' : 's'} from scratchpad.md`)
  }
  const [what, kind, ...words] = args
  if (!what || !['like', 'reject'].includes(kind)) fail(VERDICT_USAGE)
  const cutFile = join(p.root, 'cut.json')
  const cut = existsSync(cutFile) ? readJson(cutFile, 'cut.json') : null
  const draftFile = join(p.root, 'voice-draft.json')
  const draft = existsSync(draftFile) ? readJson(draftFile, 'the voice draft') : null
  const at = orFail(() => r.textOf(what, { cut, draft }))
  const e = orFail(() => r.record(p.root, p.config, { text: at.text, kind, words: words.join(' '), beat: at.beat, source: 'owner' }))
  console.log(`${kind}${e.hard ? ' (hard: this line never comes back)' : e.vote ? ' (one vote)' : ''}: ${e.text}`)
}

export const runGold = async (args) => (await import('./gold.mjs')).runGold(args, { ...helpers, styleFor })
export const runBakeoff = async (args) => (await import('./bakeoff.mjs')).runBakeoff(args, { ...helpers, styleFor, roomOf, lintOf, rulesTextOf, passagesFor })
export const runQuotes = async (args) => (await import('./quotes.mjs')).runQuotes(args, { fail, project })
export const runAuto = async (args) => (await import('./auto.mjs')).runAuto(args, { ...helpers, styleFor, roomOf, lintOf, rulesTextOf, passagesFor })
