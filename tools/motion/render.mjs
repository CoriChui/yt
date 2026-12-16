// yt motion render <motion.json> [--only name,name] [--part name] [--chain [--full]] [--still [--at 2,5.5]] [--final] [--force] [--concurrency N] [--keys]
//
// Renders every shot in a motion list with HyperFrames. A scene is tools/motion/hf/<composition>/scene.mjs, see
// lib/hf-shot.mjs; YT_MOTION_HF_DIR points at another scenes folder, for tests. An older list may still say "engine": "remotion";
// that shot renders on HyperFrames too, with one printed note (lib/engine.mjs). A motion list (the video folder's motion.json):
//   { "out": "", "cut": "cut.json",
//     "defaults": { "Card": { ...props shared by all Card shots } },
//     "shots": [ { "name": "title", "composition": "Card", "beat": 3, "props": { ... } } ] }
// out defaults to <video output>/motion. A shot's length is props.seconds, or the length of the cut-list
// beat it names (a 1-based number, or the start of a label), so the render always fits the edit.
// Every shot also gets the look from config (theme) and the cut list's frame (format).
// --still writes one PNG per shot (its last frame) instead of a video, for a quick look.
// Media in props: "file:~/path.png" is linked (or copied) into public/_assets and replaced by its public
// name (a HyperFrames shot copies the files it names into its own project); "dir:~/frames" links a whole folder; "frame:~/video.mp4@12.5" is a still taken from a video.
// Drafts (default) are a third size (1280x720), written as <name>.draft.mp4; --final renders full size as <name>.mp4.
// A render is kept when its key (<file>.key: the resolved props, the code of the scene that draws it,
// the profile) is unchanged; --force renders anyway. A plain still gets a key too (with its frame), so the
// storyboard can tell a stale still from a current one. --keys prints the current keys and stops:
// { name: { draft, final, still: { draft, final } } }.
// Each shot is its own HyperFrames project and render.
// A shot may name its "part" ("intro"); --part picks that part's shots, in cut order (an unknown part lists the known ones).
// --chain renders the picked shots (--part or --only) the normal way and joins them in order into one silent mp4 at <out>/chain/, with a
// contact sheet of a frame on either side of every join and warnings about the joins (see lib/chain.mjs). Its size is quick, 640x360 at
// 30 fps, written under <out>/quick/ as <name>.quick.mp4; --full makes the chain from the 720p drafts instead. It never writes cut.json,
// the preview or Resolve, and a quick render is never picked up by a build or a final. --final and --still don't go with --chain.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome, findProjectRoot, loadConfigOrExit } from '../core/lib/project.mjs'
import { recordMotionRun, whyOf } from '../core/lib/timings.mjs'
import { retiredEngineNote, shotEngine } from './lib/engine.mjs'
import { MotionError } from './lib/errors.mjs'
import { QUICK_FPS, joinClips, joinWarnings, backdropSig, partProblems, selectShots } from './lib/chain.mjs'
import { PROFILES, assetSignature, changedParts, keyFile, keyParts, partsFile, profileFile, readKey, renderKey } from './lib/cache.mjs'
import { hfVersions as installedHfVersions } from './lib/hf.mjs'
import { fastFocusProblem, renderFastFocus } from './lib/focus-fast.mjs'
import { ensureGameSound, hfSceneDir, hfSceneFile, renderHfShot, wholeFrameSec } from './lib/hf-shot.mjs'
import { sceneProblems } from './lib/props.mjs'
import { lengthOf, rulesPropProblem, shotProps } from './lib/shots.mjs'
import { isStandin, standinFlagProblem } from './lib/standin.mjs'
import { shortProps } from './lib/short-props.mjs'
import { tokensFromConfig } from './lib/kit/tokens.mjs'
import { shotBeatIndex } from '../roughcut/lib/shot-beats.mjs'
import { listConfig, shortOf } from '../core/lib/short.mjs'
import { inlineFollow } from './lib/track.mjs'
import { focusDir, pickFocus } from '../roughcut/focus.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CONCURRENCY = 6
// A draft is a third size, so a video wider than this is swapped for a third-size copy (same picture, same
// sound). Frame extraction costs about as much as the pixels it hands over.
const PROXY_OVER = 2200
const kitDir = path.join(here, 'hf')
const hfDir = process.env.YT_MOTION_HF_DIR ? path.resolve(process.env.YT_MOTION_HF_DIR) : kitDir
const publicDir = path.join(here, 'public')

