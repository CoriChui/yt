#!/usr/bin/env node
// yt voice approve [--base cut.json] [--changes voice-changes.json] [--out voice-approved.json]
// Builds the approved voice list { beat label: line }: the voice lines of a frozen base cut with every
// owner-approved change applied in order. The QA rule voice-approved compares every beat's voice with it.
// Edit the changes file (never the list) to approve a new line; each change carries the owner's words.
// Defaults come from config.voice (base, changes, approved), relative to the video folder.
// yt voice claims [--cut cut.json]
// Checks the claim manifest (voice-claims.json) against its sources: moments, files, timestamps.
// See docs/how-to/source-the-voice-lines.md and docs/reference/voice-claims.md.
// See docs/how-to/approve-voice-lines.md and schema/voice-changes.schema.json.
// yt voice assemble [--allow-missing]
// One reading from the booth's chosen takes (<output>/audio/booth.json, takes in voice.booth.takes), the lines in script
// order, to <output>/audio/voice-assembled.wav with a report next to it. Then the usual chain: yt audio cleanup, loudness,
// transcribe, script-check, retime. A line with no take stops it; --allow-missing writes it anyway for a rough listen.
// yt voice booth [cut.json] [--port N]
// A local page to record the voice against the cut: the preview without a voice track (yt cut preview --no-voice) plays while the
// script scrolls past a reading arrow; takes go to voice.booth.takes (new files, locked once closed); the state is
// <output>/audio/booth.json. Port 0 (a free one) unless --port. Then yt voice assemble.
// yt voice free record <picture.mp4> | trims | approve <ids|all> | reject <ids> | build | retime [--apply] | status
// Free take, for a video with voice.mode "free": the owner talks over the finished picture, the take is trimmed (repeats, false
// starts, stalls, dead air) only on their yes, and voice-free.map.json says where each phrase sat against the picture.
// See free.mjs and docs/how-to/talk-over-the-picture.md.
// yt voice build-listener
// Builds the speech listener the booth uses (swiftc, once, into voice.booth.listen). The booth builds it itself when it is missing.
// See docs/how-to/record-the-voice.md.
// yt voice bank [--part N | --situation <name>] | sheet [cut.json] | lint [voice-draft.json] | spoken [voice-draft.json] | pick [voice-draft.json] [--port N]
// Before a recording: the phrase bank, the sheet (the script writer's in lines mode, a talking sheet in free mode), the
// warnings about a voice draft and the page the owner picks lines on. See draft.mjs, pick.mjs and docs/how-to/draft-the-voice.md.
// yt voice edit set|replace|clear|show|render|apply, yt voice when <beat> "phrase" | --at <time>: word-level edits of recorded lines,
// a new take for a line, and beat + phrase to timeline time (edit.mjs, docs/how-to/edit-voice-lines.md).
// yt voice talk [--aloud "<words>"] | pass [check | yes | apply [--write]] [--port N] | swap "<old>" "<new>"
// After the picks: the whole script in order to read aloud, a pass that proposes line changes with a before and after page, and a
// word swapped over every line. See pass.mjs and docs/how-to/hold-the-script-together.md.
// yt voice pace [cut.json] [--booth] [--shots <file>] [--estimate] [--write]   beat lengths from the guide voice: room in the
// booth, pauses by kind, shots cut to the phrase (pace.mjs, docs/how-to/pace-a-cut-before-the-voice.md).
// yt voice guide [cut.json] [--gap 0.2] [--out file.wav]   the guide voice reads every line, placed on the timeline (never over the line
// before) and mixed into one draft wav as long as the cut, with a report of each line late or past its slot (guide.mjs).
// yt voice guide match [--write]: match the guide speed to the median clone speaking rate.
// yt voice clone read|revoice|mark|apply|takes: the owner's cloned voice (clone.mjs, docs/how-to/clone-the-voice.md).
// yt voice live: the default way to draft the lines in lines mode, one call per moment of the cut, then a rewrite, the fact check
// and a cold reader (live.mjs, docs/how-to/draft-the-voice.md). yt voice picks: the picked lines as the cut needs them.
// yt voice bakeoff [--beats <n|list>] [--writers codex,claude]: a blind writer-model bakeoff (bakeoff.mjs); it informs --writer-model, picks no line
// yt voice quotes [--top N]: the models' own real sentences worth quoting (quotes.mjs, owner 2026-12-15, C367)
// yt voice auto [...]: yt picks the lines itself with a Codex judge panel (auto.mjs, owner 2026-12-15)
// yt voice gold build|list|show: the gold set, real talk at replayed and skipped moments (gold.mjs); the writer and the judges read an excerpt.
// yt voice verdict <beat|line> like|reject "<words>" | --seed | --list: the owner's gold and reject lines (lib/verdicts.mjs)
// yt voice night-pick <beat> <version> --night <folder> --words "<words>": an overnight build's pick for a beat the owner has not
// picked, under the owner's standing words; the owner's own pick replaces it. picks --night lists those lines too (draft.mjs).
// yt voice factcheck [voice-draft.json] [--fix]: every version against its beat's facts, with a model call on the owner's runtime
// login; --fix rewrites unpicked flagged lines (factcheck.mjs, docs/how-to/draft-the-voice.md).
// yt voice facts picture [--beats 3,5] [--cut cut.json] [--preview file.mp4 | --source]: start, middle and end frames,
// a sheet per footage beat, and beat-labelled picture facts in voice-facts.json (facts.mjs).
// yt voice judge pack [--ours file] [--versions] [--calibration file] | score: the fair blind test (judge.mjs, docs/how-to/draft-the-voice.md).
// yt voice style list|show|pick|new|check: the voice styles a video picks from (style.mjs, docs/how-to/pick-a-voice-style.md).
// yt voice measure text|pace|lexicon: narrator measures over caption files for a new style (measure.mjs, docs/how-to/make-a-voice-style.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { runClaims } from '../roughcut/lib/claims-run.mjs'
import { applyChanges, baseLines, changeProblems } from '../roughcut/lib/voice-approve.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'
import { buildListener, listenBinary } from './lib/listener.mjs'
import { shortRefusal } from './lib/short-guard.mjs'
import { assemblePlan, boothProblems, renderReading, staleLines, writeWav } from './lib/assemble.mjs'

