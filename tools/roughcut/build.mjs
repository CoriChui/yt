#!/usr/bin/env node
// yt build [cut.json] [--final | --draft] [--all] [--resolve] [--full] [--no-verify] [--qa] [--wordframes] [--skip step[,step]] [--why "text"]
//
// --skip honesty,qa: leaves the named steps out of this round, only on the owner's words, so --why "<their words>" is
// required. One line names what was skipped. A --final that skips anything says so in the timeline record, and yt export
// check lists the skipped steps as a warning instead of passing silently. The steps that can be skipped: SKIPPABLE below
// (the timeline and the Resolve import never).
//
// --draft: a round before the owner has recorded or approved the voice. The first-person check (an "I" with no owner
// event) and the voice-approved QA rule warn instead of failing; every other step and check runs as usual. The timeline
// is named "<cut name> draft <stamp>", and yt export check and packaging refuse it, so a draft never counts as final.
//
// One editing round in the spec's order: lint, focus renders (first, so a check stop leaves them made), story, coverage, verify,
// honesty (after verify, so the line-vs-picture check has the OCR text), captions (config captions.script, by default
// yt audio captions), the voice-to-picture check, timeline, preview, the QA gate (--changed beats unless --all), and with --resolve
// the import into Resolve. Each step's full output goes to a log under <video output>/build; the screen gets one
// line per step with its time, and the last lines of the step that failed. Stops at the first failure.
// Every run appends its step times to timings.jsonl (yt stats reads it), so the slow step is measured, not guessed.
// --why "text" says what the run is for.
// Refuses to start while OBS records (renders make a recording stutter). The last line always names
// the timeline and says whether Resolve has it.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isRecording } from '../../hooks/lib/context.mjs'
import { lastTimelineFile, markTimelineImported, readRecord, writeRecord } from '../export/lib/records.mjs'
import { momentsNote } from '../moments/lib/stale.mjs'
import { statePaths } from '../rec/lib/state.mjs'
import { storyboardGate } from '../storyboard/lib/approval.mjs'
import { shotReqGate } from '../shotreq/lib/gate.mjs'
import { stepsCodexProblems } from '../codex/lib/provenance.mjs'
import { voiceClarityGate, voiceSourceGate, voiceStyleCountLine, voiceStyleGate } from '../flow/lib/gates.mjs'
import { ConfigError, expandHome, loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { defaultList, listConfig, listDir, shortOf } from '../core/lib/short.mjs'
import { logRun, readStepStats, whyOf } from '../core/lib/timings.mjs'
import { machine, runResolve } from './lib/resolve-click.mjs'
import { acquireBuildLock } from './lib/build-lock.mjs'
import { pruneAfterImport } from './prune-resolve.mjs'
import { ONCE_IMPORT, importFileName } from './lib/resolve.mjs'
import { installedScriptText, scriptStateOf } from './lib/resolve-task.mjs'
import { motionListFor } from './lib/shot-beats.mjs'
import { cutStampOf } from './lib/stamp.mjs'
import { verifyDir } from './verify.mjs'
import { phasesLine } from './lib/phase-timer.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const YT = path.join(here, '..', 'yt', 'yt.mjs')
// The hand-off file the installed Resolve script reads, as yt cut install-resolve recorded it.
export const INSTALLED = path.join(os.homedir(), 'Library', 'Caches', 'yt', 'resolve-handoff')
// Lines of a failed step's output shown on screen (the rest is in its log).
export const FAIL_TAIL = 15

/** The steps --skip may leave out (the timeline and the Resolve import are what a build is for). */
export const SKIPPABLE = ['lint', 'story', 'coverage', 'verify', 'honesty', 'focus', 'retime-check', 'captions', 'picture', 'times', 'short-render', 'preview', 'wordframes', 'qa']

/** "honesty,qa" or ["honesty", "qa"] as a clean list of step names. */
export const skipList = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).map(x => String(x).trim()).filter(Boolean))]

/** The steps of one round, in order: [{ name, argv }] (argv for node), or { name, resolve: true }. skip: step names to leave out. */
/** Whether the timeline carries burned-in captions: a long video only when captions.overlay is true; a Short unless it is false. */
export const burnCaptions = (config) => (config?.short ? config.captions?.overlay !== false : config?.captions?.overlay === true)

