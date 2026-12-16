#!/usr/bin/env node
// yt cut lint [cut.json]           the cut list against its schema; every problem placed on the timeline
// yt cut story [cut.json] [--json] the story shape checks, thresholds from config
// yt cut coverage [cut.json]       every decision in scratchpad.md maps to a beat or an explicit cut
// yt cut honesty [cut.json] [--draft]  every beat says what it shows; spoken numbers and names are on screen (--draft: an "I" with no owner event warns)
// yt cut verify [cut.json] [--only 2,5] [--write] [--sweep]   text on screen, OCR for voiced clips, safe ranges
// yt cut focus [cut.json] [--only 8,14] [--plan] [--still] [--final]   push-in and spotlight renders for fx beats
// yt cut beat [cut.json] --beats 6,24 [--stills]   plan, QA, draft render and a contact sheet for a few beats (no preview, no Resolve)
// yt cut timeline [cut.json] [--gaps] [--no-captions] [--focus] [--draft] [--full] the FCPXML for Resolve and the import hand-off
// yt cut preview [cut.json] [-o out.mp4] [--focus] [--height 1080] [--no-voice] [--full]     one watchable (the first line says how many parts were rebuilt and reused; --full rebuilds them all) file of the whole cut; --height is the short side (a 9:16 cut is that wide); --no-voice leaves the voice track out (what yt voice booth plays)
// yt cut preview <spec.json> [--no-voice]                    the sketch preview: a spec with "options" (not "beats") makes one page to choose between edit options
// yt cut review [cut.json] [--port N] | --notes [--clear]    phone review notes on a local page, and the saved notes as one numbered batch
// yt cut review --copy shorts/<name>/cut.json            the phone look copy of a Short: its preview at constant 12 Mbps, review.mp4
// yt cut strip shorts/<name>/cut.json                     the storyboard strip of a Short: stills at 0, 0.5, 1, 2, 4, 8 s and each beat middle
// yt cut qa-batch write|submit|fetch|read      bulk frame QA as a batch job (off by default, qa.batch.enabled)
// yt cut qa [cut.json] [--full | --beats 3,5] [--gate] [--final [--full-scan] | --draft] [--baseline] [--preview file.mp4]   the QA gate; exit 1 when it is closed. A plain run reads only the beats that changed since the last run and carries the rest over (the first line says how many of each); --full reads every beat; --final always does; --full-scan reads every beat in the final leak scan too
// yt cut install-resolve                                       installs the Resolve menu script
// yt cut probe-music [--measure [wav]]                         the one-time check that Resolve reads music volume keyframes (the owner runs it)
// yt cut paper [cut.json]                                       the paper edit: the story in words, written to paper-edit.md
// yt cut src <beat> <file> [cut.json] [--in <seconds>]            point one beat at a new clip; a media key other beats share is left alone and the beat gets its own
// yt cut drop <beat>... [cut.json] [--dry-run]                  drop beats with their voice lines; sfx, music and voiceSpan follow, a snapshot first, then lint
// yt cut unmark <beat> [cut.json]                               a marked Telestrator clip back to its raw footage, same crop
// yt cut digest [cut.json] [--range 20-40]                      one line per beat (timeline time, length, label, media, marks, voice line): what a helper reads instead of cut.json
// yt cut notes [--last 2]                                       the last rounds of editor-notes.md and the earlier headings in one line
// yt cut calibrate-still [--labels file]                         the still-picture limit against labelled clips
// The cut list defaults to cut.json in the video folder. yt build runs these in order.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { readCut } from './lib/cut.mjs'
import { lint, rawPlacer } from './lib/lint.mjs'
import { draftSpeechLine, musicSpeech } from '../audio/lib/speech.mjs'
import { changesFrom, coverage, decisionsFrom, suggestBeats, suggestionText, unknownChangeCards, unreadDecisionLines } from './lib/coverage.mjs'
import { capturePaths, readCards } from '../capture/lib/store.mjs'
import { honesty } from './lib/honesty.mjs'
import { linePicture } from './lib/picture.mjs'
import { runClaims } from './lib/claims-run.mjs'
import { formatReport } from './lib/story.mjs'
import { analyzeCut } from './lib/story-inputs.mjs'
import { writeStepStats } from '../core/lib/timings.mjs'
import { unsafeOverlaps } from './lib/safe-ranges.mjs'
import { runVerify, verifyDir } from './verify.mjs'
import { runTimeline } from './build-timeline.mjs'
import { focus, focusDir, pickFocus } from './focus.mjs'
import { beatLoop, parseBeats } from './beat.mjs'
import { preview } from './preview.mjs'
import { shotReqGate } from '../shotreq/lib/gate.mjs'
import { fmtTimeline } from './lib/timeline.mjs'
import { installMenuScript } from './lib/resolve-task.mjs'
import { runQa } from './qa.mjs'
import { paperEdit, paperFile } from './lib/paper.mjs'
import { renderTextByBeat } from './lib/render-text.mjs'
import { motionFileFor, motionListFor } from './lib/shot-beats.mjs'
import { shortRender } from './lib/short-render.mjs'
import { defaultList, listConfig, shortOf } from '../core/lib/short.mjs'
import { cutDigest, notesTail, parseRange } from './lib/digest.mjs'
import { pointBeat } from './lib/cut-src.mjs'
import { dropBeats, dropReport } from './lib/cut-drop.mjs'
import { setProbeCacheDir } from '../core/lib/probe-cache.mjs'
import { takeSnap } from '../snap/lib/snap.mjs'
import { readEvents, syncRows } from './lib/sync.mjs'
import { timelineStarts } from './lib/timeline.mjs'

