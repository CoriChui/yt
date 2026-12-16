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
// yt voice clone apply [cut.json] [--beats 3,7-9] [--replace] [--full] [--neighbours] [--allow-off-style --why "<owner words>"] [--dry-run]
//   Refuses a beat it is about to read whose line is not in the video's voice style (the owner's own words pass), before any
//   line is sent. --allow-off-style with --why goes on anyway and records the why in timings.jsonl.
//   The whole way: read, voice.clone.chain, loudness, transcribe, script, script-check, retime, voice.file, mark. Lines
//   that did not change keep their words' times. When the last apply left its chained and levelled file, only the lines that
//   changed are chained, levelled (at the gain already on the file) and transcribed, and the rest is moved over as it was;
//   the loudness of the whole is measured once as a check. It says in one line why it falls back to the whole rebuild
//   (no earlier apply, settings changed). --full forces the whole rebuild.
// yt voice clone takes [cut.json] --beat 13 [-n 3] [--dry-run] | yt voice clone takes [cut.json] --beat 13 --use 2
//   More takes of one line (other seeds) to listen to in <output>/audio/takes/beat-13/, and the pick put in the reading.
// yt voice clone tagtest [cut.json] --beats 1,46,166 --tags deadpan,flatly,dryly [--dry-run]
//   Each beat's line said with each delivery tag, joined (0.8 s gaps) into one listening wav in <output>/audio/. Nothing enters the reading.
// yt voice clone pronunciation [--dry-run]
//   Makes the pronunciation dictionary for this video's rules at the voice service, if it isn't there (read does this on its own).
// Only the owner's clone (voice.clone.voiceId, from config only). The key is read from the Keychain at call time and
// never printed. --dry-run says what would be sent and sends nothing. All but mark and pronunciation refuse while OBS records.
// See docs/how-to/clone-the-voice.md.
import { warnIfHeld } from '../core/lib/writer-lock.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createHash } from 'node:crypto'
import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { boothLines } from './lib/booth-lines.mjs'
import { defaultList, listConfig } from '../core/lib/short.mjs'
import { writeJobs } from './lib/clone-mcp.mjs'
import { decodeFile, parseBeats, runRead, runRevoice, sidecarFor } from './lib/clone.mjs'
import { syncDictionary } from './lib/clone-pronunciation.mjs'
import { cloneConfig, vendorClient } from './lib/clone-vendor.mjs'
import { offStyleToRead, restyleCommand } from './lib/style-gate.mjs'
import { logRun, timingsFile, whyOf } from '../core/lib/timings.mjs'
import { applyAfterRead, applyFiles, beforeApply } from './lib/clone-apply.mjs'
import { makeTakes, useTake } from './lib/clone-takes.mjs'
import { tagTest } from './lib/clone-tagtest.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { clonedLines, markCloned, readingLines, SYNTHETIC_CLONE, unmarkedCloned } from './lib/clone-mark.mjs'
import { rawPlacer } from '../roughcut/lib/lint.mjs'
import { writeWav } from './lib/assemble.mjs'
import { measureFilter, parseLoudnorm } from '../audio/lib/loudness.mjs'

export const USAGE = 'usage: yt voice clone read [cut.json] [--beats 3,7-9] [--dry-run] [--mcp-jobs | --mcp-import [--allow-api]] | yt voice clone revoice [file] [--dry-run] | yt voice clone mark [cut.json] [--write] | yt voice clone apply [cut.json] [--beats 3,7-9] [--replace] [--full] [--neighbours] [--allow-off-style --why "<owner words>"] [--dry-run] [--mcp-import [--allow-api]] | yt voice clone takes [cut.json] --beat 13 [-n 3 | --use 2] [--dry-run] | yt voice clone tagtest [cut.json] --beats 1,46,166 --tags deadpan,flatly [--dry-run] | yt voice clone pronunciation [--dry-run]'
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

