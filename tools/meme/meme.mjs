#!/usr/bin/env node
// yt meme search|fetch|process|vault <args>   run the meme scripts (python3, exit codes pass through)
// yt meme gap --voice f --plan p.json [--out f]   silence gaps in the voice for meme sounds, sounds placed in them
// yt meme overlap --voice f [cut.json]            flags any meme sound that plays over speech, by timeline time
// Later stages add their own subcommands to HANDLERS.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withMotionLock } from '../core/lib/motion-lock.mjs'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'
import { memeBeats } from './lib/beats.mjs'
import { applyEdit, checkProposal, listLines, proposalFile, readProposal, writeProposal } from './lib/proposal.mjs'
import { insertMemes } from './lib/insert.mjs'
import { applyMemes } from './lib/apply.mjs'
import { lint } from '../roughcut/lib/lint.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { memeDir, vaultIds } from './lib/vault.mjs'
import { YouTubeBlocked, getMemes } from './lib/get.mjs'
import { motionListFor } from '../roughcut/lib/shot-beats.mjs'
import { PY_SCRIPTS, memeSettings, pyArgs } from './lib/py.mjs'
import { cutStamp, cutStampOf } from '../roughcut/lib/stamp.mjs'
import { gapCmd, overlapCmd } from './lib/gap-cmd.mjs'
import { clipWindow, cutClips, pageHtml, previewClock, previewProblem } from './lib/page.mjs'

const USAGE = 'usage: yt meme search|fetch|process|vault|beats|check|list|edit|get|cut|page|apply|gap|overlap <args>'

function passthrough(sub, args, { config }) {
  const { cmd, argv, env } = pyArgs(sub, args, { config })
  const r = spawnSync(cmd, argv, { env, stdio: 'inherit' })
  if (r.error) {
    console.error(`yt meme: could not run ${cmd}: ${r.error.message}`)
    return 1
  }
  return r.status ?? 1
}

// The current cut: the file named, or cut.json in the video folder. Throws a short message when there is none.
function loadCut(file, { config, root }) {
  const path = file ? resolve(file) : root && join(root, 'cut.json')
  if (!path || !existsSync(path)) throw new Error(file ? `no cut list at ${path}` : 'run this in a video folder, or name the cut list')
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  const read = readCut(raw, { config })
  return { raw, read, path, beats: memeBeats(raw, read, { config, root }) }
}

// Runs fn and turns a thrown Error into one line and exit code 1.
function guarded(fn) {
  return (args, ctx) => {
    try {
      return fn(args, ctx)
    } catch (e) {
      console.error(`yt meme: ${e.message}`)
      return 1
    }
  }
}

const loadProposal = (cut, { config, root }) => {
  const file = proposalFile(config)
  if (!existsSync(file)) throw new Error(`no proposal yet at ${file}`)
  return { file, ...readProposal(file, { raw: cut.raw, root, cutFile: cut.path }) }
}

function staleNote(stale) {
  if (stale) console.error('yt meme: the cut changed since this proposal was made; run /yt:memes again')
  return stale
}

const beatsCmd = guarded(([file], ctx) => {
  console.log(JSON.stringify(loadCut(file, ctx).beats, null, 2))
  return 0
})

const checkCmd = guarded(([file], ctx) => {
  const cut = loadCut(file, ctx)
  const { file: pf, proposal, stale } = loadProposal(cut, ctx)
  const problems = [...validate('meme-proposal', proposal), ...checkProposal(proposal, { beats: cut.beats })]
  if (stale) problems.push('the cut changed since this proposal was made; run /yt:memes again')
  if (problems.length) {
    problems.forEach((p) => console.error(p))
    return 1
  }
  if (!proposal.cutStamp) writeProposal(pf, { ...proposal, cutStamp: cutStampOf({ raw: cut.raw, file: cut.path, root: ctx.root }) })
  console.log(`proposal ok: ${proposal.memes.length} memes`)
  return 0
})