const USAGE = 'usage: yt cut lint|sync|story|coverage|honesty|verify|focus|beat|timeline|preview|review|strip|qa|qa-batch|wordframes|digest [cut.json] [options] | yt cut notes [--last N] | yt cut paper [cut.json] | yt cut src <beat> <file> [cut.json] [--in <seconds>] | yt cut drop <beat>... [cut.json] [--dry-run] | yt cut unmark <beat> [cut.json] | yt cut install-resolve | yt cut probe-music [--measure [wav]] | yt cut prune-resolve [--keep N] [--apply] | yt cut calibrate-still [--labels file]'

function fail(msg, code = 1) {
  console.error(`yt cut: ${msg}`)
  process.exit(code)
}

function context(args) {
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  if (!root) fail(`run yt cut in a video folder (no video.json in ${process.cwd()} or above)`)
  const { config: videoConfig } = loadConfigOrExit(root, 'yt cut')
  // no list named: the Short whose folder this runs in, else the long cut
  const file = resolve(args.find((a, i) => !a.startsWith('-') && !['--only', '-o', '--height', '--beats', '--preview', '--port', '--events', '--words', '--max-lag', '--near'].includes(args[i - 1])) ?? defaultList(root, process.cwd()))
  // a Short (shorts/<name>/cut.json) builds in its own context: its own output folder, size and voice
  let config
  try { config = listConfig(videoConfig, { root, file }) } catch (e) { fail(e.message) }
  // one ffprobe per file version, kept in out/build/probe-cache.json for every step and the next build
  setProbeCacheDir(join(config.paths.output, 'build'))
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`could not read the cut list ${file}: ${e.message}`)
  }
  return { root, config, file, raw }
}

async function runWordFramesCmd(args) {
  const ctx = context(args)
  try {
    const r = await (await import('./wordframes.mjs')).runWordFrames(ctx, { final: args.includes('--final'), cache: !args.includes('--no-cache'), range: args.includes('--beats') ? parseRange(args[args.indexOf('--beats') + 1]) : null })
    if (r.note) console.log(`yt cut wordframes: ${r.note}`)
    if (!r.ok) process.exit(1)
  } catch (e) { fail(e.message) }
}

