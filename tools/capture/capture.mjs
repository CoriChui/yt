#!/usr/bin/env node
// yt capture status   the capture mode, the freeze kind and tracked paths, the open card, the counts, and a
//                     warning when the tracked paths changed with no card open (an edit through the shell)
// yt capture stepped <shots.json> [--only a,b] [--again]   film pages of this Mac on their own stepped clock, headless (stepped.mjs)
// yt capture sound <shot.json> --cues <cues.json>           the sound of a stepped shot, mixed from its cue log
// yt capture replay <game.json> --replay <file> --plan <aims.json> --out <dir> [--dpr 3] [--speed s] [--slow-from s] [--end s]
//                   film a game's replay headless, the camera aimed by the plan (game-replay.mjs)
// yt capture calibrate <game.json> --replay <file> --out <dir> [--dpr 3] [--speed s]   find the page clock speed first
// yt capture queue <log> --when "<text>" -- <replay args>   wait for a line in a log (a match ended), then film
// yt capture verify <capture-dir> --events <events.jsonl>   is each moment's subject in the camera's frame
// yt capture plan <track.json> --side <name|both> [--hold 12] [--override t:rx,ry[:why]]   a camera plan from a game track
//   How-to: docs/how-to/capture-a-game-replay.md.
// In a final video it prints the off line and exits 0. How-to: docs/how-to/capture-a-build.md.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { clock, failer, shown, videoCapture } from './lib/cli.mjs'
import { readFreeze, signature, trackedPaths } from './lib/freeze.mjs'
import { readCards, readFlags, readPrompts, readState } from './lib/store.mjs'
import { exitIfOff } from './lib/settings.mjs'

// filming a page is not part of the capture switch: it works in both modes
if (['stepped', 'sound'].includes(process.argv[2])) {
  const m = await import('./stepped.mjs')
  await (process.argv[2] === 'stepped' ? m.runStepped : m.runSound)(process.argv.slice(3))
  process.exit(0)
}

// a game replay is not part of the capture switch either: it works anywhere, in a video folder or not
if (['replay', 'calibrate', 'plan', 'queue', 'verify'].includes(process.argv[2])) {
  const m = await import('./game-replay.mjs')
  const run = { replay: m.runReplay, calibrate: m.runCalibrate, plan: m.runPlan, queue: m.runQueue, verify: m.runVerify }[process.argv[2]]
  await run(process.argv.slice(3))
  process.exit(0)
}

// final mode: the off line before anything, even a usage error
exitIfOff()

const [sub, ...rest] = process.argv.slice(2)
const fail = failer('yt capture')
if (sub !== 'status' || rest.length) fail('usage: yt capture status', 2)

const cx = videoCapture('yt capture')
const { freeze } = cx.settings
const tracked = trackedPaths(freeze, cx.root)
const missing = tracked.filter((p) => !existsSync(p))
const cards = readCards(cx.paths)
const state = readState(cx.paths)
const lines = []

lines.push(`capture: build, freeze kind ${freeze.kind}`)
if (!tracked.length) lines.push('tracked paths: none (capture.freeze.paths is empty), so cards are logged but nothing is frozen')
else lines.push(`tracked paths: ${tracked.map((p) => shown(p, cx.root)).join(', ')}${missing.length ? ` (missing: ${missing.map((p) => shown(p, cx.root)).join(', ')})` : ''}`)
const closed = cards.filter((c) => c.state === 'closed').length
lines.push(`cards: ${cards.length} (${closed} closed), prompts logged: ${readPrompts(cx.paths).length}, waiting for an edit: ${state.pending.length}, flags: ${readFlags(cx.paths).length}`)
const noNote = cards.filter((c) => c.state === 'closed' && !c.changed).map((c) => c.id)
if (noNote.length) lines.push(`closed cards with no note: ${noNote.join(', ')} (yt card note <id> --changed "..." --show "...")`)
const broken = cards.filter((c) => c.freezeError).map((c) => `${c.id} (${c.freezeError})`)
if (broken.length) lines.push(`freeze problems: ${broken.join('; ')}`)

const now = tracked.length ? signature(freeze, cx.root) : null
const open = state.open ? cards.find((c) => c.id === state.open) : null
if (open) {
  const before = open.before ? readFreeze(join(cx.paths.out, open.before)) : null
  const changed = before ? before.signature !== now : null
  lines.push(`open card: ${open.id} from ${clock(open.promptAt)}, before ${before ? `frozen at ${clock(before.at)}` : 'not frozen'}${changed === null ? '' : changed ? ', tracked files changed since' : ', nothing changed yet'}`)
} else {
  lines.push('open card: none')
  // the newest freeze of the newest card: tracked files that moved since then had no card to catch them
  const last = [...cards].reverse().find((c) => c.after || c.before)
  const rec = last ? readFreeze(join(cx.paths.out, last.after ?? last.before)) : null
  if (rec && now && rec.signature !== now) lines.push(`warning: the tracked paths changed since ${last.id}'s ${last.after ? 'after' : 'before'}-freeze with no card open. If that is a new change, run yt freeze before.`)
}
console.log(lines.join('\n'))