export function buildSteps(cutFile, { config, root, final = false, draft = false, all = false, resolve = false, verify = true, full = false, qa = false, wordframes = false, skip = [] }) {
  const bad = skipList(skip).filter(n => !SKIPPABLE.includes(n))
  if (bad.length) throw new Error(`--skip: ${bad.join(', ')} cannot be skipped. Steps that can: ${SKIPPABLE.join(', ')}`)
  if (draft && final) throw new Error('use --draft or --final, not both: a draft timeline never counts as final')
  const y = (...a) => [YT, 'cut', ...a]
  const d = draft ? ['--draft'] : []
  // focus renders come right after lint: story, coverage, verify and honesty only read the cut, so a stop at any of them
  // (an overnight draft build stops at honesty) still leaves the renders made. They need no check's output.
  const focus = { name: 'focus', argv: y('focus', cutFile, ...(final ? ['--final'] : [])) }
  const steps = [
    { name: 'lint', argv: y('lint', cutFile) },
    focus,
    { name: 'story', argv: y('story', cutFile, ...(final ? ['--final'] : [])) },
    { name: 'coverage', argv: y('coverage', cutFile) },
  ]
  // the story check reads the text verify found on screen; with no report yet (a first build, a run that stopped), verify goes first
  const report = config.paths?.output && path.join(verifyDir(config, cutFile), 'report.json')
  if (verify) steps.splice(report && !fs.existsSync(report) ? 2 : steps.length, 0, { name: 'verify', argv: y('verify', cutFile) })
  const honesty = { name: 'honesty', argv: y('honesty', cutFile, ...d) }
  steps.push(honesty)
  // the timeline puts captions.srt on its own track, so a captions script rebuilds it from this cut first:
  // "yt <tool> ..." runs a yt command (the default, yt audio captions), anything else is a node script
  const script = config.captions?.script
  // the voice was timed for the lines the cut has now (yt audio retime-check); a changed line is named and stops the build
  steps.push({ name: 'retime-check', argv: [YT, 'audio', 'retime-check', cutFile] })
  if (script) {
    const ytCommand = /^yt\s+/.test(script) ? script.trim().split(/\s+/).slice(1) : null
    steps.push({ name: 'captions', argv: ytCommand ? [YT, ...ytCommand, cutFile] : [path.resolve(root, expandHome(script)), cutFile] })
  }
  // every number and name said must be on screen at the word: an error with a real timed voice, a warning with a draft
  // (yt audio picture; it passes with one line when there is neither)
  // owner, 2026-12-14 ("1": the draft reaches Resolve first, the misses are fixed there): a draft only warns, the final still stops
  steps.push({ name: 'picture', argv: [YT, 'audio', 'picture', cutFile], ...(final ? {} : { warnOnly: true }) })
  // the start of each script word per motion shot, for the scenes' `times` prop (yt audio times; one line when there is no voice)
  steps.push({ name: 'times', argv: [YT, 'audio', 'times', cutFile] })
  // a Short's one Short scene renders once per build, before the timeline cuts it and the preview plays it; the render's own
  // key keeps a current one, and it takes the shared render lock (yt motion render)
  const shortShot = config.short ? motionListFor(cutFile, root)?.list?.shots?.find(s => s.composition === 'Short') : null
  if (shortShot) steps.push({ name: 'short-render', argv: [YT, 'motion', 'render', motionListFor(cutFile, root).file, '--only', shortShot.name, ...(final ? ['--final'] : [])] })
  steps.push(
    // owner, 2026-12-16: "we upload captions separately in youtube studio, they shouldn't be embedded". A long video's timeline
    // has no caption track unless captions.overlay is true; the srt is still made, for the upload. A Short keeps its text overlay.
    { name: 'timeline', argv: y('timeline', cutFile, '--focus', ...(burnCaptions(config) && !(draft && !final && !config.short && !config.captions?.draft) ? [] : ['--no-captions']), ...(final ? ['--final'] : []), ...(full ? ['--full'] : []), ...d) },
    { name: 'preview', argv: y('preview', cutFile, '--focus', '--for-review') },
    // each key word of a voiced line against the frame on screen at that word (cold judge): an error in a final, a warning in a draft
    // owner, 2026-12-16 ("turn it off for drafts"): only a final runs it; a draft skips it unless --wordframes or config wordframes.draft asks
    ...(draft && !wordframes && !config.wordframes?.draft ? [] : [{ name: 'wordframes', argv: y('wordframes', cutFile, ...(final ? ['--final'] : [])), ...(final ? {} : { warnOnly: true }) }]),
    // a draft only warns on QA errors too, so it reaches Resolve where one shot is fixed at a time; the final still stops
    // owner, 2026-12-15: a draft skips the QA gate (it only warned and nobody reads it before Resolve); --qa runs it, the final always does
    ...(draft && !qa ? [] : [{ name: 'qa', argv: y('qa', cutFile, ...(all ? ['--full'] : ['--changed']), '--gate', ...(final ? ['--final', ...(all ? ['--full-scan'] : [])] : []), ...d), ...(final ? {} : { warnOnly: true }) }]),
  )
  if (resolve) steps.push({ name: 'resolve', resolve: true })
  const left = skipList(skip)
  return left.length ? steps.filter(s => !left.includes(s.name)) : steps
}