function runLint(args) {
  const { root, config, file, raw } = context(args)
  // the timed voice's speech, when there is one; before it is timed, lint counts every voiced beat as speech
  let speech = null
  let read = null
  try {
    read = readCut(raw, { config })
  } catch { /* a broken cut list: lint names the problems */ }
  if (read && (config.voice?.file || config.audio?.music?.draftSpeech)) {
    try {
      speech = musicSpeech({ root, config, raw, read, onDraft: f => console.log(`note: ${draftSpeechLine(f)}`) })
    } catch (e) {
      // not timed yet is normal and quiet; anything else is said once
      if (!/not timed yet/.test(e.message)) console.log(`warning: the voice timing could not be read, so music overlap counts every voiced beat as speech: ${e.message}`)
    }
  }
  const { problems, warnings, notes = [] } = lint(raw, { config, motion: motionShots(file, root), speech, root, file })
  for (const w of warnings) console.log(`warning: ${w}`)
  for (const n of notes) console.log(`note: ${n}`)
  if (!problems.length) {
    // warnings only: beats that cross an unsafe span of their recording (guard 8)
    const ranges = join(config.paths.output, 'verify', 'safe-ranges.json')
    if (existsSync(ranges)) {
      let saved
      try {
        saved = JSON.parse(readFileSync(ranges, 'utf8'))
      } catch (e) {
        fail(`could not read ${ranges}: ${e.message}. Run yt cut verify --sweep again to rewrite it.`)
      }
      for (const w of unsafeOverlaps(readCut(raw, { config }), saved)) console.log(`warning: ${w}`)
    }
  }
  report('lint', problems, file)
}

function runStory(args) {
  const { root, config, file, raw } = context(args)
  let result
  try {
    ;({ result } = analyzeCut(raw, { config, file, root, final: args.includes('--final') }))
  } catch (e) {
    fail(e.message)
  }
  writeStepStats({ story: { errors: result.findings.filter(f => f.level === 'error').length, warnings: result.findings.filter(f => f.level !== 'error').length } })
  console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : formatReport(result))
  if (result.findings.some(f => f.level === 'error')) process.exit(1)
}

// Prints the problems and exits 1, or says the step is clean.
function report(step, problems, file) {
  if (!problems.length) {
    console.log(`yt cut ${step}: ${file} is clean`)
    return
  }
  console.log(problems.join('\n'))
  fail(`${problems.length} ${step} problem(s) in ${file}`)
}

// yt cut sync [cut.json] [--events f.jsonl] [--words words.json] [--max-lag 0.7] [--near 3] [--warn] [--json]
// The voice names a thing: is it on screen, and at that moment? Events and words files: see lib/sync.mjs.
function runSync(args) {
  const { root, config, file, raw } = context(args)
  const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
  const eventsFile = resolve(root, expandHome(opt('--events', 'sync/events.jsonl')))
  const wordsFile = resolve(root, expandHome(opt('--words', 'sync/words.json')))
  for (const f of [eventsFile, wordsFile]) if (!existsSync(f)) fail(`${f} does not exist (--events, --words)`)
  const th = { maxLagSec: 0.7, nearSec: 3, kindWords: {}, ...(config.qa?.sync ?? {}) }
  if (opt('--max-lag')) th.maxLagSec = Number(opt('--max-lag'))
  if (opt('--near')) th.nearSec = Number(opt('--near'))
  let rows
  try {
    const cut = readCut(raw, { config })
    rows = syncRows({ beats: cut.beats, starts: timelineStarts(cut) }, readEvents(readFileSync(eventsFile, 'utf8')), JSON.parse(readFileSync(wordsFile, 'utf8')), th)
  } catch (e) { fail(e.message) }
  const flagged = rows.filter(r => r.flags.length)
  if (args.includes('--json')) console.log(JSON.stringify(rows, null, 2))
  else {
    for (const r of rows) {
      const e = r.event
      console.log(`${fmtTimeline(r.wordAt).padStart(6)}  beat ${String(r.beat).padStart(3)}  "${r.word}"  ${e.src} ${e.kind} ${e.label ?? ''} at source ${e.t} s -> timeline ${fmtTimeline(r.eventAt)} (${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(2)} s)${r.flags.length ? `  FLAG ${r.flags.join(', ')}` : ''}`)
    }
    console.log(`yt cut sync: ${rows.length} named events, ${flagged.length} flagged (limit ${th.maxLagSec} s)`)
  }
  if (flagged.length && !args.includes('--warn')) process.exit(1)
}

