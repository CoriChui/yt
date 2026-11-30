// yt voice clone read [cut.json] [--beats 3,7-9] [--dry-run]
//   The owner's cloned voice reads the voice lines (text to speech), one cached file per line with its neighbours as
//   context, then one reading in script order to <output>/audio/voice-clone.wav with voice-clone.json next to it.
//   A Short (shorts/<name>/cut.json, or no list inside shorts/<name>/) reads its own lines into its own output folder,
//   <output>/shorts/<name>/audio/, never the long video's (owner, 2026-11-25: a Short may be read by the clone).
// yt voice clone revoice [file] [--dry-run]
//   The owner's booth reading (default <output>/audio/voice-assembled.wav) re-voiced piece by piece in the clone (speech
//   to speech), keeping each piece's place, length and level, to voice-revoiced.wav with voice-revoiced.json.
// yt voice clone mark [cut.json] [--write]
//   Lists every beat whose line is in the clone (the sidecar of voice.file) and has no `synthetic`; --write adds it.
//   A Short's voice.file is its own shorts/<name>/voice.wav, so its sidecar is shorts/<name>/voice.json.
// yt voice clone pronunciation [--dry-run]
//   Makes the channel's pronunciation dictionary at the voice service match voice.clone.pronunciation (read does this on its own).
// Only the owner's clone (voice.clone.voiceId, from config only). The key is read from the Keychain at call time and
// never printed. --dry-run says what would be sent and sends nothing. Read and revoice refuse while OBS records.
// See docs/how-to/clone-the-voice.md.
import fs from 'node:fs'
import path from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { boothLines } from './lib/booth-lines.mjs'
import { defaultList, listConfig } from '../core/lib/short.mjs'
import { decodeFile, parseBeats, runRead, runRevoice, sidecarFor } from './lib/clone.mjs'
import { syncDictionary } from './lib/clone-pronunciation.mjs'
import { cloneConfig, vendorClient } from './lib/clone-vendor.mjs'
import { clonedLines, markCloned, SYNTHETIC_CLONE, unmarkedCloned } from './lib/clone-mark.mjs'
import { rawPlacer } from '../roughcut/lib/lint.mjs'

export const USAGE = 'usage: yt voice clone read [cut.json] [--beats 3,7-9] [--dry-run] | yt voice clone revoice [file] [--dry-run] | yt voice clone mark [cut.json] [--write] | yt voice clone pronunciation [--dry-run]'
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

/**
 * The cut list a command works on and its own config: the named list (against the folder it runs in), else the Short
 * whose folder it runs in, else the long cut. A Short's config has its own output folder and voice.file (core/lib/short.mjs).
 */
function listOf(root, config, named) {
  const file = named ? path.resolve(expandHome(named)) : defaultList(root, process.cwd())
  try {
    return { file, lc: listConfig(config, { root, file }) }
  } catch (e) {
    return fail(e.message)
  }
}

/** What to run after a read for a Short: the reading goes into the Short's folder, where its voice.file picks it up. */
function shortNext(root, lc, outDir) {
  const rel = path.relative(root, lc.short.dir)
  const list = path.join(rel, 'cut.json')
  return `next: yt audio loudness ${path.join(outDir, 'voice-clone.wav')} --fix, then copy voice-clone.loud.wav to ${path.join(rel, 'voice.wav')} and voice-clone.json to ${path.join(rel, 'voice.json')} (the Short's voice.file and its clone note), then yt voice clone mark ${list} --write, yt audio transcribe ${path.join(rel, 'voice.wav')}, yt audio retime ${path.join(outDir, 'voice.words.json')} ${list} --write and yt audio captions ${list}. The cloned beats are marked synthetic, so tick the synthetic box at upload (docs/how-to/clone-the-voice.md)`
}