/** Last non-empty lines of a text. */
export const tail = (text, n) => String(text).split('\n').filter(l => l.trim()).slice(-n)

const fmtSec = s => (s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s` : `${s.toFixed(1)} s`)

/** One summary line per step: "  qa        ok     2 min 05 s  <note>". */
export const summaryLine = ({ name, ok, sec, note = '' }) => `  ${name.padEnd(9)} ${(ok ? 'ok' : 'FAILED').padEnd(7)}${fmtSec(sec).padStart(10)}  ${note}`.trimEnd()

/**
 * Where a step's time went, one line each: focus gives its motion renders (profile, how many rendered or kept, the slowest shots),
 * qa gives its phases when it timed them, else its counts. Printed at the end of a build and written to <cut>-summary.log.
 */
export function detailLines(row) {
  const d = row.detail ?? {}
  const out = []
  const sec = x => `${Number(x).toFixed(1)} s`
  if (d.motion) {
    const shots = d.motion.shots ?? []
    const cached = shots.filter(x => x.cached).length
    const slow = shots.filter(x => !x.cached).sort((a, b) => b.sec - a.sec).slice(0, 3).map(x => `${x.name} ${sec(x.sec)}`)
    out.push(`${row.name}: motion renders ${sec(d.motion.sec)} (${d.motion.profile}), ${shots.length - cached} rendered, ${cached} cached${slow.length ? `; slowest ${slow.join(', ')}` : ''}`)
  }
  if (d.timeline?.phases) out.push(`${row.name}: ${phasesLine(d.timeline).replace(/^timeline phases: /, 'phases ')}`)
  if (d.story) out.push(`${row.name}: ${d.story.errors} errors, ${d.story.warnings} warnings`)
  if (d.clipSound?.beats) out.push(`${row.name}: clip sound ${sec(d.clipSound.sec)}, ${d.clipSound.rendered} rendered, ${d.clipSound.cached} cached`)
  if (d.qa?.phases) out.push(`${row.name}: ${Object.entries(d.qa.phases).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${sec(v)}`).join(', ')}`)
  else if (d.qa) out.push(`${row.name}: ${d.qa.errors} errors, ${d.qa.warnings} warnings${d.qa.mode ? ` (${d.qa.mode})` : ''}`)
  // the owner reads these: an error that was waived, with its reason
  for (const l of d.qa?.waivedErrors ?? []) out.push(`${row.name}: ${l}`)
  return out
}

/** The end-of-build text: a line per step with its time, the total, then the detail lines. */
export function summaryText(done, total, ok) {
  return [...done.map(summaryLine), `  ${'total'.padEnd(9)} ${(ok ? 'ok' : 'stopped').padEnd(7)}${fmtSec(total).padStart(10)}`, ...done.flatMap(detailLines).map(l => `    ${l}`)].join('\n')
}