function runCoverage(args) {
  const { root, config, file, raw } = context(args)
  if (shortOf(file, root)) {
    console.log(`yt cut coverage: ${file} is a Short; the long video's decisions are covered by the long cut (cut.json)`)
    return
  }
  const pad = join(root, 'scratchpad.md')
  if (!existsSync(pad)) fail(`${pad} does not exist; the Decisions list lives there`)
  const where = rawPlacer(raw, config)
  const padText = readFileSync(pad, 'utf8')
  const { uncovered, unknown } = coverage(decisionsFrom(padText), raw)
  report('coverage', [
    ...unreadDecisionLines(padText).map(u => `scratchpad.md line ${u.line} is not read as a decision: "${u.text}"; write it as - D1 (YYYY-MM-DD HH:MM): what was decided`),
    ...uncovered.map(d => `${d.id} (${d.at}) "${d.text}" maps to no beat and no explicit cut; add it to a beat's decisions or to cuts with the reason${suggestionText(suggestBeats(d, raw.beats))}`),
    ...unknown.map(u => `${u.beat ? where(u.beat - 1) : 'an explicit cut'} names ${u.id}, which is not in the Decisions list of scratchpad.md`),
    ...unknownChangeCards(changesFrom(padText), readCards(capturePaths(config, root)).map(c => c.id)).map(u => `scratchpad.md line ${u.line}: ${u.id} names card ${u.card}, which is not a capture card (yt card list)`),
  ], file)
}

function motionShots(cutFile, root) {
  const file = motionFileFor(cutFile, root)
  if (!file) return []
  try { return JSON.parse(readFileSync(file, 'utf8')).shots ?? [] } catch (e) { fail(`could not read ${file}: ${e.message}`) }
}

// The OCR text of each voiced clip from the last yt cut verify, or null before the first one.
function verifiedText(config, file) {
  const r = join(verifyDir(config, file), 'report.json')
  if (!existsSync(r)) return null
  return Object.fromEntries(JSON.parse(readFileSync(r, 'utf8')).filter(x => x.ocrText !== undefined).map(x => [x.beat, x.ocrText]))
}

async function runVerifyCmd(args) {
  const ctx = context(args)
  const oi = args.indexOf('--only')
  const only = oi >= 0 ? String(args[oi + 1] ?? '').split(',').map(Number).filter(Boolean) : null
  let ok
  try {
    ok = await runVerify(ctx, { only, write: args.includes('--write'), sweep: args.includes('--sweep') })
  } catch (e) {
    fail(e.message)
  }
  if (!ok) process.exit(1)
}

// The focus renders the timeline uses with --focus: beat index -> media key and file, or { file, inSec } for a Short render.
function focusMedia(ctx) {
  // a Short with a current render of its Short shot plays that one render, beat by beat
  const short = shortRender(ctx)
  if (short?.focus) {
    console.log(`  the Short plays ${short.file}, one clip a beat`)
    return short.focus
  }
  if (short) console.log(`  the Short render of ${short.shot.name} is ${short.file ? 'not current' : 'not made yet'}: run yt motion render on the Short's motion.json; until then each beat plays its own render`)
  const cut = readCut(ctx.raw, { config: ctx.config })
  const media = {}
  const stale = []
  const missing = []
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip' || !b.fx) return
    const pick = pickFocus(focusDir(ctx.config), b)
    if (!pick) { missing.push(i + 1); return }
    if (pick.stale) stale.push(i + 1)
    media[`focus-${i}`] = pick.file
  })
  if (stale.length) console.log(`  ${stale.length} focus render(s) are not current (beats ${stale.join(', ')}): run yt cut focus to refresh them`)
  if (missing.length) console.log(`  ${missing.length} beat(s) with fx have no focus render and play the raw clip, with no covers or blurs (beats ${missing.join(', ')}): run yt cut focus`)
  return media
}

async function runFocusCmd(args) {
  const ctx = context(args)
  const oi = args.indexOf('--only')
  const only = oi >= 0 ? String(args[oi + 1] ?? '').split(',').map(Number).filter(Boolean) : null
  try {
    await focus(ctx, { only, plan: args.includes('--plan'), still: args.includes('--still'), final: args.includes('--final'), full: args.includes('--full') })
  } catch (e) {
    fail(e.message)
  }
}

async function runBeatCmd(args) {
  const ctx = context(args)
  const bi = args.indexOf('--beats')
  let beats
  try {
    beats = parseBeats(bi >= 0 ? args[bi + 1] : '', (ctx.raw.beats ?? []).length)
  } catch (e) {
    fail(e.message)
  }
  let r
  try {
    r = await beatLoop(ctx, { beats, stills: args.includes('--stills') })
  } catch (e) {
    fail(e.message)
  }
  if (!r.ok) process.exit(1)
}