const fail = m => { throw new MotionError(m) }

const assetName = (key, ext) => `_assets/${crypto.createHash('sha1').update(key).digest('hex').slice(0, 12)}${ext}`
const link = (src, dest) => {
  // a hard link where possible (same disk, no copy)
  try { fs.linkSync(src, dest) } catch {
    fs.copyFileSync(src, dest)
    // a copy keeps the source's change time, so linkFresh can tell it is still the same file
    const st = fs.statSync(src)
    fs.utimesSync(dest, st.atime, st.mtime)
  }
}
// dest shows src as it is now: a source replaced by a new file is linked again. The name stays, so a shot's key only
// changes by its media's size and time (cache.mjs assetSignature).
const linkFresh = (src, dest) => {
  const b = fs.statSync(dest, { throwIfNoEntry: false })
  if (b) {
    const a = fs.statSync(src)
    if ((a.ino === b.ino && a.dev === b.dev) || (a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 1)) return
  }
  // moved into place, so another run never sees the name missing
  const part = `${dest}.${process.pid}.part`
  fs.rmSync(part, { force: true })
  link(src, part)
  fs.renameSync(part, dest)
}

export function makeMedia(rel, dir = publicDir) {
  function media(value) {
    if (value.startsWith('file:')) {
      const src = rel(value.slice(5))
      if (!fs.existsSync(src)) fail(`missing file ${src}`)
      const name = assetName(src, path.extname(src))
      linkFresh(src, path.join(dir, name))
      return name
    }
    if (value.startsWith('dir:')) {
      const src = rel(value.slice(4))
      if (!fs.existsSync(src)) fail(`missing folder ${src}`)
      const name = assetName(src, '')
      const dest = path.join(dir, name)
      fs.mkdirSync(dest, { recursive: true })
      const now = fs.readdirSync(src)
      // a frame the folder no longer holds must not stay in the shot
      for (const f of fs.readdirSync(dest)) if (!now.includes(f) && !f.endsWith('.part')) fs.rmSync(path.join(dest, f), { recursive: true, force: true })
      for (const f of now) linkFresh(path.join(src, f), path.join(dest, f))
      return name
    }
    if (value.startsWith('frame:')) {
      const at = value.lastIndexOf('@')
      const src = rel(value.slice(6, at))
      const sec = Number(value.slice(at + 1))
      if (!fs.existsSync(src)) fail(`missing video ${src}`)
      // the source's change time is part of the key, so a re-rendered video never serves a stale still
      const name = assetName(`${src}@${sec}@${fs.statSync(src).mtimeMs}`, '.png')
      const dest = path.join(dir, name)
      if (!fs.existsSync(dest)) {
        const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(sec), '-i', src, '-frames:v', '1', '-y', dest], { encoding: 'utf8' })
        if (r.status !== 0) fail(`frame from ${src} at ${sec}: ${r.stderr.trim()}`)
      }
      return name
    }
    return value
  }
  function thirdSize(name) {
    const src = path.join(publicDir, name)
    const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width', '-of', 'csv=p=0', src], { encoding: 'utf8' })
    if (!(Number(probe.stdout.trim()) > PROXY_OVER)) return name
    const third = `${name.replace(/\.[^.]+$/, '')}-${Math.round(fs.statSync(src).mtimeMs)}.third.mp4`
    const dest = path.join(publicDir, third)
    if (!fs.existsSync(dest)) {
      const r = spawnSync('ffmpeg', ['-v', 'error', '-i', src, '-vf', 'scale=trunc(iw/6)*2:-2', '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-y', `${dest}.part.mp4`], { encoding: 'utf8' })
      if (r.status !== 0) fail(`third-size copy of ${name}: ${r.stderr.trim().split('\n').slice(-3).join('\n')}`)
      fs.renameSync(`${dest}.part.mp4`, dest)
    }
    return third
  }
  const resolveMedia = (v, prof) =>
    typeof v === 'string'
      ? (prof === 'draft' || prof === 'quick') && /^file:.*\.(mp4|mov|m4v)$/i.test(v) ? thirdSize(media(v)) : media(v)
      : Array.isArray(v)
        ? v.map(x => resolveMedia(x, prof))
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveMedia(x, prof)])) : v
  return resolveMedia
}