/**
 * Runs the steps in order and stops at the first failure. run(step, logFile) resolves { ok, output, notes? }; notes are printed in full.
 * Returns { ok, steps: [{ name, ok, sec, note, log }] } and appends a line to timings.jsonl in logDir.
 */
export async function runBuild(steps, { run, logDir, label, now = () => Date.now(), print = console.log }) {
  fs.mkdirSync(logDir, { recursive: true })
  const done = []
  const t0 = now()
  for (const step of steps) {
    const log = path.join(logDir, `${label}-${step.name}.log`)
    // the step writes its sub-timings (shots, QA rules) to this file; the build reads it after the step
    const stats = path.join(logDir, `${label}-${step.name}.stats.json`)
    fs.rmSync(stats, { force: true })
    step.stats = stats
    const s0 = now()
    const res = await run(step, log)
    const { output, notes = [] } = res
    // a warn-only step that fails is reported and the build goes on
    const warned = !res.ok && step.warnOnly
    const ok = Boolean(res.ok || warned)
    if (warned) notes.push(`warning, the draft goes on: ${tail(output, 1)[0] ?? ''} (see ${log})`)
    const sec = (now() - s0) / 1000
    const row = { name: step.name, ok, sec, note: ok ? (tail(output, 1)[0] ?? '').slice(0, 100) : `see ${log}`, log, detail: readStepStats(stats) ?? undefined }
    done.push(row)
    print(summaryLine(row))
    // a line the owner must act on even when the step is ok (the master preset reminder), in full
    if (ok) for (const n of notes) print(`    ${n}`)
    if (!ok) {
      for (const l of tail(output, FAIL_TAIL)) print(`    ${l}`)
      break
    }
  }
  const ok = done.length === steps.length && done.every(s => s.ok)
  const total = (now() - t0) / 1000
  print(`  ${'total'.padEnd(9)} ${(ok ? 'ok' : 'stopped').padEnd(7)}${fmtSec(total).padStart(10)}`)
  for (const l of done.flatMap(detailLines)) print(`    ${l}`)
  try { fs.writeFileSync(path.join(logDir, `${label}-summary.log`), `${new Date(t0).toISOString()}\n${summaryText(done, total, ok)}\n`) } catch { /* a log must not fail a build */ }
  logRun('build', { at: new Date(t0).toISOString(), cut: label, ok, total: +total.toFixed(1), steps: done.map(({ name, ok: o, sec, detail }) => ({ name, ok: o, sec: +sec.toFixed(1), ...(detail ? { detail } : {}) })) }, path.join(logDir, 'timings.jsonl'))
  return { ok, steps: done }
}

/** Runs node with argv, all output to logFile. */
function runNode(step, logFile) {
  return new Promise(resolve => {
    const fd = fs.openSync(logFile, 'w')
    const child = spawn(process.execPath, step.argv, { stdio: ['ignore', fd, fd], env: { ...process.env, ...(step.stats ? { YT_STEP_STATS: step.stats } : {}) } })
    child.on('close', code => {
      fs.closeSync(fd)
      resolve({ ok: code === 0, output: fs.readFileSync(logFile, 'utf8') })
    })
    child.on('error', e => {
      fs.closeSync(fd)
      resolve({ ok: false, output: e.message })
    })
  })
}

const unlua = s => s.replace(/\\(.)/g, (_, c) => ({ n: '\n', r: '\r' })[c] ?? c)

/** The fields of next-import.lua that the build reports: { fcpxml, timelineName, project, report }, or null. */
export function readHandoff(file) {
  return fs.existsSync(file) ? readHandoffText(fs.readFileSync(file, 'utf8')) : null
}

export function readHandoffText(text) {
  const field = k => {
    const m = new RegExp(`\\b${k} = "((?:[^"\\\\]|\\\\.)*)"`).exec(text)
    return m ? unlua(m[1]) : null
  }
  return { fcpxml: field('fcpxml'), timelineName: field('timelineName'), project: field('project'), report: field('report'), cutHash: field('cutHash') || null }
}