const fail = (msg) => {
  console.error(`yt voice: ${msg}`)
  process.exit(1)
}

function readJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

function approve(args) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  const opt = (name, fallback) => {
    const i = args.indexOf(name)
    return resolve(root, expandHome(i >= 0 && args[i + 1] ? args[i + 1] : fallback))
  }
  const baseFile = opt('--base', config.voice.base)
  const noShort = shortRefusal(baseFile, root, 'approve')
  if (noShort) fail(noShort)
  const changesFile = opt('--changes', config.voice.changes)
  const outFile = opt('--out', config.voice.approved)
  if (!existsSync(baseFile)) fail(`no base cut at ${baseFile}: copy the cut as it was before the first approved change, or pass --base`)
  const base = readJson(baseFile, 'the base cut')
  let changes = []
  if (existsSync(changesFile)) {
    changes = readJson(changesFile, 'the change list')
    const problems = [...validate('voice-changes', changes), ...(Array.isArray(changes) ? changeProblems(changes) : [])]
    if (problems.length) fail(`${problems.slice(0, 8).join('\n')}${problems.length > 8 ? `\n...and ${problems.length - 8} more` : ''}`)
  }
  let approved
  try {
    approved = applyChanges(baseLines(base.beats), changes).approved
  } catch (e) {
    return fail(`${e.message} (${changesFile})`)
  }
  writeFileSync(outFile, `${JSON.stringify(approved, null, 1)}\n`)
  const n = Object.keys(approved).length
  console.log(`approved voice: ${n} line${n === 1 ? '' : 's'}, ${changes.length} change${changes.length === 1 ? '' : 's'}, written to ${outFile}`)
}

function claims(args) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  const i = args.indexOf('--cut')
  const cutFile = resolve(root, expandHome(i >= 0 && args[i + 1] ? args[i + 1] : 'cut.json'))
  const noShort = shortRefusal(cutFile, root, 'claims')
  if (noShort) fail(noShort)
  if (!existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const { errors, warnings, claims: list, lines } = runClaims(root, config, readJson(cutFile, 'the cut list'))
  for (const w of warnings) console.log(`warning: ${w}`)
  if (errors.length) {
    console.log(errors.join('\n'))
    fail(`${errors.length} claim problem${errors.length === 1 ? '' : 's'}`)
  }
  const n = Object.values(list).reduce((a, l) => a + l.length, 0)
  const withClaims = Object.keys(list).length
  console.log(`claims: ${n} claim${n === 1 ? '' : 's'} on ${withClaims} line${withClaims === 1 ? '' : 's'} of ${Object.keys(lines).length}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`)
}

