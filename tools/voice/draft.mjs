// yt voice live [...]: the default way to draft the lines (live.mjs)
// yt voice factcheck [voice-draft.json] [--fix]: the draft against the beats' facts (factcheck.mjs)
// yt voice bank [--part N | --situation <name>] | sheet [cut.json] | lint [voice-draft.json] | spoken [voice-draft.json] | pick [voice-draft.json] [--port N] | talk | pass | swap
// The steps before a recording: the phrase bank, the sheet (the writer's in lines mode, a talking sheet in free mode), the
// warnings about a draft and the page the owner picks on (pick.mjs). None of them touches cut.json. See docs/how-to/draft-the-voice.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { bankFile, bankText, loadBank } from './lib/bank.mjs'
import { draftProblems, lintDraft, lintLines } from './lib/draft.mjs'
import { factProblems, sampleFrom, sheetBeats, sheetText } from './lib/sheet.mjs'
import { shortRefusal } from './lib/short-guard.mjs'
import { pickedCutLines } from './lib/pick.mjs'
import { loadPassages, passagesText } from './lib/passages.mjs'
import { spokenReport, spokenTargets, trackLines } from './lib/spoken.mjs'
import { styleFiles, videoStyle } from './lib/styles.mjs'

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
  // a guide lines file (the guide voice's input): only the by-ear and pace checks apply
  if (Array.isArray(draft?.lines) && !draft.beats) {
    const found = lintLines(draft.lines, { ear: p.config.story?.thresholds, maxWpm: s.source === 'picked' ? s.style.wpm.max : p.config.audio?.maxWpm })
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
  const found = lintDraft({ draft, beats, bank, opening: p.config.speech?.opening, ear: p.config.story?.thresholds, speech: p.config.speech, terms: p.config.voice?.terms, spoken: spokenFor(p, s), passages: passagesFor(p, s) })
  for (const w of problems) console.log(`warning: ${w}`)
  const at = new Map(beats.map((b) => [b.label, fmtTimeline(b.start)]))
  for (const w of found) console.log([w.beat ? at.get(w.beat) ?? `"${w.beat}"` : null, w.version, `${w.id}: ${w.detail}`].filter(Boolean).join(' '))
  const n = draft.beats.reduce((a, b) => a + b.versions.length, 0)
  console.log(`${found.length} warning${found.length === 1 ? '' : 's'} on ${n} version${n === 1 ? '' : 's'}`)
}

export async function runPick(args) {
  await (await import('./pick.mjs')).runPickPage(args, { fail, project, loadBeats, styleFor, roomOf })
}

/** yt voice picks: the picked lines as the cut needs them (a live line over several beats is a voiceSpan on its first beat). */
export function runPicks(args) {
  if (args.length > 1 || args[0]?.startsWith('--')) fail('usage: yt voice picks [voice-draft.json]')
  const p = project()
  const { draft } = loadDraft(p, args)
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) fail(wrong.join('\n'))
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'picks')
  const { lines, problems } = pickedCutLines(draft, beats)
  console.log(JSON.stringify({ lines }, null, 2))
  for (const w of problems) console.error(`warning: ${w}`)
}

const helpers = { fail, project, loadBeats }
export const runTalk = async (args) => (await import('./pass.mjs')).runTalk(args, helpers)
export const runSwap = async (args) => (await import('./pass.mjs')).runSwap(args, helpers)
export const runPass = async (args) => (await import('./pass.mjs')).runPass(args, helpers)
export const runPace = async (args) => (await import('./pace.mjs')).runPace(args, helpers)
export const runLive = async (args) => (await import('./live.mjs')).runLive(args, { ...helpers, styleFor, roomOf, sampleOf, passagesFor })
export const runFactcheck = async (args) => (await import('./factcheck.mjs')).runFactcheck(args, { fail, project })
export const runJudge = async (args) => (await import('./judge.mjs')).runJudge(args, { ...helpers, styleFor })