const listCmd = guarded(([file], ctx) => {
  const cut = loadCut(file, ctx)
  const { proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  console.log(listLines(proposal, cut.beats).join('\n'))
  return 0
})

const editCmd = guarded(([text, file], ctx) => {
  if (!text) throw new Error('usage: yt meme edit "strike 2, 5; swap 3 to 1"')
  const cut = loadCut(file, ctx)
  const { file: pf, proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  const r = applyEdit(proposal, text)
  r.problems.forEach((p) => console.error(p))
  if (r.problems.length) return 1
  writeProposal(pf, r.proposal)
  console.log(listLines(r.proposal, cut.beats).join('\n'))
  return 0
})

// Writes the files through temp files and renames, so a failed run leaves the old copies whole.
// A motion.json among them is written under its lock (yt motion lock), so a designer's edit is never overwritten.
function writeAll(files) {
  const m = files.find(([file]) => basename(file) === 'motion.json')
  if (m) return withMotionLock(m[0], () => writeFiles(files))
  return writeFiles(files)
}

function writeFiles(files) {
  const tmps = files.map(([file, text]) => {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}`
    writeFileSync(tmp, text)
    return [tmp, file]
  })
  for (const [tmp, file] of tmps) renameSync(tmp, file)
}

// yt meme get: fetch and process each pick into <output>/memes. Writes the proposal back, also after a YouTube block.
const getCmd = guarded(([file], ctx) => {
  const cut = loadCut(file, ctx)
  const { file: pf, proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  const run = (sub, args) => {
    const { cmd, argv, env } = pyArgs(sub, args, { config: ctx.config })
    const r = spawnSync(cmd, argv, { env, encoding: 'utf8' })
    if (r.error) return { status: 1, stdout: '', stderr: `could not run ${cmd}: ${r.error.message}` }
    return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr }
  }
  try {
    const r = getMemes(proposal, { memeDir: memeDir(ctx.config), settings: memeSettings(ctx.config), run })
    writeProposal(pf, r.proposal)
    r.notes.forEach((n) => console.log(n))
    return 0
  } catch (e) {
    if (!(e instanceof YouTubeBlocked)) throw e
    if (e.proposal) writeProposal(pf, e.proposal)
    e.notes.forEach((n) => console.log(n))
    console.error(`yt meme: ${e.message}`)
    return 3
  }
})

// yt meme cut: <output>/memes/cut.memes.json (and motion.json when the cut has a motion list) with the memes in.
// It never writes the video's own cut.json.
const cutCmd = guarded(([file], ctx) => {
  const cut = loadCut(file, ctx)
  const { proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  const dir = memeDir(ctx.config)
  const found = motionListFor(cut.path, ctx.root)
  const r = insertMemes(cut.raw, found?.list ?? null, proposal, {
    memeDir: dir,
    videoDir: dirname(cut.path),
    motionDir: found ? dirname(found.file) : null,
    beats: cut.beats,
  })
  const cutOut = join(dir, 'cut.memes.json')
  const motionOut = join(dir, 'motion.json')
  writeAll([[cutOut, JSON.stringify(r.cut, null, 2) + '\n'], ...(r.motion ? [[motionOut, JSON.stringify(r.motion, null, 2) + '\n']] : [])])
  if (!r.motion) rmSync(motionOut, { force: true })
  const left = (proposal.memes ?? []).filter((m) => !m.struck && !m.file)
  left.forEach((m) => console.error(`yt meme: meme ${m.n} "${m.name}" has no file yet, left out`))
  console.log(`${Object.keys(r.map).length} memes in: ${cutOut}${r.motion ? ` and ${motionOut}` : ''}`)
  return 0
})

// yt meme page: <output>/memes/index.html, with a clip of the meme preview around each meme. Refuses without a
// meme preview that matches cut.memes.json. Times are meme-cut times, mapped to preview times beat by beat.
const pageCmd = guarded(([file], ctx) => {
  const cut = loadCut(file, ctx)
  const { proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  const dir = memeDir(ctx.config)
  const cutFile = join(dir, 'cut.memes.json')
  const previewFile = join(ctx.config.paths.output, 'preview', 'cut.memes.mp4')
  const problem = previewProblem({ previewFile, cutFile, root: ctx.root })
  if (problem) throw new Error(problem)
  const found = motionListFor(cut.path, ctx.root)
  const r = insertMemes(cut.raw, found?.list ?? null, proposal, {
    memeDir: dir, videoDir: dirname(cut.path), motionDir: found ? dirname(found.file) : null, beats: cut.beats,
  })
  const onDisk = JSON.parse(readFileSync(cutFile, 'utf8'))
  if (cutStamp(r.cut, { motion: r.motion }) !== cutStampOf({ raw: onDisk, file: cutFile, root: ctx.root })) {
    throw new Error('cut.memes.json does not match the proposal now; run yt meme cut and yt cut preview again')
  }
  const clock = previewClock(onDisk, { config: ctx.config })
  const items = proposal.memes.filter((m) => r.map[m.n] != null).map((m) => ({ n: m.n, ...clipWindow(m, r.map[m.n], clock) }))
  const ffmpeg = (args) => {
    const x = spawnSync('ffmpeg', args, { encoding: 'utf8' })
    return { status: x.error ? 1 : (x.status ?? 1), stderr: x.error ? x.error.message : x.stderr }
  }
  const { clips } = cutClips(items, { previewFile, outDir: join(dir, 'page'), ffmpeg })
  const out = join(dir, 'index.html')
  writeAll([[out, pageHtml(proposal, r.map, { clips, beats: cut.beats })]])
  console.log(out)
  return 0
})

// Runs a python meme script and returns { status, stdout, stderr } for getMemes and applyMemes.
const runPy = (config) => (sub, args) => {
  const { cmd, argv, env } = pyArgs(sub, args, { config })
  const r = spawnSync(cmd, argv, { env, encoding: 'utf8' })
  if (r.error) return { status: 1, stdout: '', stderr: `could not run ${cmd}: ${r.error.message}` }
  return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr }
}

/** The lint yt meme apply runs on cut.memes.json, with the vault. root is the video folder, so voice.file resolves there. */
export function applyLint(raw, { config, root }, vault = vaultIds(memeSettings(config).vault)) {
  return lint(raw, { config, vault, root })
}

// yt meme apply: store each meme in the vault, write cut.memes.json and motion.json with the real vault ids,
// lint the cut with the vault. The owner's --apply is the yes for every meme. The video's slug is config.slug,
// else the name of the output folder. It never writes the video's own cut.json.
const applyCmd = guarded((args, ctx) => {
  const at = args.indexOf('--decision')
  const decision = at >= 0 ? args[at + 1] : null
  if (!decision || !/^D\d+$/.test(decision)) throw new Error('usage: yt meme apply --decision D4 [cut.json] (D4 is the owner\'s --apply line in the scratchpad Decisions list)')
  const file = args.filter((_, i) => i !== at && i !== at + 1)[0]
  const cut = loadCut(file, ctx)
  const { file: pf, proposal, stale } = loadProposal(cut, ctx)
  if (staleNote(stale)) return 1
  const dir = memeDir(ctx.config)
  const found = motionListFor(cut.path, ctx.root)
  const slug = ctx.config.slug || basename(ctx.config.paths.output)
  const r = applyMemes(proposal, cut.raw, found?.list ?? null, {
    memeDir: dir, run: runPy(ctx.config), slug, decision, beats: cut.beats, videoDir: dirname(cut.path), motionDir: found ? dirname(found.file) : null,
  })
  const cutOut = join(dir, 'cut.memes.json')
  const motionOut = join(dir, 'motion.json')
  writeAll([
    [pf, JSON.stringify(r.proposal, null, 2) + '\n'],
    [cutOut, JSON.stringify(r.cut, null, 2) + '\n'],
    ...(r.motion ? [[motionOut, JSON.stringify(r.motion, null, 2) + '\n']] : []),
  ])
  if (!r.motion) rmSync(motionOut, { force: true })
  r.warnings.forEach((w) => console.error(`yt meme: ${w}`))
  const { problems } = applyLint(r.cut, ctx)
  if (problems.length) {
    problems.forEach((p) => console.error(p))
    return 1
  }
  console.log(`cut: ${cutOut}`)
  if (r.motion) console.log(`motion: ${motionOut}`)
  for (const m of r.proposal.memes.filter((x) => r.map[x.n] != null)) console.log(`${fmtTimeline(r.map[m.n])} ${m.name} (${m.kind})`)
  r.dropped.forEach((d) => console.log(`dropped: ${d.name}, ${d.why}`))
  return 0
})

// subcommand -> (args, { config, root }) => exit code
export const HANDLERS = {
  ...Object.fromEntries(PY_SCRIPTS.map(s => [s, (args, ctx) => passthrough(s, args, ctx)])),
  beats: beatsCmd,
  check: checkCmd,
  list: listCmd,
  edit: editCmd,
  get: getCmd,
  cut: cutCmd,
  page: pageCmd,
  apply: applyCmd,
  gap: guarded(gapCmd),
  overlap: guarded(overlapCmd),
}

export async function main(argv) {
  const [sub, ...args] = argv
  if (!sub || !Object.hasOwn(HANDLERS, sub)) {
    console.error(sub ? `yt meme: unknown subcommand "${sub}"\n${USAGE}` : USAGE)
    return 2
  }
  // Outside a video folder (or with a broken video.json) the defaults apply, so the vault commands work anywhere.
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { /* defaults */ }
  const { config } = loadConfigOrExit(root, 'yt meme')
  return HANDLERS[sub](args, { config, root })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)))