async function runPreviewCmd(args) {
  const ctx = context(args)
  // a file with "options" and no "beats" is a preview spec, not a cut list: the sketch preview
  if (ctx.raw && Array.isArray(ctx.raw.options) && !Array.isArray(ctx.raw.beats)) {
    const { runSketch } = await import('./sketch.mjs')
    if (!(await runSketch(ctx, { voice: !args.includes('--no-voice') }))) process.exit(1)
    return
  }
  // the owner's shot requirements hold before a preview is made for them (yt build passes --for-review: it gated already)
  if (!args.includes('--for-review') && !shortOf(ctx.file, ctx.root)) {
    const req = shotReqGate({ root: ctx.root, raw: ctx.raw, file: ctx.file })
    if (!req.ok) fail(`${req.message}. For the critic only: yt cut preview --for-review`)
  }
  const oi = args.indexOf('-o')
  const hi = args.indexOf('--height')
  const useFocus = args.includes('--focus')
  // the owner never gets a preview that shows the recording's sidebar: a cut with cropped footage is previewed with --focus only
  if (!useFocus && !shortOf(ctx.file, ctx.root) && (c => c.height <= c.width && c.beats.some((b) => b.kind === 'clip' && b.fx))(readCut(ctx.raw, { config: ctx.config }))) {
    fail('this cut has footage with an fx crop; a preview without --focus plays the raw recording and shows its sidebar. Run yt cut focus --render, then yt cut preview --focus (yt build does both)')
  }
  try {
    const voiceless = args.includes('--no-voice')
    const r = preview(ctx, { out: oi >= 0 ? args[oi + 1] : join(ctx.config.paths.output, 'preview', `${ctx.file.replace(/^.*\//, '').replace(/\.json$/i, '')}${useFocus ? '-focus' : ''}${voiceless ? '-novoice' : ''}.mp4`), useFocus, voiceless, full: args.includes('--full'), height: hi >= 0 ? Number(args[hi + 1]) : 1080 })
    if (r.unfocused?.length) {
      rmSync(r.dest, { force: true })
      fail(`beats ${r.unfocused.slice(0, 12).join(', ')}${r.unfocused.length > 12 ? ', ...' : ''} have an fx crop but no current focus render, so the preview would show the recording's sidebar (not kept). Run yt cut focus --render, then yt cut preview --focus`)
    }
    const cp = r.cuePieces ?? {}
    const cueNote = [['music', cp.music], ['sfx', cp.sfx]].filter(([, x]) => x).map(([k, x]) => `${k} cues ${x.rebuilt} rebuilt, ${x.reused} reused`).join('; ')
    console.log(`${r.parts.rebuilt} parts rebuilt, ${r.parts.reused} reused${cueNote ? ` (${cueNote})` : ''}${args.includes('--full') ? ' (--full: nothing reused)' : ''}`)
    console.log(`yt cut preview: ${r.dest}`)
    console.log(`  ${fmtTimeline(r.seconds)} long, ${r.beats} beats${r.music ? `, ${r.music} music cues` : ''}${r.voice ? `, ${r.voice} voice lines` : ''}`)
    for (const w of r.warnings ?? []) console.log(`  warning: ${w}`)
  } catch (e) {
    fail(e.message)
  }
}

async function runQaCmd(args) {
  const ctx = context(args)
  const bi = args.indexOf('--beats')
  const pi = args.indexOf('--preview')
  const beats = bi >= 0 ? String(args[bi + 1] ?? '').split(',').map(Number).filter(Boolean) : null
  if (bi >= 0 && !beats.length) fail('--beats needs beat numbers, like --beats 3,5')
  if (beats && args.includes('--changed')) fail('use --beats or --changed, not both')
  let ok
  try {
    if (args.includes('--draft') && args.includes('--final')) fail('use --draft or --final, not both')
    if (args.includes('--full-scan') && !args.includes('--final')) fail('--full-scan goes with --final')
    if (args.includes('--full') && (beats || args.includes('--changed'))) fail('--full reads every beat: do not use it with --beats or --changed')
    // a plain run reads only the beats that changed since the last run; --full, --final, --baseline and --beats read what they name
    ok = await runQa(ctx, { beats, full: args.includes('--full'), changed: true, gate: args.includes('--gate'), final: args.includes('--final'), fullScan: args.includes('--full-scan'), draft: args.includes('--draft'), baseline: args.includes('--baseline'), preview: pi >= 0 ? resolve(args[pi + 1]) : null })
  } catch (e) {
    fail(e.message)
  }
  if (!ok) process.exit(1)
}