/** What read, apply and takes all start from: the list, its lines, its folder and the arguments runRead takes. */
function readSetup(opt, named) {
  const { root, config } = project()
  const { file: cutFile, lc } = listOf(root, config, named)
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
    const raw = readJson(cutFile, 'the cut list')
    lines = boothLines(raw, { config: lc }).map((l) => ({ ...l, voiceTag: raw.beats[l.beat - 1].voiceTag }))
  } catch (e) {
    fail(e.message)
  }
  if (!lines.length) fail(`no voice lines in ${cutFile}`)
  const outDir = path.join(lc.paths.output, 'audio')
  const client = vendorClient({ keychain: cfg.keychain })
  if (opt['--mcp-jobs'] && opt['--mcp-import']) fail('--mcp-jobs and --mcp-import are two steps; run one at a time')
  const mcp = opt['--mcp-jobs'] ? { mode: 'jobs' } : opt['--mcp-import'] ? { mode: 'import', allowApi: !!opt['--allow-api'] } : null
  const args = { lines, cfg, voiceId: cfg.voiceId, pron: pronounce(root, lc), only, neighbours: !!opt['--neighbours'], outDir, dryRun, client, mcp, gapSec: lc.voice?.assemble?.gapSec ?? 0.6, log: (m) => console.log(m) }
  return { root, config, cutFile, lc, cfg, lines, only, outDir, dryRun, args }
}

/** Runs the read and says what it did. Returns true when the reading was written. */
async function doRead(args) {
  let r
  try {
    r = await runRead(args)
  } catch (e) {
    fail(e.message)
  }
  if (r.jobs) {
    const file = writeJobs(args.outDir, r.jobs)
    console.log(`wrote ${file}: ${plural(r.jobs.jobs.length, 'line')} for the MCP speech tool, ${r.cached} cached${r.jobs.apiOnly.length ? `, ${r.jobs.apiOnly.length} API only (${r.jobs.apiOnly.map((a) => a.n).join(', ')})` : ''}`)
    if (r.jobs.unsupported.length) console.log(`note: the MCP tool ignores voice setting(s) ${r.jobs.unsupported.join(', ')} and the neighbouring-line context`)
    console.log(`next: make each line with the MCP speech tool and save it as ${r.jobs.inbox}/<key>.<ext>, then yt voice clone read --mcp-import`)
    return false
  }
  if (args.dryRun) {
    console.log(`dry run: ${plural(r.toMake, 'line')} to make (${plural(r.chars, 'character')}), ${r.cached} cached; nothing was sent`)
    return false
  }
  console.log(`made ${plural(r.made, 'line')}, ${r.cached} cached`)
  if (!r.wrote) {
    console.log(`not written yet: ${plural(r.missing.length, 'line')} not made (${r.missing.join(', ')}); run yt voice clone read without --beats`)
    return false
  }
  console.log(`wrote ${r.wrote} and its sidecar voice-clone.json`)
  return true
}

async function read(argv) {
  const { opt, pos } = parseArgs(argv, ['--beats'], ['--dry-run', '--neighbours', '--mcp-jobs', '--mcp-import', '--allow-api'])
  const { root, lc, outDir, args } = readSetup(opt, pos[0])
  if (!(await doRead(args))) return
  if (lc.short) console.log(shortNext(root, lc, outDir))
  else console.log('next: yt audio loudness --fix, yt audio transcribe, yt audio script-check, yt audio retime, then point voice.file at the .loud.wav and run yt voice clone mark --write (docs/how-to/clone-the-voice.md)')
}

/** The recording's length in seconds, or null. */
function seconds(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const s = Number.parseFloat(r.stdout)
  return Number.isFinite(s) ? s : null
}

/** The chain over a reading: 48 kHz mono 24 bit, put in place by a rename (a timeline may link the old file). */
function runChain(from, to, filter) {
  const part = to.replace(/\.wav$/, '.part.wav')
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', from, '-af', filter, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s24le', part], { encoding: 'utf8' })
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) {
    fs.rmSync(part, { force: true })
    throw new Error(`voice.clone.chain "${filter}" failed: ${String(r.stderr).trim()}`)
  }
  fs.renameSync(part, to)
}