/**
 * Whether a hand-off is this build's: its FCPXML sits in this video's output folder and it names the timeline
 * this build made, and (with cutHash, the stamp of the cut list now) it was made from this cut list. Returns null when it is, else why not.
 */
export function checkHandoff(h, { output, expected, installed = null, handoffFile = null, cutHash = null }) {
  if (!h) return 'there is no hand-off file; run yt cut timeline'
  if (installed && handoffFile && path.resolve(installed) !== path.resolve(handoffFile)) return `the installed Resolve script reads ${installed}, but this video writes ${handoffFile}; run yt cut install-resolve in this video folder`
  if (!h.fcpxml || !path.resolve(h.fcpxml).startsWith(path.resolve(output) + path.sep)) return `the hand-off is for another video (${h.fcpxml})`
  if (expected && h.timelineName !== expected) return `the hand-off names another timeline ("${h.timelineName}", this build made "${expected}")`
  if (cutHash) {
    if (!h.cutHash) return 'the hand-off has no cut stamp, so it cannot be shown to match the cut list; run yt cut timeline'
    if (h.cutHash !== cutHash) return `the hand-off was made from a different cut list (stamp ${h.cutHash.slice(0, 8)}, the cut list now ${cutHash.slice(0, 8)}); run yt cut timeline`
  }
  return null
}

/**
 * The last line of a round: the timeline, and whether Resolve has it. handoff is null when no timeline was built.
 * imported: the name Resolve gave it, when the import renamed it. draft: a yt build --draft round.
 */
export function finalLine(handoff, { resolve, ok, draft = false, imported = null }) {
  if (!handoff) return 'No new timeline was built this round.'
  const name = resolve && ok && imported ? imported : handoff.timelineName
  const what = draft ? `Draft timeline "${name}"` : `Timeline "${name}"`
  const tail = draft ? ' It is a draft (first-person and voice checks only warned), so it never counts as final.' : ''
  if (resolve && ok) return `${what} is in Resolve, project "${handoff.project}". Open it there.${tail}`
  if (resolve) return `${what} is built, but Resolve does not have it yet: import it by hand (steps above).${tail}`
  return `${what} is built. Resolve was not touched; run yt build --resolve to import it.${tail}`
}

/**
 * The Resolve step of a build: click the menu script for this list's hand-off (mineText, as the timeline step wrote
 * it) and judge the report. The main cut goes through next-import.lua. A Short goes through the one-time file
 * next-import-once.lua, written just for the click and removed after it, so next-import.lua is never touched. Any
 * other list is refused. Returns { ok, output, notes? } and writes the output to log.
 */