/** What the Short shot of a Short's motion list is filled with (shortProps), read from that Short's cut list. */
function shortFill({ shot, cut, cutFile, root, config }) {
  if (!cut || !cutFile) throw new Error(`${shot.name}: a Short shot needs the motion list's cut (the Short's cut.json)`)
  if (!shortOf(cutFile, root)) throw new Error(`${shot.name}: a Short shot draws a Short; its cut must be shorts/<name>/cut.json`)
  const scfg = listConfig(config, { root, file: cutFile })
  const beats = readCut(cut, { config: scfg }).beats
  return shortProps({ raw: cut, config: scfg, shot, heroFile: (i) => pickFocus(focusDir(scfg), beats[i])?.file ?? null })
}

/** Loads a motion list with its video's config and cut list. */
export function openList(listFile) {
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8'))
  // a list written outside the video folder (focus shots) names its video
  const root = list.video ?? findProjectRoot(path.dirname(listFile))
  const { config } = loadConfigOrExit(root, 'yt motion')
  const rel = p => path.resolve(path.dirname(listFile), expandHome(p))
  // a list in shorts/<name>/ with no "cut" is that Short's: its cut is the cut.json beside it
  const beside = path.join(path.dirname(listFile), 'cut.json')
  const cutFile = list.cut ? rel(list.cut) : shortOf(beside, root) && fs.existsSync(beside) ? beside : null
  // a Short's list renders into the Short's own output folder, never the long video's motion folder
  const own = cutFile && shortOf(cutFile, root) ? listConfig(config, { root, file: cutFile }) : config
  const out = list.out ? rel(list.out) : path.join(own.paths.output, 'motion')
  const cut = cutFile ? JSON.parse(fs.readFileSync(cutFile, 'utf8')) : null
  return { list, config, own, rel, out, cut, cutFile, root }
}

/** Joins the chain's renders in order and prints where the mp4 and the sheet are, then the warnings about the joins. */
function runChain({ picked, prepared, shotsDir, out, profile, label, config }) {
  const files = picked.map(sh => profileFile(path.join(shotsDir, `${sh.name}.mp4`), profile))
  const dir = path.join(out, 'chain')
  const tag = profile === 'quick' ? 'quick' : 'draft'
  const name = `${label.replace(/[^\w.-]+/g, '-')}.${tag}`
  const r = joinClips(files, { out: path.join(dir, `${name}.mp4`), sheet: path.join(dir, `${name}-joins.png`), dir: path.join(dir, `${name}-joins`) })
  const items = picked.map((sh, i) => ({ name: sh.name, backdrop: backdropSig(prepared.get(sh.name).props), transition: sh.transition, first: r.stats[i].first, last: r.stats[i].last }))
  const warnings = joinWarnings(items, { budget: tokensFromConfig(config.motion).transitions.budget })
  const f = prepared.get(picked[0].name).props.format
  const secs = picked.reduce((a, sh) => a + prepared.get(sh.name).props.seconds, 0)
  const size = profile === 'quick' ? '640x360 at 30 fps' : `${Math.round(f.width * PROFILES.draft.scale)}x${Math.round(f.height * PROFILES.draft.scale)} at ${f.fps} fps`
  console.log(`chain ${label}: ${picked.length} shot${picked.length === 1 ? '' : 's'} (${picked.map(sh => sh.name).join(', ')}), ${secs.toFixed(1)} s, ${size}, silent`)
  console.log(`  mp4: ${r.out}`)
  console.log(`  join sheet: ${r.sheet ?? 'none (one shot, no joins)'}`)
  console.log('  every join is a hard cut (a transition lives inside its shot)')
  for (const w of warnings) console.log(`  warning: ${w.text}`)
  if (!warnings.length) console.log('  join checks: no warnings')
  if (profile === 'quick') console.log('  a quick chain is for looking only: no build, preview or final uses it')
}

