// yt motion render <motion.json> [--only name,name] [--still [--at 2,5.5]] [--final] [--force] [--concurrency N] [--keys]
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
import { PROFILES, assetSignature, changedParts, keyFile, keyParts, partsFile, profileFile, readKey, renderKey } from './lib/cache.mjs'
import { hfVersions as installedHfVersions } from './lib/hf.mjs'
import { hfSceneFile, renderHfShot } from './lib/hf-shot.mjs'
import { sceneProblems } from './lib/props.mjs'
import { lengthOf, rulesPropProblem, shotProps } from './lib/shots.mjs'
import { isStandin, standinFlagProblem } from './lib/standin.mjs'
import { shortProps } from './lib/short-props.mjs'
import { listConfig, shortOf } from '../core/lib/short.mjs'
import { focusDir, pickFocus } from '../roughcut/focus.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CONCURRENCY = 6
// A draft is a third size, so a video wider than this is swapped for a third-size copy (same picture, same
// sound). Frame extraction costs about as much as the pixels it hands over.
const PROXY_OVER = 2200
const hfDir = process.env.YT_MOTION_HF_DIR ? path.resolve(process.env.YT_MOTION_HF_DIR) : path.join(here, 'hf')
const publicDir = path.join(here, 'public')

const fail = m => { throw new MotionError(m) }

const assetName = (key, ext) => `_assets/${crypto.createHash('sha1').update(key).digest('hex').slice(0, 12)}${ext}`
const link = (src, dest) => {
  // a hard link where possible (same disk, no copy)
  try { fs.linkSync(src, dest) } catch { fs.copyFileSync(src, dest) }
}