export async function importStep({ file, root, config, mineText, log }, {
  run = runResolve, machineFor = machine,
  installed = () => (fs.existsSync(INSTALLED) ? fs.readFileSync(INSTALLED, 'utf8').trim() : null),
  scriptText = () => installedScriptText(config),
  prune = pruneAfterImport,
} = {}) {
  const done = (r) => { fs.writeFileSync(log, r.output + '\n'); return r }
  const handoffName = importFileName(file, root)
  const mainFile = path.join(config.paths.outputBase, 'next-import.lua')
  const onceFile = path.join(config.paths.outputBase, ONCE_IMPORT)
  const short = Boolean(config.short)
  // only the main cut and a Short are clicked in: the menu script reads next-import.lua, which no other list may write
  if (handoffName !== 'next-import.lua' && !short) {
    return done({ ok: false, output: `${path.basename(file)} is not the main cut (cut.json), so it is not imported by the build; its import file is ${handoffName}, copy it over next-import.lua to import it on purpose` })
  }
  if (short) {
    const text = scriptText()
    if (!text || !text.includes(ONCE_IMPORT)) return done({ ok: false, output: 'the installed Resolve script cannot import a Short yet: run yt cut install-resolve, then restart Resolve once' })
  }
  // the cut list as it is now, read again: an edit made while the round ran makes the hand-off stale
  let nowRaw = null
  try { nowRaw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* lint reported it */ }
  const h = mineText && readHandoffText(mineText)
  const wrong = checkHandoff(h, { output: config.paths.output, expected: h?.timelineName, installed: installed(), handoffFile: mainFile, cutHash: nowRaw ? cutStampOf({ raw: nowRaw, file, root }) : null })
  if (wrong) return done({ ok: false, output: wrong })
  // an installed menu script older than the foundation's copy still imports, but misses the newer fixes (the renamed
  // duplicate, the Short's once file): say so once, the import goes on
  const stale = scriptStateOf(scriptText()) === 'old' ? "the installed Resolve script is older than the foundation's copy: run yt cut install-resolve, then restart Resolve once" : null
  const spec = { fcpxml: h.fcpxml, project: h.project, scriptName: config.resolve.scriptName, waitSec: config.resolve.waitSec, launchWaitSec: config.resolve.launchWaitSec, expected: h.timelineName }
  let r
  if (short) {
    spec.size = { width: nowRaw?.width ?? config.timeline.width, height: nowRaw?.height ?? config.timeline.height }
    fs.writeFileSync(onceFile, mineText)
    try {
      r = await run(spec, machineFor(h.report))
    } finally {
      // a click that timed out may still run in Resolve: it must then find the Short's file, not fall back to
      // next-import.lua and import the long cut. The next long import removes the leftover before its own click.
      if (!r?.timedOut) fs.rmSync(onceFile, { force: true })
    }
    if (r.timedOut) r = { ...r, output: `${r.output}\nResolve did not answer in time; the Short import may still run. Check the timelines before pruning.` }
  } else {
    // a once file left by a Short click that died would be imported in place of this one
    fs.rmSync(onceFile, { force: true })
    fs.writeFileSync(mainFile, mineText)
    r = await run(spec, machineFor(h.report))
  }
  // only now is the built timeline in Resolve, so only now may yt export check use its record (under the name Resolve gave it)
  if (r.ok) markTimelineImported(config, h.timelineName, new Date(), r.timeline ?? null)
  // remember what Resolve has now, so the next round swaps only the clips that change (lib/resolve-patch.mjs)
  const patched = r.ok && /^patch=ok$/m.test(r.output)
  if (r.ok) {
    try {
      const next = JSON.parse(fs.readFileSync(path.join(config.paths.output, 'resolve-state-next.json'), 'utf8'))
      fs.writeFileSync(path.join(config.paths.output, 'resolve-state.json'), JSON.stringify({ ...next, timeline: r.timeline ?? next.timeline }, null, 1))
    } catch { /* no state: the next round imports a whole timeline */ }
    const failed = /^patch_error=(.*)$/m.exec(r.output)
    const note = patched ? `Resolve: updated ${/^patched=(\d+)$/m.exec(r.output)?.[1] ?? '?'} clips in the existing timeline "${r.timeline}", no new timeline` : failed ? `Resolve could not update the clips in place (${failed[1]}), so it imported a whole new timeline` : null
    if (note) r = { ...r, output: `${r.output}\n${note}`, notes: [...(r.notes ?? []), note] }
  }
  // resolve.prune.afterImport: drop the older timelines (the newest keepNewest per name prefix stay) once this one is in
  if (r.ok && !patched && config.resolve.prune?.afterImport === true) {
    const lines = []
    let code = 1
    try { code = await prune({ root, config, log: (l) => lines.push(l) }) } catch (e) { lines.push(`prune failed: ${e.message}`) }
    const note = `prune after import ${code === 0 ? 'done' : 'did not finish (the import is fine; run yt cut prune-resolve)'}:\n${lines.join('\n')}`
    r = { ...r, output: `${r.output}\n${note}`, notes: [...(r.notes ?? []), note] }
  }
  if (stale) r = { ...r, output: `${r.output}\n${stale}`, notes: [...(r.notes ?? []), stale] }
  return done(r)
}

