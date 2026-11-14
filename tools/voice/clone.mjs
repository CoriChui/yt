// yt voice clone read [cut.json] [--beats 3,7-9] [--dry-run]
//   The owner's cloned voice reads the voice lines (text to speech), one cached file per line with its neighbours as
//   context, then one reading in script order to <output>/audio/voice-clone.wav with voice-clone.json next to it.
// yt voice clone revoice [file] [--dry-run]
//   The owner's booth reading (default <output>/audio/voice-assembled.wav) re-voiced piece by piece in the clone (speech
//   to speech), keeping each piece's place, length and level, to voice-revoiced.wav with voice-revoiced.json.
// yt voice clone mark [cut.json] [--write]
//   Lists every beat whose line is in the clone (the sidecar of voice.file) and has no `synthetic`; --write adds it.
// Only the owner's clone (voice.clone.voiceId, from config only). The key is read from the Keychain at call time and
// never printed. --dry-run says what would be sent and sends nothing. Read and revoice refuse while OBS records.
// See docs/how-to/clone-the-voice.md.
import fs from 'node:fs'
import path from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { boothLines } from './lib/booth-lines.mjs'
import { decodeFile, parseBeats, runRead, runRevoice, sidecarFor } from './lib/clone.mjs'
import { cloneConfig, vendorClient } from './lib/clone-vendor.mjs'

export const USAGE = 'usage: yt voice clone read [cut.json] [--beats 3,7-9] [--dry-run] | yt voice clone revoice [file] [--dry-run] | yt voice clone mark [cut.json] [--write]'
const RECORDING = 'OBS is recording; run it after yt rec stop'

const fail = (msg) => {
  console.error(`yt voice clone: ${String(msg).replace(/\s*\n\s*/g, ' ')}`)
  process.exit(1)
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

/** Flags and positionals: flags with a value are named in `valued`. */
function parseArgs(args, valued = [], flags = []) {
  const opt = {}
  const pos = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (valued.includes(a)) {
      if (args[i + 1] === undefined) fail(`${a} needs a value; ${USAGE}`)
      opt[a] = args[++i]
    } else if (flags.includes(a)) opt[a] = true
    else if (a.startsWith('--')) fail(`unknown option ${a}; ${USAGE}`)
    else pos.push(a)
  }
  if (pos.length > 1) fail(USAGE)
  return { opt, pos }
}

function project() {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice clone')
  return { root, config }
}

function pronounce(root, config) {
  const file = path.resolve(root, expandHome(config.voice?.pronounce ?? 'pronounce.json'))
  return fs.existsSync(file) ? readJson(file, 'the pronunciations') : {}
}

function needVoiceId(cfg) {
  if (!cfg.voiceId) fail('voice.clone.voiceId is not set: put the id of your cloned voice in video.json (voice.clone.voiceId)')
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

async function read(args) {
  const { opt, pos } = parseArgs(args, ['--beats'], ['--dry-run'])
  const { root, config } = project()
  const cfg = cloneConfig(config)
  needVoiceId(cfg)
  const dryRun = !!opt['--dry-run']
  if (!dryRun && isRecording(config, root)) fail(RECORDING)
  const cutFile = path.resolve(root, pos[0] ?? 'cut.json')
  if (!fs.existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  let only = null
  let lines
  try {
    if (opt['--beats']) only = parseBeats(opt['--beats'])
    lines = boothLines(readJson(cutFile, 'the cut list'), { config })
  } catch (e) {
    fail(e.message)
  }
  if (!lines.length) fail(`no voice lines in ${cutFile}`)
  const outDir = path.join(config.paths.output, 'audio')
  const client = vendorClient({ keychain: cfg.keychain })
  let r
  try {
    r = await runRead({ lines, cfg, voiceId: cfg.voiceId, pron: pronounce(root, config), only, outDir, dryRun, client, gapSec: config.voice?.assemble?.gapSec ?? 0.6, log: (m) => console.log(m) })
  } catch (e) {
    fail(e.message)
  }
  if (dryRun) {
    console.log(`dry run: ${plural(r.toMake, 'line')} to make (${plural(r.chars, 'character')}), ${r.cached} cached; nothing was sent`)
    return
  }
  console.log(`made ${plural(r.made, 'line')}, ${r.cached} cached`)
  if (!r.wrote) {
    console.log(`not written yet: ${plural(r.missing.length, 'line')} not made (${r.missing.join(', ')}); run yt voice clone read without --beats`)
    return
  }
  console.log(`wrote ${r.wrote} and its sidecar voice-clone.json`)
  console.log('next: yt audio loudness --fix, yt audio transcribe, yt audio script-check, yt audio retime, then point voice.file at the .loud.wav and run yt voice clone mark --write (docs/how-to/clone-the-voice.md)')
}

async function revoice(args) {
  const { opt, pos } = parseArgs(args, [], ['--dry-run'])
  const { root, config } = project()
  const cfg = cloneConfig(config)
  needVoiceId(cfg)
  const dryRun = !!opt['--dry-run']
  if (!dryRun && isRecording(config, root)) fail(RECORDING)
  const outDir = path.join(config.paths.output, 'audio')
  const file = pos[0] ? path.resolve(pos[0]) : path.join(outDir, 'voice-assembled.wav')
  if (!fs.existsSync(file)) fail(`no reading at ${file}; run yt voice assemble first, or name the file`)
  const plan = sidecarFor(file)
  if (!fs.existsSync(plan)) fail(`no ${path.basename(plan)} next to ${file}: revoice works on yt voice assemble's reading, which says where each piece is`)
  const assembled = readJson(plan, 'the assemble report')
  if (!Array.isArray(assembled.pieces) || !assembled.pieces.every((p) => Number.isFinite(p?.at) && Number.isFinite(p?.sec))) fail(`${plan} has no piece times; run yt voice assemble again`)
  const boothFile = assembled.booth ?? path.join(outDir, 'booth.json')
  if (!fs.existsSync(boothFile)) fail(`no booth state at ${boothFile}; the lines' beats and text come from it`)
  const booth = readJson(boothFile, 'the booth state')
  let r
  try {
    const samples = decodeFile(file)
    const client = vendorClient({ keychain: cfg.keychain })
    r = await runRevoice({ samples, pieces: assembled.pieces, booth, cfg, voiceId: cfg.voiceId, outDir, dryRun, client, log: (m) => console.log(m) })
  } catch (e) {
    fail(e.message)
  }
  if (dryRun) {
    console.log(`dry run: ${plural(r.toMake, 'piece')} to make (${r.seconds.toFixed(1)} s of audio), ${r.cached} cached; nothing was sent`)
    return
  }
  console.log(`made ${plural(r.made, 'piece')}, ${r.cached} cached${r.skipped ? `, ${r.skipped} skipped (under 0.3 s or silent)` : ''}`)
  console.log(`wrote ${r.wrote} and its sidecar voice-revoiced.json`)
  console.log('next: yt audio loudness --fix, yt audio transcribe, yt audio script-check, yt audio retime, then point voice.file at the .loud.wav and run yt voice clone mark --write (docs/how-to/clone-the-voice.md)')
}

const COMMANDS = { read, revoice }

export async function runClone(args) {
  const [cmd, ...rest] = args
  if (!Object.hasOwn(COMMANDS, cmd ?? '')) fail(USAGE)
  await COMMANDS[cmd](rest)
}