function makeMedia(rel) {
  function media(value) {
    if (value.startsWith('file:')) {
      const src = rel(value.slice(5))
      if (!fs.existsSync(src)) fail(`missing file ${src}`)
      const name = assetName(src, path.extname(src))
      const dest = path.join(publicDir, name)
      if (!fs.existsSync(dest)) link(src, dest)
      return name
    }
    if (value.startsWith('dir:')) {
      const src = rel(value.slice(4))
      if (!fs.existsSync(src)) fail(`missing folder ${src}`)
      const name = assetName(src, '')
      const dest = path.join(publicDir, name)
      fs.mkdirSync(dest, { recursive: true })
      for (const f of fs.readdirSync(src)) if (!fs.existsSync(path.join(dest, f))) link(path.join(src, f), path.join(dest, f))
      return name
    }
    if (value.startsWith('frame:')) {
      const at = value.lastIndexOf('@')
      const src = rel(value.slice(6, at))
      const sec = Number(value.slice(at + 1))
      if (!fs.existsSync(src)) fail(`missing video ${src}`)
      // the source's change time is part of the key, so a re-rendered video never serves a stale still
      const name = assetName(`${src}@${sec}@${fs.statSync(src).mtimeMs}`, '.png')
      const dest = path.join(publicDir, name)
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
      ? prof === 'draft' && /^file:.*\.(mp4|mov|m4v)$/i.test(v) ? thirdSize(media(v)) : media(v)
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

// hfVersions: the installed HyperFrames key versions (injected by tests)
export async function main(args, { hfVersions = installedHfVersions } = {}) {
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
  const only = oi >= 0 ? args[oi + 1].split(',') : null
  const note = retiredEngineNote(list.shots.filter(sh => !only || only.includes(sh.name)))
  if (note) console.error(note) // stderr: --keys prints JSON on stdout
  const still = args.includes('--still')
  const force = args.includes('--force')
  const profile = args.includes('--final') ? 'final' : 'draft'
  const ci = args.indexOf('--concurrency')
  const concurrency = ci >= 0 ? Number(args[ci + 1]) : CONCURRENCY
  // HyperFrames sizes its own workers from the cores and memory unless --concurrency is given
  const hfWorkers = ci >= 0 ? concurrency : null
  const ai = args.indexOf('--at')
  const atSecs = ai >= 0 ? args[ai + 1].split(',').map(Number) : null
  fs.mkdirSync(path.join(publicDir, '_assets'), { recursive: true })
  const resolveMedia = makeMedia(rel)

  const prepare = (shot, prof) => {
    const comp = shot.composition ?? 'Card'
    const engine = shotEngine(shot)
    if (engine !== 'hyperframes') fail(`${shot.name}: engine is "hyperframes", not "${engine}"`)
    if (!hfSceneFile(hfDir, comp)) fail(`${shot.name}: no HyperFrames scene ${comp} (looked for ${path.join(hfDir, String(comp), 'scene.mjs')})`)
    const flag = standinFlagProblem(shot) ?? rulesPropProblem(shot, list)
    if (flag) fail(flag)
    const raw = shotProps(list, shot, { config, cut })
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
    if (!(props.seconds > 0)) fail(`${shot.name}: no length (props.seconds or a cut-list beat)`)
    const bad = sceneProblems(comp, props, { standin: isStandin(shot), engine })
    if (bad.length) fail(`${shot.name}: ${bad.join('; ')}`)
    return { shot, comp, props, engine }
  }
  // what a key holds beside the scene and props: the scenes folder and the installed versions (read once; an install that
  // differs from the pins stops here)
  let hfv = null
  const engineKey = () => ({ hfDir, versions: (hfv ??= hfVersions()) })
  const keyOf = (p, prof, still = null) => renderKey({ comp: p.comp, props: p.props, profile: prof, media: assetSignature(p.props, publicDir), still, ...engineKey() })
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
  const todo = []
  for (const shot of list.shots) {
    if (only && !only.includes(shot.name)) continue
    const p = prepare(shot, profile)
    const fps = p.props.format.fps
    const last = Math.round(p.props.seconds * fps) - 1
    const jobs = still
      ? (atSecs ?? [null]).map(sec => ({ file: profileFile(path.join(out, sec === null ? `${shot.name}.png` : `${shot.name}@${sec}.png`), profile), frame: sec === null ? last : Math.min(last, Math.round(sec * fps)), ...(sec === null ? { key: keyOf(p, profile, last) } : {}) }))
      : [{ file: profileFile(path.join(out, `${shot.name}.mp4`), profile), key: keyOf(p, profile), parts: keyParts({ comp: p.comp, props: p.props, profile, media: assetSignature(p.props, publicDir), ...engineKey() }) }]
    for (const job of jobs) {
      if (!still && !force && fs.existsSync(job.file) && readKey(job.file) === job.key) {
        console.log(`  ${shot.name}: current, kept ${job.file}`)
        shots.push({ name: shot.name, sec: 0, frames: Math.round(p.props.seconds * fps), cached: true })
        continue
      }
      let old = null
      try { old = JSON.parse(fs.readFileSync(partsFile(job.file), 'utf8')) } catch { /* none saved */ }
      const why = still ? null : force ? ['forced'] : !fs.existsSync(job.file) ? ['no render yet'] : changedParts(old, job.parts)
      todo.push({ ...p, ...job, why })
    }
  }
  if (!todo.length) { recordMotionRun({ profile, concurrency, sec: +((Date.now() - runT0) / 1000).toFixed(1), shots }, { config: own, at: runAt }); return true }

  // after a render: the key, the parts and the props it was rendered from, so a check can tell a stale render from a current one
  const finish = (t, t1) => {
    if (!still) {
      fs.writeFileSync(`${t.file}.props.json`, JSON.stringify(shotProps(list, t.shot, { config, cut })))
      fs.writeFileSync(keyFile(t.file), t.key)
      fs.writeFileSync(partsFile(t.file), JSON.stringify(t.parts))
    } else if (t.key) fs.writeFileSync(keyFile(t.file), t.key)
    // each shot names its engine and its own workers (what --concurrency asked for, else the engine's auto)
    const hf = { engine: 'hyperframes', concurrency: hfWorkers ?? 'auto' }
    shots.push({ name: t.shot.name, sec: +((Date.now() - t1) / 1000).toFixed(1), frames: still ? 1 : Math.round(t.props.seconds * t.props.format.fps), cached: false, why: t.why ?? undefined, ...hf })
    console.log(`  ${t.shot.name}: ${t.props.seconds.toFixed(1)} s -> ${t.file} (${((Date.now() - t1) / 1000).toFixed(0)} s, ${profile}${t.why ? `, changed: ${t.why.join(', ')}` : ''})`)
  }
  try {
    for (const t of todo) {
      const t1 = Date.now()
      await renderHfShot({ t, still, profile: PROFILES[profile], hfDir, publicDir, workers: hfWorkers })
      finish(t, t1)
    }
  } finally {
    recordMotionRun({ profile, concurrency, sec: +((Date.now() - runT0) / 1000).toFixed(1), shots }, { config: own, at: runAt })
  }
  return true
}

export { MotionError }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(`yt motion: ${e.message}`); process.exit(1) })
}