export async function build({ root, config, file }, opts = {}) {
  if (opts.draft && opts.final) {
    console.error('yt build: use --draft or --final, not both: a draft timeline never counts as final')
    return false
  }
  if (isRecording(config, root)) {
    console.error('yt build: OBS is recording; renders would make the recording stutter. Run it after yt rec stop.')
    return false
  }
  // the owner judges the storyboard before anything renders for real
  let raw = null
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* lint reports a broken cut list */ }
  // the count of lines not in the voice style is the first line of the output, a warning in a draft (voiceStyleGate stops a final one)
  if (raw?.beats?.length && !shortOf(file, root)) {
    try { const count = voiceStyleCountLine(root, raw, { config }); if (count) console.log(count) } catch { /* voiceStyleGate says when the lines cannot be checked */ }
  }
  if (raw?.beats?.length) {
    const gate = storyboardGate(listDir(file, root), raw, { config, final: Boolean(opts.final), motion: motionListFor(file, root)?.list ?? null })
    if (!gate.ok) {
      console.error(`yt build: ${gate.message}`)
      return false
    }
    if (gate.message) console.log(`yt build: note: ${gate.message}`)
    // the owner's shot requirements: every line mapped, the judged ones answered for this cut (tools/shotreq). A build for the
    // critic (--for-review) renders but hands nothing over: no Resolve import
    if (!shortOf(file, root)) {
      const req = shotReqGate({ root, raw, file })
      // owner, 2026-12-14: "put to resolve the draft as soon as possible ... it's much faster to fix there": a draft
      // only warns, so it reaches Resolve before the critic's verdict; the final still needs a fresh verdict
      if (!req.ok && !opts.final && !opts.forReview) {
        console.log(`yt build: warning, draft goes on without it: ${req.message}`)
      } else if (!req.ok) {
        if (!opts.forReview) {
          console.error(`yt build: ${req.message}. To make a preview for the critic only, run yt build --for-review`)
          return false
        }
        console.log(`yt build: for review only, nothing is handed to the owner or imported: ${req.message}`)
        opts = { ...opts, resolve: false }
      }
    }
    if (!shortOf(file, root)) {
      // the judge, critic and beat-check files must come from Codex when the role says codex: a warning, and a stop on a final
      const codex = stepsCodexProblems({ root, config, steps: ['idea', 'hook', 'packaging', 'style', 'script', 'storyboard', 'music', 'sfx', 'build', 'data'], final: Boolean(opts.final) })
      for (const w of codex.warn) console.log(`yt build: warning: ${w}`)
      if (codex.stop.length) {
        console.error(`yt build: ${codex.stop.join('; ')}`)
        return false
      }
      let source
      try { source = voiceSourceGate(root, raw, { config, final: Boolean(opts.final) }) } catch (e) { source = { ok: !opts.final, message: `the source of the voice lines could not be checked: ${e.message}` } }
      if (!source.ok) {
        console.error(`yt build: ${source.message}`)
        return false
      }
      if (source.message) console.log(`yt build: warning: ${source.message}`)
      let style
      try { style = voiceStyleGate(root, raw, { config, final: Boolean(opts.final) }) } catch (e) { style = { ok: !opts.final, message: `the style of the voice lines could not be checked: ${e.message}` } }
      if (!style.ok) {
        console.error(`yt build: ${style.message}`)
        return false
      }
      if (style.message) console.log(`yt build: warning: ${style.message}`)
      let clarity
      try { clarity = voiceClarityGate(root, raw, { config, final: Boolean(opts.final) }) } catch (e) { clarity = { ok: !opts.final, message: `the lines could not be checked for clarity: ${e.message}` } }
      if (!clarity.ok) {
        console.error(`yt build: ${clarity.message}`)
        return false
      }
      if (clarity.message) console.log(`yt build: warning: ${clarity.message}`)
    }
  }
  const unmined = momentsNote(root, statePaths(config, root).dir)
  if (unmined) console.log(`yt build: note: ${unmined}`)
  const label = path.basename(file, '.json')
  const logDir = path.join(config.paths.output, 'build')
  const handoffName = importFileName(file, root)
  const handoffFile = path.join(config.paths.outputBase, handoffName)
  let steps
  try { steps = buildSteps(file, { config, root, ...opts }) } catch (e) { console.error(`yt build: ${e.message}`); return false }
  // the steps left out on the owner's words (only those this round would have run)
  const skipped = skipList(opts.skip).filter(n => buildSteps(file, { config, root, ...opts, skip: [] }).some(s => s.name === n))
  console.log(`yt build ${label}: ${steps.map(s => s.name).join(', ')}  (logs in ${logDir})`)
  if (skipped.length) console.log(`yt build: skipped ${skipped.join(', ')} on the owner's words: "${opts.why}"`)
  if (opts.draft && !steps.some(s => s.name === 'wordframes')) console.log('yt build: wordframes skipped in a draft (only a final runs it; --wordframes or config wordframes.draft: true turns it on)')
  // the hand-off as this build's timeline step wrote it: another video's build may write the shared file
  // while this one previews and gates, so it is put back just before the click, and the report must name it
  let mine = null
  let imported = null
  const resolveStep = async (_step, log) => {
    const r = await importStep({ file, root, config, mineText: mine?.text ?? null, log })
    if (r.ok) imported = r.timeline ?? null
    return r
  }
  const run = async (s, log) => {
    if (s.resolve) return resolveStep(s, log)
    const r = await runNode(s, log)
    if (s.name === 'timeline' && r.ok && fs.existsSync(handoffFile)) mine = { text: fs.readFileSync(handoffFile, 'utf8') }
    return r
  }
  const { ok, steps: done } = await runBuild(steps, { run, logDir, label })
  const built = done.some(s => s.name === 'timeline' && s.ok)
  // a final that left steps out says so in the timeline record, so yt export check cannot pass silently
  if (opts.final && skipped.length && built) {
    const rec = readRecord(lastTimelineFile(config))
    if (rec) writeRecord(lastTimelineFile(config), { ...rec, skipped: { steps: skipped, why: opts.why ?? '' } })
  }
  const resolveRow = done.find(s => s.name === 'resolve')
  console.log(finalLine(built && mine ? readHandoffText(mine.text) : null, { resolve: Boolean(opts.resolve) && Boolean(resolveRow), ok: Boolean(resolveRow?.ok), draft: Boolean(opts.draft), imported }))
  return ok
}