function runTimelineCmd(args) {
  const ctx = context(args)
  try {
    runTimeline(ctx, { gaps: args.includes('--gaps'), noCaptions: args.includes('--no-captions'), focus: args.includes('--focus') ? focusMedia(ctx) : null, draft: args.includes('--draft'), final: args.includes('--final') })
  } catch (e) {
    fail(e.message)
  }
}

// Copies the menu script into Resolve's script folder (the App Store build's sandbox when it is
// installed), with the path of the next import written in.
function installResolve() {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
  const { config } = loadConfigOrExit(root, 'yt cut')
  const { appStore, dir, next, lut, lutKept } = installMenuScript(config)
  console.log(`yt cut: installed ${config.resolve.scriptName} for the ${appStore ? 'App Store' : 'downloaded'} Resolve in`)
  console.log(`  ${dir}`)
  console.log(`  it reads ${next}`)
  if (lut && lutKept) console.log(`  the terminal LUT (resolve.lut.terminals): kept ${lut}, which differs from the one yt writes (delete it to get the default back)`)
  else if (lut) console.log(`  the terminal LUT (resolve.lut.terminals): ${lut}`)
  console.log(`  Restart Resolve once; then Workspace > Scripts > ${config.resolve.scriptName}`)
}

// The music volume probe: written here, run by the owner in Resolve's "yt music probe" project, measured with --measure.
async function runProbeMusicCmd(args) {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
  const { config } = loadConfigOrExit(root, 'yt cut')
  try { process.exitCode = (await import('./probe-music.mjs')).main(args, { root, config, dtd: expandHome(config.fcpxml.dtd.file) }) } catch (e) { fail(e.message) }
}

async function runPruneCmd(args) {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  if (!root) fail(`run yt cut prune-resolve in a video folder (no video.json in ${process.cwd()} or above)`)
  const { config } = loadConfigOrExit(root, 'yt cut')
  try { process.exitCode = await (await import('./prune-resolve.mjs')).main(args, { root, config }) } catch (e) { fail(e.message) }
}

async function runHonesty(args) {
  const { root, config, file, raw } = context(args)
  const shots = motionShots(file, root)
  // a portrait cut (a Short) is checked against the text of its vertical renders, not the 16:9 source (lib/render-text.mjs)
  const portrait = (raw.height ?? config.timeline.height) > (raw.width ?? config.timeline.width)
  const ocrByBeat = portrait ? { ...(verifiedText(config, file) ?? {}), ...(await renderTextByBeat({ config, raw })) } : verifiedText(config, file)
  // claims: contradictions fail, a number or name with no claim is a warning. --draft (yt build --draft): an "I" line
  // with no owner event yet is a warning too; the picture check and every other claim error stay hard
  const draft = args.includes('--draft')
  if (draft) console.log('yt cut honesty: draft run, first-person lines with no owner event are warnings (a draft timeline never counts as final)')
  const claimed = runClaims(root, config, raw, { draft })
  for (const w of claimed.warnings) console.log(`warning: ${w}`)
  report('honesty', [...honesty(raw, { config, shots }), ...linePicture(raw, { config, shots, ocrByBeat, portrait, timed: (await import('../audio/lib/place-voice.mjs')).timedWordsOf({ config, root, raw }) }), ...claimed.errors], file)
}

// yt cut strip and yt cut review --copy: the storyboard strip and the phone look copy of a Short (lib/short-strip.mjs)
async function runShortLook(kind, args) {
  const ctx = context(args)
  const { isRecording } = await import('../../hooks/lib/context.mjs')
  const what = kind === 'strip' ? 'yt cut strip' : 'yt cut review --copy'
  if (isRecording(ctx.config, ctx.root)) fail(`${what}: OBS is recording; this runs ffmpeg and would make the recording stutter. Run it after yt rec stop.`)
  const { reviewCopy, strip } = await import('./lib/short-strip.mjs')
  try {
    if (kind === 'strip') {
      const r = strip(ctx)
      console.log(`yt cut strip: ${r.tiles} stills from ${r.preview}\n  ${r.png}\n  ${r.txt}`)
    } else {
      const r = reviewCopy(ctx)
      console.log(`yt cut review --copy: ${r.out} (12 Mbps, from ${r.src})`)
    }
  } catch (e) {
    fail(e.message.startsWith(what) ? e.message : `${what}: ${e.message}`)
  }
}