/** The integrated loudness of a file in LUFS (one ffmpeg pass), for the check after an incremental apply. */
function measureLufs(file, audio) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', measureFilter(audio.targetLufs, audio.peakDbtp), '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim().split('\n').slice(-3).join(' ')}`)
  return parseLoudnorm(r.stderr).i
}

/** What a levelled file depends on besides its lines: change one and the whole file is made again. */
const settingsKeyOf = (cfg, lc, chain) => createHash('sha1').update(JSON.stringify([cfg.voiceId, cfg.read?.model, cfg.read?.settings, cfg.format, chain ?? null, lc.audio?.targetLufs ?? null, lc.audio?.peakDbtp ?? null, lc.voice?.assemble?.gapSec ?? null])).digest('hex').slice(0, 16)

/** Exits 1 when a beat about to be read is off style, unless --allow-off-style carries the owner's words in --why. */
function styleRefusal({ root, config, cutFile, opt, only, lc }) {
  const { rule, off } = offStyleToRead({ root, config, raw: readJson(cutFile, 'the cut list'), beats: only })
  if (!off.length) return
  const fix = restyleCommand(off.map((o) => o.label))
  if (opt['--allow-off-style']) {
    const why = String(opt['--why'] ?? '').trim()
    if (!why) fail('--allow-off-style needs --why "<the owner\'s words>"')
    whyOf(['node', '--why', why])
    logRun('override', { what: 'clone apply, lines not in style', style: rule.style, beats: off.map((o) => o.label), allowedBy: why }, timingsFile(lc))
    console.log(`warning: reading ${off.length} line${off.length > 1 ? 's' : ''} not in the style "${rule.style}" (--allow-off-style, why: ${why})`)
    return
  }
  console.error(`yt voice clone apply: ${off.length} line${off.length > 1 ? 's are' : ' is'} not in the style "${rule.style}", nothing was read:\n${off.map((o) => `  ${o.label}: ${o.why}`).join('\n')}\nFix: ${fix}\nOr, only on the owner's words: yt voice clone apply --allow-off-style --why "<owner words>"`)
  process.exit(1)
}

async function apply(argv) {
  const { opt, pos } = parseArgs(argv, ['--beats', '--why'], ['--dry-run', '--replace', '--full', '--neighbours', '--allow-off-style', '--mcp-import', '--allow-api'])
  const { root, config, cutFile, lc, cfg, lines, only, outDir, dryRun, args } = readSetup(opt, pos[0])
  if (isFree(config)) fail('this video is in free-take mode (voice.mode "free"): its voice is the owner\'s take, not a reading of the cut')
  if (!lc.short) styleRefusal({ root, config, cutFile, opt, only, lc })
  const short = lc.short ?? null
  const files = applyFiles({ outDir, chain: cfg.chain, short })
  // a recording the owner made is never swapped for the clone by accident
  const has = lc.voice?.file ? path.resolve(root, expandHome(lc.voice.file)) : null
  if (has && fs.existsSync(has) && !readingLines(has).length) {
    if (short) fail(`${has} is not a clone reading; move it away first (a recording is never written over)`)
    if (!opt['--replace']) fail(`voice.file is ${lc.voice.file}, not a clone reading; --replace points it at the clone (the file stays)`)
  }
  if (dryRun) {
    await doRead(args)
    console.log(`then${cfg.chain ? ` the chain (${cfg.chain}),` : ''} loudness, transcribe, ${short ? '' : 'script, '}script-check, retime --write on ${cutFile}, ${short ? `${files.voice}` : `voice.file ${short ? '' : tilde(files.voice)}`}, mark --write`)
    return
  }
  const before = beforeApply(files, { recordingSec: fs.existsSync(files.voice) ? seconds(files.voice) : null })
  if (!(await doRead(args))) process.exit(1)
  const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'yt', 'yt.mjs')
  const run = (a, { allowFail = false } = {}) => {
    console.log(`\nyt ${a.join(' ')}`)
    const r = spawnSync(process.execPath, [yt, ...a], { cwd: root, stdio: 'inherit' })
    if (r.status !== 0 && !allowFail) throw new Error(`stopped at yt ${a.slice(0, 2).join(' ')} (above). The steps before it are done; fix it and run apply again (made lines stay cached)`)
    return { status: r.status }
  }
  let done
  try {
    done = await applyAfterRead({ root, cutFile, files, chain: cfg.chain, short, before, lines, voiceValue: tilde(files.voice), run, chainRun: runChain, seconds, full: !!opt['--full'], deps: { decode: decodeFile, writeWav, measureLufs: (f) => measureLufs(f, lc.audio ?? {}), settingsKey: settingsKeyOf(cfg, lc, cfg.chain) }, log: (m) => console.log(m) })
  } catch (e) {
    fail(e.message)
  }
  console.log(`\napplied: ${done.voice}${only ? ` (beats ${[...only].join(', ')} read)` : ''}`)
  for (const n of done.notes) console.log(`note: ${n}`)
  console.log(`next: ${short ? `yt audio captions ${path.relative(root, cutFile)}, then ` : ''}yt build. The cloned beats are marked synthetic, so tick the synthetic box at upload`)
}