const [sub, ...rest] = process.argv.slice(2)
function assemble(args) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  if (config.voice?.mode === 'free') fail('this video is in free-take mode (voice.mode "free"): there are no written lines to assemble. Record with yt voice free record <picture.mp4>, then yt voice free trims and build')
  if (isRecording(config, root)) fail('OBS is recording: wait for it to stop')
  const audio = join(config.paths.output, 'audio')
  const stateFile = join(audio, 'booth.json')
  if (!existsSync(stateFile)) fail(`no booth state at ${stateFile}: record the takes in yt voice booth first`)
  const state = readJson(stateFile, 'the booth state')
  const problems = boothProblems(state)
  if (problems.length) fail(problems.join('\n'))
  // the takes read the cut as it was when they were recorded: a line edited, added or removed since then is caught here,
  // not later as a pile of word differences in script-check
  const cutFile = join(root, 'cut.json')
  if (!existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const stale = staleLines(state, readJson(cutFile, 'the cut list').beats)
  const said = (x) => (x === null ? '(none)' : `"${x}"`)
  const staleText = stale.map((x) => `line ${x.n} changed since it was recorded: ${said(x.old)} -> ${said(x.now)}`).join('\n')
  if (stale.length && !args.includes('--allow-missing')) fail(`${staleText}\nrecord it again, or reset it in the booth`)
  if (stale.length) console.log(`${staleText}\n(a rough listen only)`)
  const a = config.voice.assemble ?? {}
  const plan = assemblePlan(state, { before: a.airBeforeSec ?? 0.12, after: a.airAfterSec ?? 0.25, runGapSec: a.runGapSec ?? 1.5 })
  if (plan.missing.length && !args.includes('--allow-missing')) {
    const name = (n) => state.lines.find((l) => l.n === n)?.text ?? `line ${n}`
    fail(`${plan.missing.length} line${plan.missing.length > 1 ? 's have' : ' has'} no take:\n${plan.missing.map((n) => `  ${n}: ${name(n)}`).join('\n')}\nrecord them in the booth, or pass --allow-missing for a rough listen`)
  }
  const takes = resolve(root, expandHome(config.voice.booth?.takes ?? 'voice/takes'))
  const { samples, at } = renderReading(plan, takes, { gapSec: a.gapSec ?? 0.6 })
  mkdirSync(audio, { recursive: true })
  const wav = join(audio, 'voice-assembled.wav')
  writeWav(wav, samples)
  writeFileSync(join(audio, 'voice-assembled.json'), `${JSON.stringify({ booth: stateFile, takes, lines: plan.lines, pieces: plan.pieces.map((p, k) => ({ ...p, ...at[k] })), missing: plan.missing, sec: +(samples.length / 48000).toFixed(3) }, null, 1)}\n`)
  const joined = plan.pieces.filter((p) => p.lines.length > 1).length
  console.log(`wrote ${wav}: ${plan.lines.length - plan.missing.length} of ${plan.lines.length} lines from ${new Set(plan.pieces.map((p) => p.file)).size} takes, ${plan.pieces.length} pieces${joined ? ` (${joined} read in one run)` : ''}, ${(samples.length / 48000).toFixed(1)} s`)
  if (plan.missing.length) console.log(`missing (a rough listen only): ${plan.missing.join(', ')}`)
  console.log('next: yt audio cleanup, yt audio loudness --fix, yt audio transcribe, yt audio script-check, yt audio retime (docs/how-to/record-the-voice.md)')
}

// A warning only: reading the lines aloud before the booth is the owner's step, and the booth opens anyway.
async function aloudWarning(root, raw) {
  const { aloudProblem } = await import('./lib/talk.mjs')
  const file = join(root, 'voice-aloud.json')
  const texts = (raw.beats ?? []).filter((b) => b?.ownSound !== true).map((b) => String(b?.voice ?? '').trim()).filter(Boolean)
  const why = aloudProblem(texts, existsSync(file) ? readJson(file, 'voice-aloud.json') : null)
  if (why) console.log(`warning: ${why}`)
}

async function booth(args) {
  const pos = []
  let port
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port') {
      port = Number(args[++i])
      if (!Number.isInteger(port) || port < 0 || port > 65535) fail('--port needs a port number (0 picks a free one)')
    } else pos.push(args[i])
  }
  if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt voice booth [cut.json] [--port N]')
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  const cutFile = resolve(pos[0] ?? join(root, 'cut.json'))
  const noShort = shortRefusal(cutFile, root, 'booth')
  if (noShort) fail(noShort)
  if (!existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const { runBooth } = await import('./booth.mjs')
  const raw = readJson(cutFile, 'the cut list')
  if (config.voice?.mode !== 'free') await aloudWarning(root, raw)
  try {
    await runBooth({ root, config, cutFile, raw }, { port })
  } catch (e) {
    fail(e.message)
  }
}

function buildListenerCmd() {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  const { config } = loadConfigOrExit(root ?? null, 'yt voice')
  const bin = listenBinary(config)
  const r = buildListener(bin)
  if (!r.ok) fail(`the listener did not build: ${r.error}\ninstall the Xcode command line tools: xcode-select --install`)
  console.log(`built ${bin}`)
}