async function read(args) {
  const { opt, pos } = parseArgs(args, ['--beats'], ['--dry-run'])
  const { root, config } = project()
  const { file: cutFile, lc } = listOf(root, config, pos[0])
  const cfg = cloneConfig(lc)
  needVoiceId(cfg)
  const dryRun = !!opt['--dry-run']
  // the recording state is the video's, also for a Short
  if (!dryRun && isRecording(config, root)) fail(RECORDING)
  if (!fs.existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  let only = null
  let lines
  try {
    if (opt['--beats']) only = parseBeats(opt['--beats'])
    lines = boothLines(readJson(cutFile, 'the cut list'), { config: lc })
  } catch (e) {
    fail(e.message)
  }
  if (!lines.length) fail(`no voice lines in ${cutFile}`)
  const outDir = path.join(lc.paths.output, 'audio')
  const client = vendorClient({ keychain: cfg.keychain })
  let r
  try {
    r = await runRead({ lines, cfg, voiceId: cfg.voiceId, pron: pronounce(root, lc), only, outDir, dryRun, client, gapSec: lc.voice?.assemble?.gapSec ?? 0.6, log: (m) => console.log(m) })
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
  if (lc.short) console.log(shortNext(root, lc, outDir))
  else console.log('next: yt audio loudness --fix, yt audio transcribe, yt audio script-check, yt audio retime, then point voice.file at the .loud.wav and run yt voice clone mark --write (docs/how-to/clone-the-voice.md)')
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

function mark(args) {
  const { opt, pos } = parseArgs(args, [], ['--write'])
  const { root, config } = project()
  const { file: cutFile, lc } = listOf(root, config, pos[0])
  if (!fs.existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const raw = readJson(cutFile, 'the cut list')
  if (lc.short && !lc.voice.file) {
    console.log(`the Short has no reading yet (no ${path.join(path.relative(root, lc.short.dir), 'voice.wav')}): nothing to mark`)
    return
  }
  const lines = clonedLines({ config: lc, root })
  if (!lines.length) {
    console.log('voice.file is not a cloned reading (no clone sidecar next to it): nothing to mark')
    return
  }
  const idx = unmarkedCloned(raw, lines)
  if (!idx.length) {
    console.log('every beat in the cloned voice is marked synthetic')
    return
  }
  const where = rawPlacer(raw, lc)
  if (!opt['--write']) {
    console.log(`${plural(idx.length, 'beat')} in the cloned voice ${idx.length === 1 ? 'has' : 'have'} no synthetic mark:\n${idx.map((i) => `  ${where(i)}`).join('\n')}\nyt voice clone mark --write adds synthetic: "${SYNTHETIC_CLONE}" to ${idx.length === 1 ? 'it' : 'them'}`)
    return
  }
  fs.writeFileSync(cutFile, `${JSON.stringify(markCloned(raw, idx), null, 2)}\n`)
  console.log(`marked ${plural(idx.length, 'beat')} synthetic in ${cutFile}: ${idx.map((i) => where(i)).join('; ')}`)
}

/** yt voice clone pronunciation [--dry-run]: makes the channel's dictionary match voice.clone.pronunciation (and the video's additions). */
async function pronunciation(args) {
  const { opt } = parseArgs(args, [], ['--dry-run'])
  const { config } = project()
  const cfg = cloneConfig(config)
  if (!cfg.pronunciation.length) {
    console.log('no pronunciation rules (voice.clone.pronunciation is empty): nothing to send')
    return
  }
  for (const r of cfg.pronunciation) console.log(`  ${r.word} -> ${r.alias !== undefined ? `say "${r.alias}"` : `/${r.phoneme}/ (${r.alphabet})`}`)
  if (opt['--dry-run']) {
    console.log(`dry run: dictionary ${cfg.pronunciationName} would be made to match these ${cfg.pronunciation.length} rules; nothing was sent`)
    return
  }
  let d
  try {
    d = await syncDictionary({ client: vendorClient({ keychain: cfg.keychain }), cfg, log: (m) => console.log(m) })
  } catch (e) {
    fail(e.message)
  }
  console.log(`dictionary ${d.name}: ${d.action}, version ${d.versionId}`)
}

const COMMANDS = { read, revoice, mark, pronunciation }

export async function runClone(args) {
  const [cmd, ...rest] = args
  if (!Object.hasOwn(COMMANDS, cmd ?? '')) fail(USAGE)
  await COMMANDS[cmd](rest)
}