async function tagtest(argv) {
  const { opt, pos } = parseArgs(argv, ['--beats', '--tags'], ['--dry-run'])
  if (!opt['--beats'] || !opt['--tags']) fail(`tagtest needs --beats and --tags; ${USAGE}`)
  const tags = String(opt['--tags']).split(',').map((t) => t.trim()).filter(Boolean)
  const s = readSetup({ '--dry-run': opt['--dry-run'] }, pos[0])
  let beats
  try {
    beats = [...parseBeats(opt['--beats'])].sort((a, b) => a - b)
  } catch (e) {
    return fail(e.message)
  }
  let r
  try {
    r = await tagTest({ lines: s.lines, beats, tags, cfg: s.cfg, voiceId: s.cfg.voiceId, pron: s.args.pron, outDir: s.outDir, dryRun: s.dryRun, client: s.args.client, log: s.args.log })
  } catch (e) {
    return fail(e.message)
  }
  console.log(`order:\n${r.order.map((o, i) => `  ${i + 1}  beat ${o.beat}  [${o.tag.replace(/^\[|\]$/g, '')}]${o.cached ? '  (cached)' : ''}`).join('\n')}`)
  if (s.dryRun) {
    console.log(`dry run: ${plural(r.toMake, 'take')} to make (${plural(r.chars, 'character')}); nothing was sent`)
    return
  }
  console.log(`listen: ${tilde(r.file)}`)
}

const tilde = (f) => (f.startsWith(`${os.homedir()}${path.sep}`) ? `~${f.slice(os.homedir().length)}` : f)

async function takes(argv) {
  const { opt, pos } = parseArgs(argv, ['--beat', '-n', '--use'], ['--dry-run'])
  const num = (name, min, max) => {
    const v = Number(opt[name])
    if (!Number.isInteger(v) || v < min || v > max) fail(`${name} needs a whole number from ${min} to ${max}; ${USAGE}`)
    return v
  }
  if (opt['--beat'] === undefined) fail(`takes needs --beat; ${USAGE}`)
  if (opt['--use'] !== undefined && opt['-n'] !== undefined) fail('use -n to make takes or --use to pick one, not both')
  const beat = num('--beat', 1, 9999)
  const s = readSetup({ '--dry-run': opt['--dry-run'] }, pos[0])
  const base = { lines: s.lines, beat, cfg: s.cfg, voiceId: s.cfg.voiceId, pron: s.args.pron, outDir: s.outDir }
  if (opt['--use'] === undefined) {
    const n = opt['-n'] === undefined ? 3 : num('-n', 1, 8)
    let r
    try {
      r = await makeTakes({ ...base, n, dryRun: s.dryRun, client: s.args.client, log: s.args.log })
    } catch (e) {
      fail(e.message)
    }
    if (s.dryRun) {
      console.log(`dry run: ${plural(r.toMake, 'take')} of beat ${beat} to make (${plural(r.chars, 'character')}); nothing was sent`)
      return
    }
    console.log(`beat ${beat}, ${plural(r.takes.length, 'take')}:\n${r.takes.map((t) => `  ${t.n}  ${t.seed === null ? 'as it was' : `seed ${t.seed}`}  ${t.listen}`).join('\n')}`)
    console.log(`next: yt voice clone takes --beat ${beat} --use <n>${s.lc.short ? ` (with the Short's list)` : ''}`)
    return
  }
  const n = num('--use', 0, 9999)
  if (s.dryRun) fail('--dry-run goes with -n; --use sends nothing')
  let wrote
  try {
    useTake({ ...base, n })
    wrote = await doRead({ ...s.args, only: new Set([beat]), recut: new Set([beat]) })
  } catch (e) {
    fail(e.message)
  }
  console.log(`beat ${beat} uses take ${n}${wrote ? `; next: yt voice clone apply${s.lc.short ? ` ${path.relative(s.root, s.cutFile)}` : ''} --beats ${beat}` : ''}`)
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
  warnIfHeld(cutFile)
  fs.writeFileSync(cutFile, `${JSON.stringify(markCloned(raw, idx), null, 2)}\n`)
  console.log(`marked ${plural(idx.length, 'beat')} synthetic in ${cutFile}: ${idx.map((i) => where(i)).join('; ')}`)
}

/** yt voice clone pronunciation [--dry-run]: makes the dictionary for the channel's rules and the video's additions. */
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
    console.log(`dry run: dictionary ${cfg.pronunciationName} would hold these ${plural(cfg.pronunciation.length, 'rule')}; nothing was sent`)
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

const COMMANDS = { read, revoice, mark, apply, takes, tagtest, pronunciation }

export async function runClone(args) {
  const [cmd, ...rest] = args
  if (!Object.hasOwn(COMMANDS, cmd ?? '')) fail(USAGE)
  await COMMANDS[cmd](rest)
}