if (sub === 'approve') approve(rest)
else if (sub === 'claims') claims(rest)
else if (sub === 'assemble') assemble(rest)
else if (sub === 'booth') await booth(rest)
else if (sub === 'build-listener') buildListenerCmd()
else if (sub === 'free') await (await import('./free.mjs')).runFree(rest)
else if (sub === 'edit') await (await import('./edit.mjs')).runEdit(rest)
else if (sub === 'when') await (await import('./edit.mjs')).runWhen(rest)
else if (sub === 'clone') await (await import('./clone.mjs')).runClone(rest)
else if (sub === 'style') (await import('./style.mjs')).runStyle(rest)
else if (sub === 'measure') (await import('./measure.mjs')).runMeasure(rest)
else if (sub === 'bank') (await import('./draft.mjs')).runBank(rest)
else if (sub === 'sheet') (await import('./draft.mjs')).runSheet(rest)
else if (sub === 'lint') (await import('./draft.mjs')).runLint(rest)
else if (sub === 'spoken') (await import('./draft.mjs')).runSpoken(rest)
else if (sub === 'live') await (await import('./draft.mjs')).runLive(rest)
else if (sub === 'picks') await (await import('./draft.mjs')).runPicks(rest)
else if (sub === 'factcheck') await (await import('./draft.mjs')).runFactcheck(rest)
else if (sub === 'facts') await (await import('./facts.mjs')).runFacts(rest)
else if (sub === 'judge') await (await import('./draft.mjs')).runJudge(rest)
else if (sub === 'pick') await (await import('./draft.mjs')).runPick(rest)
else if (sub === 'keep') await (await import('./draft.mjs')).runKeep(rest)
else if (sub === 'verdict') await (await import('./draft.mjs')).runVerdict(rest)
else if (sub === 'quotes') await (await import('./draft.mjs')).runQuotes(rest)
else if (sub === 'auto') await (await import('./draft.mjs')).runAuto(rest)
else if (sub === 'bakeoff') await (await import('./draft.mjs')).runBakeoff(rest)
else if (sub === 'rewrite') await (await import('./rewrite.mjs')).runRewrite(rest, { fail })
else if (sub === 'night-pick') (await import('./draft.mjs')).runNightPick(rest)
else if (sub === 'talk') await (await import('./draft.mjs')).runTalk(rest)
else if (sub === 'pass') await (await import('./draft.mjs')).runPass(rest)
else if (sub === 'pace') await (await import('./draft.mjs')).runPace(rest)
else if (sub === 'guide') await (await import('./guide.mjs')).runGuideMix(rest)
else if (sub === 'gold') await (await import('./draft.mjs')).runGold(rest)
else if (sub === 'swap') await (await import('./draft.mjs')).runSwap(rest)
else fail('usage: yt voice approve [--base cut.json] [--changes file.json] [--out file.json] | yt voice claims [--cut cut.json] | yt voice booth [cut.json] [--port N] | yt voice assemble [--allow-missing] | yt voice build-listener | yt voice free record|trims|approve|reject|build|retime|status | yt voice edit set|replace|clear|show|render|apply | yt voice when <beat> "phrase" | yt voice clone read|revoice|mark|apply|takes | yt voice style list|show|pick|new|check | yt voice measure text|pace|lexicon | yt voice bank [--part N | --situation <name>] | yt voice sheet [cut.json] | yt voice lint [voice-draft.json] | yt voice spoken [voice-draft.json] | yt voice live [--style <id>] [--model <id>] [--effort <e>] [--about "<one line>"] [--replace <id> | live] [--plan] | yt voice auto [--beats <list> | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges N|a,b,c] [--margin X] [--jobs N] [--apply] [--dry-run] | yt voice auto --undo-auto <beat> | yt voice quotes [--top N] [--runs <dir|id,...>] [--pool N] [--min X] [--dry-run] | yt voice rewrite --inputs <file> --out <file> [--rewriter <spec>] | yt voice bakeoff [--beats <n|list>] [--writers codex,<runtime>] [--versions N] [--dry-run] | yt voice keep --all-picked|--beats <list> --words "<words>" [--except <list>] | yt voice picks [voice-draft.json] [--night] | yt voice night-pick <beat> <version> --night <folder> --words "<words>" [--score N] | yt voice factcheck [voice-draft.json] [--fix] | yt voice facts picture [--beats 3,5] [--cut cut.json] [--preview file.mp4 | --source] | yt voice judge pack [--ours file] [--versions] [--calibration file] | judge score | yt voice pick [voice-draft.json] [--port N] | yt voice talk [--aloud "<words>"] | yt voice pass [check | yes --words "<words>" | apply [--write]] [--port N] | yt voice swap "<old>" "<new>" | yt voice pace [cut.json] [--booth] [--shots <file>] [--estimate] [--write] | yt voice gold build|list|show | yt voice guide [cut.json] [--gap <seconds>] [--out <file.wav>] | yt voice guide match [--write]')
