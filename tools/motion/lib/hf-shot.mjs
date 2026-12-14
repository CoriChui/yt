// One HyperFrames shot of a motion list: the media its props name are copied into a temp project (a clone on APFS,
// so free, and never a link, so a write can't reach the owner's file), its scene module builds the project's other
// files, the pinned engine renders it, and the result is checked against the profile before it is moved into place.
// A failure leaves nothing at the shot's file. The engine's own sound is always dropped; a scene that plays a clip's sound
// (Focus) returns sound: { media, rate } and the clip's sound is laid under the rendered picture by ffmpeg.
//
// The scene contract: tools/motion/hf/<Scene>/scene.mjs exports
// build(props, ctx) -> { files: { [relPath]: string | Buffer | { file } } } (async allowed), with an index.html among
// the files. props are the shot's props as a scene gets them (media already resolved to "_assets/..." names,
// which are also their paths inside the project). ctx is { width, height, fps, seconds, look, media, scratch }: the
// frame the profile renders, the shot's length, the look (config look.motion, or the shot's own theme), media
// ({ name: absolute path inside the project }; the copies are already there, so build can read a clip's length or a
// picture's size) and scratch (an empty folder outside the project, removed after the shot, for files the scene makes
// and hands back as { file }), and rules: true on a section's first shot (the kit page prints the section rules). build may also return sound: { media, rate } (a media name of the props and its playback
// rate). The scene writes width, height, fps and seconds into its HTML: the engine takes the
// size from the composition. It never returns a file at a media path.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { tweenStyleWarnings } from './tween-style.mjs'
import { acquireRenderLock } from '../../core/lib/render-lock.mjs'
import { atempo } from '../../roughcut/lib/retime.mjs'
import { MotionError } from './errors.mjs'
import { checkEngine, renderProject, writeProject } from './hf.mjs'

const fail = m => { throw new MotionError(m) }
const SCENE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/

/** The module of HyperFrames scene `comp` in hfDir, or null when there is none (or the name could leave the folder). */
export function hfSceneFile(hfDir, comp) {
  if (typeof comp !== 'string' || !SCENE_NAME.test(comp)) return null
  const f = path.join(hfDir, comp, 'scene.mjs')
  return fs.existsSync(f) ? f : null
}

/**
 * The folder that holds scene `comp`: the first of `dirs` (the video's own pieces/hf, the scenes folder in use, the kit's)
 * with a scene.mjs for it; the last one when none has it, so the error names a real folder.
 */
export function hfSceneDir(dirs, comp) {
  const list = dirs.filter(Boolean)
  return list.find(d => hfSceneFile(d, comp)) ?? list[list.length - 1]
}

/**
 * The frame a profile renders: the cut list's format at the profile's scale. A portrait draft (a Short) is half size,
 * 540x960, since a third of 1080x1920 is too small to judge type and pixel footage by.
 */
const PORTRAIT_DRAFT_SCALE = 1 / 2
export const hfFrame = (format, profile) => {
  const scale = profile.name === 'draft' && format.height > format.width ? PORTRAIT_DRAFT_SCALE : profile.scale
  return { width: Math.round(format.width * scale), height: Math.round(format.height * scale), fps: format.fps }
}