// yt cut src: one beat onto a new clip, never the other beats that share its media key (lib/cut-src.mjs)
function runSrc(args) {
  const ii = args.indexOf('--in')
  const inSec = ii >= 0 ? Number(args[ii + 1]) : null
  if (ii >= 0 && !Number.isFinite(inSec)) fail('--in needs seconds, like --in 1.5')
  const pos = args.filter((a, i) => !a.startsWith('--') && !(ii >= 0 && i === ii + 1))
  if (pos.length < 2 || pos.length > 3 || args.some((a) => a.startsWith('--') && a !== '--in')) fail('usage: yt cut src <beat> <file> [cut.json] [--in <seconds>]', 2)
  const [word, clip, list] = pos
  const ctx = context(list ? [list] : [])
  const abs = resolve(expandHome(clip))
  if (!existsSync(abs)) fail(`${abs} does not exist`)
  let r
  try { r = pointBeat(ctx.raw, word, abs, { inSec }) } catch (e) { fail(e.message) }
  const indent = /^\{\n(\s+)"/.exec(readFileSync(ctx.file, 'utf8'))?.[1]?.length ?? 2
  writeFileSync(`${ctx.file}.part`, `${JSON.stringify(r.raw, null, indent)}\n`)
  renameSync(`${ctx.file}.part`, ctx.file)
  const where = rawPlacer(r.raw, ctx.config)(r.beat - 1)
  if (r.created) console.log(`yt cut src: ${where} now plays ${abs} under its own key "${r.key}"${r.oldKey ? `; key "${r.oldKey}" is unchanged for beat${r.others.length === 1 ? '' : 's'} ${r.others.join(', ')}` : ''}`)
  else console.log(`yt cut src: ${where} now plays ${abs} (key "${r.key}", used by this beat only)`)
  if (inSec !== null) console.log(`  in set to ${inSec} s`)
  console.log('  next: yt cut lint')
}

function runDrop(args) {
  const dry = args.includes('--dry-run')
  const rest = args.filter((a) => a !== '--dry-run')
  if (rest.some((a) => a.startsWith('--'))) fail('usage: yt cut drop <beat>... [cut.json] [--dry-run]', 2)
  const list = rest.filter((a) => a.endsWith('.json'))
  const words = rest.filter((a) => !a.endsWith('.json'))
  if (!words.length || list.length > 1) fail('usage: yt cut drop <beat>... [cut.json] [--dry-run]', 2)
  const ctx = context(list)
  let r
  try { r = dropBeats(ctx.raw, words, { fps: ctx.config.fps }) } catch (e) { fail(e.message) }
  console.log(dropReport(r, { dry }))
  if (dry) return
  const rel = (f) => f
  const files = ['cut.json', 'editor-notes.md'].filter((f) => existsSync(join(ctx.root, f)))
  const cutRel = ctx.file.startsWith(ctx.root) ? ctx.file.slice(ctx.root.length + 1) : 'cut.json'
  const snap = takeSnap(ctx.root, `before-drop-${r.dropped.map((d) => d.n).join('-').slice(0, 40)}`, [cutRel, ...files.filter((f) => f !== cutRel)].map(rel))
  if (snap.id) console.log(`  snapshot: ${snap.id} (yt snap restore ${snap.id.split('/').pop()} to undo)`)
  const indent = /^\{\n(\s+)"/.exec(readFileSync(ctx.file, 'utf8'))?.[1]?.length ?? 2
  writeFileSync(`${ctx.file}.part`, `${JSON.stringify(r.raw, null, indent)}\n`)
  renameSync(`${ctx.file}.part`, ctx.file)
  const notes = join(ctx.root, 'editor-notes.md')
  const line = `\n## Dropped beats (yt cut drop)\n${r.dropped.map((d) => `- beat ${d.n} "${d.label}", ${d.len.toFixed(2)} s${d.voice ? `, voice line removed: "${d.voice}"` : ''}`).join('\n')}\n${r.sfxRemoved.length ? `- sfx removed: ${r.sfxRemoved.map((c) => c.file).join(', ')}\n` : ''}`
  if (existsSync(notes)) writeFileSync(notes, readFileSync(notes, 'utf8').replace(/\n*$/, '\n') + line)
  console.log('  lint:')
  runLint([ctx.file])
}

async function runUnmarkCmd(args) {
  const list = args.filter((a) => a.endsWith('.json'))
  const words = args.filter((a) => !a.endsWith('.json'))
  if (words.length !== 1 || list.length > 1 || args.some((a) => a.startsWith('--'))) fail('usage: yt cut unmark <beat> [cut.json]', 2)
  const ctx = context(list)
  const { unmarkBeat } = await import('./lib/cut-unmark.mjs')
  let r
  try { r = await unmarkBeat(ctx, words[0], { takeSnap, runLint: () => runLint([ctx.file]), motionFileFor }) } catch (e) { fail(e.message) }
  if (r.lines.length) console.log(r.lines.join('\n'))
}

function runDigest(args) {
  const ri = args.indexOf('--range')
  let range = null
  if (ri >= 0) { try { range = parseRange(args[ri + 1]) } catch (e) { fail(e.message, 2) } }
  const rest = ri < 0 ? args : args.filter((_, i) => i !== ri && i !== ri + 1)
  const { raw } = context(rest)
  console.log(cutDigest(raw, { range }))
}

function runNotes(args) {
  const li = args.indexOf('--last')
  const last = li >= 0 ? Number(args[li + 1]) : 2
  if (!Number.isInteger(last) || last < 1) fail('--last needs a whole number, like --last 2', 2)
  const { root } = context([])
  const file = join(root, 'editor-notes.md')
  if (!existsSync(file)) fail(`no editor-notes.md in ${root}`)
  process.stdout.write(notesTail(readFileSync(file, 'utf8'), last))
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'lint') runLint(rest)
else if (sub === 'sync') runSync(rest)
else if (sub === 'story') runStory(rest)
else if (sub === 'coverage') runCoverage(rest)
else if (sub === 'honesty') await runHonesty(rest)
else if (sub === 'verify') await runVerifyCmd(rest)
else if (sub === 'timeline') runTimelineCmd(rest)
else if (sub === 'focus') await runFocusCmd(rest)
else if (sub === 'beat') await runBeatCmd(rest)
else if (sub === 'preview') await runPreviewCmd(rest)
else if (sub === 'review' && rest.includes('--copy')) await runShortLook('copy', rest)
else if (sub === 'review') { if (!(await (await import('./review.mjs')).runReview(context(rest), rest))) process.exit(1) }
else if (sub === 'strip') await runShortLook('strip', rest)
else if (sub === 'wordframes') await runWordFramesCmd(rest)
else if (sub === 'qa-batch') { if (!(await (await import('./qa-batch.mjs')).runBatch(context(rest.slice(1)), rest))) process.exit(1) }
else if (sub === 'qa') await runQaCmd(rest)
else if (sub === 'paper') {
  const { root, config, file, raw } = context(rest)
  let verify = null
  try { verify = JSON.parse(readFileSync(join(verifyDir(config, file), 'report.json'), 'utf8')) } catch { /* no verify run yet */ }
  try {
    const out = paperFile(file, root)
    writeFileSync(out, paperEdit(raw, { config, verify, motion: motionListFor(file, root)?.list ?? null }))
    console.log(`yt cut: paper edit in ${out}`)
  } catch (e) { fail(e.message) }
}
else if (sub === 'src') runSrc(rest)
else if (sub === 'drop') runDrop(rest)
else if (sub === 'unmark') await runUnmarkCmd(rest)
else if (sub === 'digest') runDigest(rest)
else if (sub === 'notes') runNotes(rest)
else if (sub === 'install-resolve') installResolve()
else if (sub === 'prune-resolve') await runPruneCmd(rest)
else if (sub === 'probe-music') await runProbeMusicCmd(rest)
else if (sub === 'calibrate-still') {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch {}
  const { config } = loadConfigOrExit(root, 'yt cut')
  try { (await import('./calibrate-still.mjs')).main(rest, { root, config }) } catch (e) { fail(e.message) }
}
else fail(USAGE, 2)