// hfVersions: the installed HyperFrames key versions (injected by tests)
export async function main(args, { hfVersions = installedHfVersions, inspect } = {}) {
  if (!args[0]) fail('usage: yt motion render <motion.json> [--only a,b] [--still] [--final]')
  const listFile = path.resolve(args[0])
  whyOf() // --why "text": what this run is for, kept in timings.jsonl
  const runAt = new Date().toISOString()
  const runT0 = Date.now()
  const shots = [] // for timings.jsonl: each shot's seconds, frames, whether it was kept, and why it re-rendered
  const { list, config, own, rel, out, cut, cutFile, root } = openList(listFile)
  // --keys renders nothing, so it stays allowed while OBS records
  if (!args.includes('--keys') && isRecording(config, list.video ?? findProjectRoot(path.dirname(listFile)))) fail('OBS is recording; this render would make the recording stutter. Run it after yt rec stop.')
  const oi = args.indexOf('--only')
  const pi = args.indexOf('--part')
  const chain = args.includes('--chain')
  if (chain && (args.includes('--final') || args.includes('--still'))) fail('--chain makes a quick test of the motion; it does not go with --final or --still')
  if (args.includes('--full') && !chain) fail('--full only goes with --chain')
  if (chain && !(pi >= 0 || oi >= 0)) fail('--chain needs --part <name> or --only a,b,c')
  if (pi >= 0 && !args[pi + 1]) fail('--part needs a name')
  const partBad = partProblems(list.shots)
  if (partBad.length) fail(partBad.join('\n'))
  // the shots a part or --only picks, in cut order; the render loop below skips every other shot
  const picked = pi >= 0 || (chain && oi >= 0)
    ? selectShots(list.shots, { part: pi >= 0 ? args[pi + 1] : null, only: oi >= 0 ? args[oi + 1].split(',') : null, beatOf: sh => shotBeatIndex(sh, cut?.beats ?? [], cut?.media ?? null) })
    : null
  const only = picked ? picked.map(sh => sh.name) : oi >= 0 ? args[oi + 1].split(',') : null
  const note = retiredEngineNote(list.shots.filter(sh => !only || only.includes(sh.name)))
  if (note) console.error(note) // stderr: --keys prints JSON on stdout
  const still = args.includes('--still')
  const force = args.includes('--force')
  const profile = args.includes('--final') ? 'final' : chain && !args.includes('--full') ? 'quick' : 'draft'
  const ci = args.indexOf('--concurrency')
  const concurrency = ci >= 0 ? Number(args[ci + 1]) : CONCURRENCY
  // HyperFrames sizes its own workers from the cores and memory unless --concurrency is given
  const hfWorkers = ci >= 0 ? concurrency : null
  const ai = args.indexOf('--at')
  const atSecs = ai >= 0 ? args[ai + 1].split(',').map(Number) : null
  fs.mkdirSync(path.join(publicDir, '_assets'), { recursive: true })
  const resolveMedia = makeMedia(rel)
  // a scene is found in the video's own pieces/hf first, then the scenes folder in use, then the kit's
  const sceneDirs = [path.join(root, 'pieces', 'hf'), hfDir, kitDir]
  const dirOf = comp => hfSceneDir(sceneDirs, comp)

  const prepare = (shot, prof) => {
    const comp = shot.composition ?? 'Card'
    const engine = shotEngine(shot)
    if (engine !== 'hyperframes') fail(`${shot.name}: engine is "hyperframes", not "${engine}"`)
    if (!hfSceneFile(dirOf(comp), comp)) fail(`${shot.name}: no HyperFrames scene ${comp} (looked for ${sceneDirs.map(d => path.join(d, String(comp), 'scene.mjs')).join(', ')})`)
    const flag = standinFlagProblem(shot) ?? rulesPropProblem(shot, list)
    if (flag) fail(flag)
    const raw = shotProps(list, shot, { config, cut })
    // a Focus shot's tracked rings (follow: [{ file }]) read their track files, so the render key holds the track
    if (raw.follow) { try { Object.assign(raw, inlineFollow(raw, rel)) } catch (e) { fail(`${shot.name}: ${e.message}`) } }
    // a stand-in is checked before the media resolver turns file:, dir: and frame: values into asset paths
    if (comp === 'StandIn' || isStandin(shot)) {
      const early = sceneProblems(comp, raw, { standin: true, engine })
      if (early.length) fail(`${shot.name}: ${early.join('; ')}`)
    }
    const props = resolveMedia(raw, prof)
    // the Short shot gets its timing, its heroes and the style from the Short's own cut (Ruling 28); its vertical
    // renders keep their full size even in a draft, since a hero is cut from them at the Short's own scale
    if (comp === 'Short') {
      try {
        const fill = shortFill({ shot, cut, cutFile, root, config })
        for (const h of Object.values(fill.heroes)) h.file = resolveMedia(h.file, 'final')
        Object.assign(props, fill)
      } catch (e) { fail(e.message) }
    }
    try { props.seconds = lengthOf(shot, props, cut, cut?.fps ?? config.timeline.fps) } catch (e) { fail(e.message) }
    // a quick render runs at its own rate; seconds is rounded to a whole frame of it (a length times 30 can land on a half frame)
    if (prof === 'quick' && props.seconds > 0) {
      props.format = { ...props.format, fps: QUICK_FPS }
      props.seconds = Math.max(1, Math.round(props.seconds * QUICK_FPS)) / QUICK_FPS
    }
    if (!(props.seconds > 0)) fail(`${shot.name}: no length (props.seconds or a cut-list beat)`)
    const bad = sceneProblems(comp, props, { standin: isStandin(shot), engine })
    if (bad.length) fail(`${shot.name}: ${bad.join('; ')}`)
    return { shot, comp, props, engine }
  }
  if (inspect) {
    const matches = list.shots.filter(shot => shot.name === args[oi + 1])
    if (matches.length !== 1) fail('give one existing shot name with --only')
    const t = prepare(matches[0], profile)
    return renderHfShot({ t, profile: PROFILES[profile], hfDir: dirOf(t.comp), publicDir, inspect })
  }
  // what a key holds beside the scene and props: the scenes folder and the installed versions (read once; an install that
  // differs from the pins stops here)
  let hfv = null
  const engineKey = comp => ({ hfDir: dirOf(comp), versions: (hfv ??= hfVersions()) })
  const keyOf = (p, prof, still = null) => renderKey({ comp: p.comp, props: p.props, profile: prof, media: assetSignature(p.props, publicDir), still, ...engineKey(p.comp) })
  // the plain still (no --at) is the last frame; its key lets a reader tell a stale still from a current one
  const lastFrame = p => Math.round(p.props.seconds * p.props.format.fps) - 1

  if (args.includes('--keys')) {
    const keys = {}
    for (const shot of list.shots) {
      // a shot the checks refuse gets no key and its reason, so the other shots keep theirs (a render still stops on it)
      let d, f
      try {
        d = prepare(shot, 'draft')
        f = prepare(shot, 'final')
      } catch (e) {
        if (!(e instanceof MotionError)) throw e
        keys[shot.name] = { refused: e.message }
        continue
      }
      // keying stays fatal: an install that differs from the pins is not one shot's fault
      keys[shot.name] = { draft: keyOf(d, 'draft'), final: keyOf(f, 'final'), still: { draft: keyOf(d, 'draft', lastFrame(d)), final: keyOf(f, 'final', lastFrame(f)) } }
    }
    console.log(JSON.stringify(keys))
    return true
  }

  fs.mkdirSync(out, { recursive: true })
  // a quick render lives under <out>/quick/, away from the names a build looks for (<name>.mp4, <name>.draft.mp4)
  const shotsDir = profile === 'quick' ? path.join(out, 'quick') : out
  const todo = []
  const prepared = new Map() // name -> prepared shot, for the chain's checks
  for (const shot of list.shots) {
    if (only && !only.includes(shot.name)) continue
    const p = prepare(shot, profile)
    prepared.set(shot.name, p)
    const fps = p.props.format.fps
    const last = Math.round(p.props.seconds * fps) - 1
    const jobs = still
      ? (atSecs ?? [null]).map(sec => ({ file: profileFile(path.join(shotsDir, sec === null ? `${shot.name}.png` : `${shot.name}@${sec}.png`), profile), frame: sec === null ? last : Math.min(last, Math.round(sec * fps)), ...(sec === null ? { key: keyOf(p, profile, last) } : {}) }))
      : [{ file: profileFile(path.join(shotsDir, `${shot.name}.mp4`), profile), key: keyOf(p, profile), parts: keyParts({ comp: p.comp, props: p.props, profile, media: assetSignature(p.props, publicDir), ...engineKey(p.comp) }) }]
    for (const job of jobs) {
      if (!still && !force && fs.existsSync(job.file) && readKey(job.file) === job.key) {
        // a render kept from before shots carried their game sound gets it laid under the picture, no new render
        const gave = ensureGameSound({ file: job.file, props: p.props, publicDir, seconds: wholeFrameSec(p.props.seconds, fps) })
        console.log(`  ${shot.name}: current, kept ${job.file}${gave ? ' (game sound added)' : ''}`)
        shots.push({ name: shot.name, sec: 0, frames: Math.round(p.props.seconds * fps), cached: true })
        continue
      }
      let old = null
      try { old = JSON.parse(fs.readFileSync(partsFile(job.file), 'utf8')) } catch { /* none saved */ }
      const why = still ? null : force ? ['forced'] : !fs.existsSync(job.file) ? ['no render yet'] : changedParts(old, job.parts)
      todo.push({ ...p, ...job, why })
    }
  }
  const record = () => recordMotionRun({ profile, concurrency, sec: +((Date.now() - runT0) / 1000).toFixed(1), shots }, { config: own, at: runAt })
  if (!todo.length && !chain) { record(); return true }

  // after a render: the key, the parts and the props it was rendered from, so a check can tell a stale render from a current one
  const finish = (t, t1, fast = false) => {
    if (!still) {
      fs.writeFileSync(`${t.file}.props.json`, JSON.stringify(shotProps(list, t.shot, { config, cut })))
      fs.writeFileSync(keyFile(t.file), t.key)
      fs.writeFileSync(partsFile(t.file), JSON.stringify(t.parts))
    } else if (t.key) fs.writeFileSync(keyFile(t.file), t.key)
    // each shot names its engine and its own workers (what --concurrency asked for, else the engine's auto)
    const hf = fast ? { engine: 'ffmpeg-fast', concurrency: 'n/a' } : { engine: 'hyperframes', concurrency: hfWorkers ?? 'auto' }
    shots.push({ name: t.shot.name, sec: +((Date.now() - t1) / 1000).toFixed(1), frames: still ? 1 : Math.round(t.props.seconds * t.props.format.fps), cached: false, why: t.why ?? undefined, ...hf })
    console.log(`  ${t.shot.name}: ${t.props.seconds.toFixed(1)} s -> ${t.file} (${((Date.now() - t1) / 1000).toFixed(0)} s, ${profile}${fast ? ', ffmpeg fast path' : ''}${t.why ? `, changed: ${t.why.join(', ')}` : ''})`)
  }
  // a plain Focus shot (footage on the backdrop, nothing designed over it) is drawn by ffmpeg; --no-fast or YT_FOCUS_FAST=0 keeps HyperFrames for all
  const fastOn = !still && !args.includes('--no-fast') && process.env.YT_FOCUS_FAST !== '0'
  const failed = [] // a shot that fails does not stop the others: they are listed at the end
  try {
    for (const t of todo) {
      const t1 = Date.now()
      try {
        let fast = false
        const why = fastOn ? fastFocusProblem(t) : 'off'
        if (why === null) {
          try {
            renderFastFocus({ t, profile: PROFILES[profile], publicDir })
            fast = true
          } catch (e) {
            // the fast path never fails a shot: HyperFrames draws it instead
            console.warn(`  ${t.shot.name}: the ffmpeg fast path failed (${String(e.message).split('\n')[0]}); HyperFrames draws it`)
          }
        }
        if (!fast) await renderHfShot({ t, still, profile: PROFILES[profile], hfDir: dirOf(t.comp), publicDir, workers: hfWorkers })
        finish(t, t1, fast)
      } catch (e) {
        if (!(e instanceof MotionError)) throw e
        failed.push({ name: t.shot.name, message: e.message })
        console.error(`  ${t.shot.name}: FAILED, going on with the next shot (${e.message.split('\n')[0]})`)
      }
    }
  } finally {
    record()
  }
  if (failed.length) {
    throw new MotionError(`${failed.length} of ${todo.length} shot(s) failed, the others are rendered:\n${failed.map(f => `  ${f.name}: ${f.message}`).join('\n')}\nrun the same command again to render only these`)
  }
  if (chain) runChain({ picked, prepared, shotsDir, out, profile, label: pi >= 0 ? args[pi + 1] : 'only', config })
  return true
}

export { MotionError }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(`yt motion: ${e.message}`); process.exit(1) })
}