export async function main(args) {
  whyOf() // --why "text": what this run is for, kept in timings.jsonl
  const skipAt = args.indexOf('--skip')
  const skip = skipAt >= 0 ? skipList(args[skipAt + 1]?.startsWith('--') ? '' : args[skipAt + 1]) : []
  if (skipAt >= 0 && !skip.length) { console.error(`yt build: --skip needs step names, e.g. --skip honesty,qa (steps: ${SKIPPABLE.join(', ')})`); return false }
  if (skip.length && !whyOf()) { console.error('yt build: --skip needs --why "<the owner\'s words>": a step is left out only on their word'); return false }
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { console.error(`yt build: ${e.message}`); return false }
  if (!root) { console.error(`yt build: run it in a video folder (no video.json in ${process.cwd()} or above)`); return false }
  let config
  try {
    ;({ config } = loadConfig(root))
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e
    console.error(`yt build: ${e.message}`)
    return false
  }
  const file = buildTarget(args, { root, cwd: process.cwd() })
  if (!fs.existsSync(file)) { console.error(`yt build: no cut list at ${file}`); return false }
  // a Short (shorts/<name>/cut.json) builds in its own context: its own output folder, size and voice
  let listCfg
  try { listCfg = listConfig(config, { root, file }) } catch (e) { console.error(`yt build: ${e.message}`); return false }
  const lock = acquireBuildLock(config, { wait: !args.includes('--no-wait') })
  if (lock.busy) { console.error(`yt build: another build is running on this video (${lock.busy}). Wait for it to end, or run again without --no-wait to queue.`); return false }
  try {
    return await build({ root, config: listCfg, file }, { final: args.includes('--final'), draft: args.includes('--draft'), all: args.includes('--all'), resolve: args.includes('--resolve'), full: args.includes('--full'), forReview: args.includes('--for-review'), verify: !args.includes('--no-verify'), qa: args.includes('--qa'), wordframes: args.includes('--wordframes'), skip, why: whyOf() })
  } finally {
    lock.release()
  }
}

/** The list yt build works on: the one named, else the Short whose folder this runs in, else the long cut. */
export function buildTarget(args, { root, cwd }) {
  const named = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--why' && args[i - 1] !== '--skip')
  return named ? path.resolve(named) : defaultList(root, cwd)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(ok => process.exit(ok ? 0 : 1))
}