/** The media names in resolved props: strings that name a file or folder under publicDir (what the media resolver hands out). */
export function mediaNames(props, publicDir) {
  const out = new Set()
  const walk = v => {
    if (typeof v === 'string') {
      if (!v.startsWith('_assets/') || v.length > 300 || v.includes('\n') || v.includes('..')) return
      if (fs.existsSync(path.join(publicDir, v))) out.add(v)
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(props)
  return [...out].sort()
}

/**
 * Copies a media file (or a folder, file by file) into the project: a clone where the disk can (APFS: no bytes
 * copied), else a plain copy. Never a hard link: a write into the project would then go through to the owner's recording.
 */
export function copyInto(src, dest) {
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dest, { recursive: true })
    for (const f of fs.readdirSync(src)) copyInto(path.join(src, f), path.join(dest, f))
    return
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  // COPYFILE_FICLONE clones when it can and copies when it can't
  fs.copyFileSync(src, dest, fs.constants.COPYFILE_FICLONE)
}

/** Size, fps and frame count of a render's picture by ffprobe, or null when it can't be read. */
export function probeRender(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', '-of', 'json', file], { encoding: 'utf8' })
  try {
    const s = JSON.parse(r.stdout).streams[0]
    const [n, d] = String(s.r_frame_rate).split('/').map(Number)
    return { width: s.width, height: s.height, fps: n / (d || 1), frames: Number(s.nb_frames) }
  } catch {
    return null
  }
}

/**
 * What is wrong with a render against what was asked, as a sentence, or null. A still is checked for size only.
 * want: { width, height, fps, frames, profile }.
 */
export function renderMismatch(got, want, still = false) {
  if (!got) return 'the HyperFrames render could not be read back'
  const say = (x, s) => (s ? `${x.width}x${x.height}` : `${x.width}x${x.height} at ${+x.fps.toFixed(3)} fps with ${x.frames} frames`)
  const off = got.width !== want.width || got.height !== want.height || (!still && (Math.abs(got.fps - want.fps) > 1e-3 || got.frames !== want.frames))
  return off ? `the HyperFrames render is ${say(got, still)}; the ${want.profile} profile wants ${say(want, still)} (the scene writes ctx.width, ctx.height, ctx.fps and ctx.seconds into its HTML)` : null
}

/**
 * The game sound a designed shot carries, as { media, from, rate } for muxSound, or null. Footage under a shot (Telestrator, a card
 * piece) is a `video` prop; its own sound goes under the picture with no per-video script. A clip cut without sound names the
 * source window it came from in `sound: { file: "file:~/source.mp4", from: <seconds in the source> }`, and `sound: false` or
 * `mute: true` keeps the shot silent. `props` are the resolved props (the media resolver has turned every file: into an _assets/ name).
 */
export function gameSound(props) {
  const s = props?.sound
  if (s === false || props?.mute === true) return null
  if (s && typeof s === 'object' && typeof s.file === 'string') return { media: s.file, from: Number(s.from) || 0, rate: 1 }
  if (typeof props?.video === 'string' && props.video) return { media: props.video, from: 0, rate: Number(props.rate) > 0 ? Number(props.rate) : 1 }
  return null
}

/** True when `file` has an audio stream. */
export function hasSound(file, run = spawnSync) {
  const probe = run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  return Boolean(String(probe.stdout ?? '').trim())
}

/**
 * Lays the sound of `media` (from `from` seconds in, at `rate`, pitch kept) under the picture of `video` and writes `out`, cut to
 * `seconds`; the picture is copied, not encoded again. Returns false and writes nothing when the media has no sound.
 */
export function muxSound({ video, media, rate = 1, from = 0, seconds, out, run = spawnSync }) {
  if (!hasSound(media, run)) return false
  const r = run('ffmpeg', ['-v', 'error', '-y', '-i', video, ...(from > 0 ? ['-ss', String(from)] : []), '-i', media, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', ...(rate !== 1 ? ['-af', atempo(rate)] : []), '-c:a', 'aac', '-b:a', '192k', '-t', String(seconds), '-movflags', '+faststart', out], { encoding: 'utf8' })
  if (r.error || r.status !== 0) fail(`the clip's sound could not be laid under the picture: ${firstLines(r.stderr || r.error?.message)}`)
  return true
}

/**
 * Gives an already rendered shot its game sound without drawing it again (a render kept from before sound was carried).
 * Returns true when the file was changed. A file that has sound, or a shot with none to carry, is left alone.
 */
export function ensureGameSound({ file, props, publicDir, seconds, run = spawnSync }) {
  const sound = gameSound(props)
  if (!sound || hasSound(file, run)) return false
  const src = path.join(publicDir, sound.media)
  if (!fs.existsSync(src)) return false
  const tmp = `${file}.sound${path.extname(file)}`
  try {
    if (!muxSound({ video: file, media: src, rate: sound.rate, from: sound.from, seconds, out: tmp, run })) return false
    fs.renameSync(tmp, file)
    return true
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

// the engine is checked once a run; a missing Chrome is left to the render, which fetches it
let engineChecked = false
function needEngine(run) {
  if (engineChecked) return
  const cli = checkEngine({ run, chrome: 'checked by the render' }).problems
  if (cli.length) fail(`HyperFrames is not ready: ${cli.join('; ')}. Run yt doctor for the fix.`)
  engineChecked = true
}

const firstLines = s => String(s ?? '').trim().split('\n').slice(0, 5).join('\n')

// The temp files of the shots that are running. They hold copies of the media and every clip frame, so they go on a
// normal end, an exit, Ctrl-C or SIGTERM. The handlers are installed once a process and never taken off: a signal
// that comes in while a render blocks in spawnSync is only handled after it returns, maybe after the shot has ended,
// and it must still stop the run.
const live = new Set()
const SIGNALS = { SIGINT: 2, SIGTERM: 15 }
let guarded = false
function cleanAll() {
  for (const p of live) fs.rmSync(p, { recursive: true, force: true })
  live.clear()
}
function guard() {
  if (guarded) return
  guarded = true
  process.on('exit', cleanAll)
  for (const [sig, n] of Object.entries(SIGNALS)) process.on(sig, () => { cleanAll(); process.exit(128 + n) })
}

/**
 * A shot's length on whole frames. The engine counts frames with ceil, so a length just over a frame edge (10.5006 s at
 * 30 fps) would come back one frame longer than the round() the profile asks for. Any other length is left as it is.
 */
export function wholeFrameSec(seconds, fps) {
  const n = Math.max(1, Math.round(seconds * fps))
  return Math.ceil(seconds * fps - 1e-6) > n ? n / fps : seconds
}

/**
 * Renders one HyperFrames job to t.file: a video, or with `still` one PNG of frame t.frame. t is a render.mjs job
 * ({ shot, comp, props, file, frame }). Throws a MotionError that starts with the shot's name. `run` stands in for
 * spawnSync in the engine calls (tests).
 */
export async function renderHfShot({ t, still, profile, hfDir, publicDir, workers = null, run = spawnSync, inspect }) {
  const fps = t.props.format.fps
  const frame = { ...hfFrame(t.props.format, profile), fps }
  const seconds = wholeFrameSec(t.props.seconds, fps)
  guard()
  // a video job holds the shared render lock from here: a scene's build may decode footage (ffmpeg), which is as heavy as the render.
  // renderProject takes it again below and finds it held. A still is one frame and takes none.
  const release = still ? () => {} : acquireRenderLock(inspect ? `a scene check of ${t.shot.name}` : `a render of ${t.file}`)
  try {
    return await renderHfJob({ t, still, profile, hfDir, publicDir, workers, run, frame, fps, seconds, inspect })
  } finally {
    release()
  }
}

async function renderHfJob({ t, still, profile, hfDir, publicDir, workers, run, frame, fps, seconds, inspect }) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-hf-'))
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-hf-scratch-'))
  const ext = inspect ? '' : path.extname(t.file)
  const part = inspect ? null : `${t.file}.part${ext}`
  const mine = inspect ? [project, scratch] : [part, project, scratch]
  for (const p of mine) live.add(p)
  try {
    // the media go in first, as copies, so build can read them (a clip's length, a picture's size)
    const names = mediaNames(t.props, publicDir)
    const media = Object.fromEntries(names.map(name => [name, path.join(project, name)]))
    for (const name of names) copyInto(path.join(publicDir, name), media[name])
    const mod = await import(pathToFileURL(hfSceneFile(hfDir, t.comp)).href)
    if (typeof mod.build !== 'function') fail(`scene ${t.comp} has no build(props, ctx) export`)
    let built
    try {
      built = await mod.build(t.props, { ...frame, seconds, look: t.props.theme, media, scratch, ...(t.props.rules === true ? { rules: true } : {}), ...(t.props.motionStyle ? { motionStyle: t.props.motionStyle } : {}) })
    } catch (e) {
      fail(`scene ${t.comp} could not build: ${firstLines(e?.message ?? e)}`)
    }
    const files = built?.files
    if (!files || typeof files !== 'object' || !(typeof files['index.html'] === 'string' || Buffer.isBuffer(files['index.html']))) fail(`scene ${t.comp} gave no index.html in its files`)
    // a scene file at a media path (or inside a media folder), however it is spelled, would overwrite the media
    const taken = Object.values(media)
    for (const rel of Object.keys(files)) {
      const dest = path.resolve(project, rel)
      if (taken.some(m => dest === m || dest.startsWith(m + path.sep))) fail(`scene ${t.comp} wrote ${rel}, which is a media path; a scene never writes its media`)
    }
    for (const w of tweenStyleWarnings(files['index.html'].toString(), t.props.motionStyle, t.shot.name)) console.warn(`  warning: ${w}`)
    writeProject(project, files)
    if (inspect) return await inspect(path.join(project, 'index.html'), { ...frame, seconds })
    needEngine(run)
    renderProject({ dir: project, out: part, ...frame, seconds, quality: profile.hfQuality ?? 'high', still: still ? t.frame / fps : null, workers, run })
    const bad = renderMismatch(probeRender(part), { ...frame, frames: Math.round(seconds * fps), profile: profile.name }, still)
    if (bad) fail(bad)
    // Use the same built page and copied assets as the render, before the temp project goes away.
    let layout
    if (!still) {
      const measured = run(process.execPath, [new URL('./layout-measure.mjs', import.meta.url).pathname, project, JSON.stringify({ ...frame, seconds })], { encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 })
      try {
        if (measured.status !== 0) throw new Error(firstLines(measured.stderr || measured.error?.message))
        layout = JSON.parse(measured.stdout)
        if (!Array.isArray(layout.samples)) throw new Error('no measured boxes')
      } catch (e) { layout = { error: firstLines(e.message) } }
    }
    const sound = built.sound ?? gameSound(t.props)
    if (sound && !still) {
      if (!media[sound.media]) fail(`scene ${t.comp} asked for the sound of ${sound.media}, which the shot does not carry`)
      const withSound = `${t.file}.sound${ext}`
      mine.push(withSound)
      live.add(withSound)
      if (muxSound({ video: part, media: media[sound.media], rate: sound.rate ?? 1, from: sound.from ?? 0, seconds, out: withSound, run })) fs.renameSync(withSound, part)
    }
    fs.renameSync(part, t.file)
    if (layout) {
      const { size, mtimeMs } = fs.statSync(t.file)
      fs.writeFileSync(`${t.file}.layout.json`, JSON.stringify({ ...layout, source: { size, mtimeMs } }))
    }
  } catch (e) {
    // a scene module that does not load (a syntax error) or a file that cannot be written also names the shot
    fail(`${t.shot.name}: ${e instanceof MotionError ? e.message : firstLines(e?.message ?? e)}`)
  } finally {
    for (const p of mine) {
      fs.rmSync(p, { recursive: true, force: true })
      live.delete(p)
    }
  }
}
