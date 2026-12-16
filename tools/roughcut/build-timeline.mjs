// yt cut timeline: turns the cut list into an FCPXML timeline for DaVinci Resolve with every clip in
// place. Placeholders become slates (a dark card naming the missing shot), unless --gaps; a beat that
// changes speed becomes its own retimed clip; a muted beat plays a copy with no audio stream. Reads
// each recording with ffprobe, stops before writing if a clip is missing or runs past its file,
// checks the FCPXML against the pinned DTD, and writes <outputBase>/next-import.lua (the main cut, cut.json) or next-import-<list name>.lua
// (any other list) for the Resolve menu script, which imports the timeline and adds a marker per beat (Resolve ignores FCPXML markers
// and clip names). Returns the timeline name.
import { recordedState, selectionLine, selectUpdates, stateOf } from './lib/resolve-patch.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isRecording } from '../../hooks/lib/context.mjs'
import { draftVoiceProblems } from '../core/lib/draft-voice.mjs'
import { expandHome } from '../core/lib/project.mjs'
import { outputProblem } from '../audio/lib/args.mjs'
import { assertArtifactSound } from '../audio/lib/artifact.mjs'
import { loadMusicIndex, measureLufs, musicLibrary, musicSettings } from '../audio/lib/music-library.mjs'
import { limitedSfx, renderCueFiles, voicePeakFor } from '../audio/lib/sfx.mjs'
import { draftSpeechLine, musicSpeech } from '../audio/lib/speech.mjs'
import { writeStepStats } from '../core/lib/timings.mjs'
import { phaseTimer, phasesLine } from './lib/phase-timer.mjs'
import { LUT_NAME, lutFilesOf } from './lib/lut.mjs'
import { recordAnchors } from '../audio/lib/music-follow.mjs'
import { shortCaptionsJson } from '../audio/lib/chunks.mjs'
import { shortOverlayProblem } from './lib/short-overlay.mjs'
import { captionOverlay, shortCaptionOpts, shortCaptionOverlay } from './lib/captions.mjs'
import { addCurves, bakeClipSound, clipDuck, clipEnvelope, clipSoundOn, duckedBeats, playsOwnFile, pointsIn, shapedBeat, shapePoints } from './lib/clip-sound.mjs'
import { overruns, readCut } from './lib/cut.mjs'
import { padShortClips } from './lib/pad-media.mjs'
import { masterGain } from './lib/loudness.mjs'
import { buildFcpxml, frames as toFrames } from './lib/fcpxml.mjs'
import { validateFcpxml, assetOverruns, overlayJoinGaps } from './lib/fcpxml-validate.mjs'
import { memeBeatGains } from './lib/meme-levels.mjs'
import { beatTags, belowVoiceNotes, fileSeconds, musicClips, placeMusic } from './lib/music.mjs'
import { beatMarkers, importFile, importFileName } from './lib/resolve.mjs'
import { probePaths } from './lib/probe-music.mjs'
import { windowBeats } from './lib/colour-copy.mjs'
import { renderSpeed, rifeSpeed, wantsRife } from './lib/retime.mjs'
import { backdropFile, slateArgs, slateFile, slateText } from './lib/slate.mjs'
import { buildClipDir, contentName, silentCopy } from './lib/stable.mjs'
import { cutStampOf } from './lib/stamp.mjs'
import { lastTimelineFile, timelineRecord, writeRecord } from '../export/lib/records.mjs'
import { renderSpec } from './lib/render-queue.mjs'
import { fmtTimeline } from './lib/timeline.mjs'
import { probeAudio, voiceFile, voicePlan } from './lib/voice-mix.mjs'
import { capThreads } from '../core/lib/ffthreads.mjs'

export function probe(file) {
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`)
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate,channels,sample_rate', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' })
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr.trim()}`)
  const j = JSON.parse(r.stdout)
  const v = j.streams.find(s => s.codec_type === 'video')
  const a = j.streams.find(s => s.codec_type === 'audio')
  if (!v) throw new Error(`no video in ${file}`)
  const [num, den] = String(v.r_frame_rate).split('/').map(Number)
  return { width: v.width, height: v.height, fps: den ? num / den : num, durationSec: Number(j.format.duration), audioChannels: a ? a.channels : 0, audioRate: a ? Number(a.sample_rate) : 0 }
}

export { probeAudio }

/**
 * The recorded voice for the timeline (config voice.file), cut into one piece per voiced beat at the times
 * yt audio retime found, or null when no voice file is set. Lines that run past their beat are named.
 */
export function voiceTrack({ root, config, raw, now = new Date() }, read) {
  const plan = voicePlan({ root, config, raw }, read)
  if (!plan) return null
  // a file in a raw folder is used as it is: nothing is written next to a recording
  const named = outputProblem(plan.file, { root, config }) ? plan.file : contentName(plan.file, null, { into: buildClipDir(path.dirname(plan.file), now) })
  return { ...plan, file: named }
}

/** Renders missing slates and turns placeholder beats into clips of them. */
export function withSlates(cut, dir, look) {
  fs.mkdirSync(dir, { recursive: true })
  let made = 0
  const media = { ...cut.media }
  const beats = cut.beats.map((b, i) => {
    if (b.kind !== 'placeholder') return b
    const file = slateFile(dir, b, cut, look.motion?.backdrop ?? {})
    if (!fs.existsSync(file)) {
      const textFiles = slateText(b).split('\n').map((line, k) => {
        const f = path.join(os.tmpdir(), `yt-slate-${process.pid}-${i}-${k}.txt`)
        fs.writeFileSync(f, line)
        return f
      })
      const r = spawnSync('ffmpeg', capThreads(slateArgs({ textFiles, out: file, durSec: b.durSec, fps: cut.fps, width: cut.width, height: cut.height, font: look.slateFont, ink: look.slateInk, paper: look.slatePaper, image: backdropFile(path.join(path.dirname(dir), 'backdrop'), look.motion?.backdrop, cut.width, cut.height) })), { encoding: 'utf8' })
      for (const f of textFiles) fs.rmSync(f, { force: true })
      if (r.error || r.status !== 0) throw new Error(`ffmpeg could not render the slate for "${b.label}": ${(r.stderr || String(r.error)).trim()}`)
      made++
    }
    const key = `slate${i}`
    media[key] = file
    return { ...b, kind: 'clip', placeholder: true, src: key, inSec: 0 }
  })
  return { cut: { ...cut, media, beats }, made }
}

const stampOf = d => {
  const p2 = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

/**
 * The music cues as Resolve clips, one per cue (lib/music.mjs musicClips), for a cut whose beats last beatSec on the timeline.
 * audio.music.resolveVolume picks the form: "baked" (each cue rendered with its level to <out>/build/music) or "keyframes"
 * (the ready track with volume keyframes). Keyframes are used only with a usable probe on record (yt cut probe-music: the
 * steps passed and the fade is straight in dB), in the form the probe found; without one the build falls back to baked
 * files and says so in one line, since music Resolve does not duck would play at full level under the voice.
 * Returns { clips, mode (the one used), notes }.
 */
export function timelineMusic({ cut, beatSec, config, speech, out }) {
  const musicCfg = musicSettings(config)
  let mode = musicCfg.resolveVolume
  let form = musicCfg.keyframeForm
  const notes = []
  if (mode === 'keyframes') {
    let probe = null
    try { probe = JSON.parse(fs.readFileSync(probePaths(config).result, 'utf8')) } catch { probe = null }
    if (probe?.usable !== true || !['db', 'linear'].includes(probe.valueForm)) {
      mode = 'baked'
      if (cut.music?.length) notes.push('music: keyframes asked for, but no passing Resolve probe on record; using baked files. Run yt cut probe-music.')
    } else if (probe.valueForm !== form) {
      notes.push(`music: audio.music.keyframeForm is "${form}", but the probe passed with "${probe.valueForm}"; the keyframes use "${probe.valueForm}"`)
      form = probe.valueForm
    }
  }
  if (!cut.music?.length) return { clips: [], mode, notes: [] }
  for (const c of cut.music) if (!fs.existsSync(cut.media[c.src])) throw new Error(`music file missing: ${cut.media[c.src]}`)
  const lens = {}
  const placed = placeMusic(cut.music, beatSec, src => (lens[src] ??= fileSeconds(cut.media[src])), { tags: beatTags(cut.beats), dynamicDefault: musicCfg.dynamic.enabled })
  // the clip names carry the track's title from the music index, when the file is a library track
  const lib = musicLibrary(config)
  const index = loadMusicIndex(lib)
  const titleOf = src => index?.entries?.find(e => e.ready && path.resolve(lib, e.ready) === path.resolve(cut.media[src]))?.title ?? null
  const clips = musicClips(cut, placed, { mode, form, speech: speech ?? [], duck: musicCfg.duck, dynamic: musicCfg.dynamic, fps: cut.fps, outDir: path.join(out, 'build', 'music'), titleOf })
  return { clips, mode, notes }
}

/**
 * The clip's own sound ducked under the voice (lib/clip-sound.mjs), for a cut whose beats last beatSec on the timeline (whole
 * frames) and whose voice is heard at speech ([{ start, end }], timeline seconds). Each beat the envelope dips in gets its sound
 * as it plays (the retimed or focus file from its in-point) baked once to <out>/build/clip-sound, and plays its silent copy
 * (the one muted beats use). Baked whatever audio.music.resolveVolume says: keyframes are not built for clip sound yet.
 * A beat's own gain and fades go into its baked file too. A beat with an ownClip (a Short's ownSound beat, whose render is
 * silent) gets its own file's sound: ownClip { file, inSec, speed }.
 * Returns { cut, files: [{ file, startFrame, durFrames, name }] } for buildFcpxml's extras.clipSound, and writes the step's
 * timing (beats, rendered, cached, sec) for yt build.
 */
export function timelineClipSound({ cut, probes, beatSec, speech, config, out }) {
  const t0 = Date.now()
  const fps = cut.fps
  const frameLens = cut.beats.map(b => Math.max(1, toFrames(b.durSec, fps)))
  const startFrames = frameLens.map((_, i) => frameLens.slice(0, i).reduce((a, b) => a + b, 0))
  const spans = startFrames.map((f, i) => ({ start: f / fps, end: f / fps + beatSec[i] }))
  const duck = clipDuck(config)
  const curve = clipEnvelope(speech ?? [], spans.length ? spans.at(-1).end : 0, duck)
  const hasSound = i => (probes[cut.beats[i].src]?.audioChannels ?? 0) > 0
  const talked = new Set(duckedBeats(cut.beats, spans, curve, hasSound))
  const baking = cut.beats.map((_, i) => i).filter(i => talked.has(i) || cut.beats[i].ownClip || (shapedBeat(cut.beats[i]) && hasSound(i)))
  const media = { ...cut.media }
  const beats = [...cut.beats]
  const files = []
  let rendered = 0
  for (const i of baking) {
    const b = cut.beats[i]
    const where = `beat ${i + 1}${b.label ? ` "${b.label}"` : ''} at ${fmtTimeline(spans[i].start)}`
    // from the frame the timeline clip starts on, for the beat's whole frames
    const shape = shapePoints(b, beatSec[i], duck)
    const points = !talked.has(i) ? shape : shapedBeat(b) ? addCurves(pointsIn(curve, spans[i].start, spans[i].end), shape) : pointsIn(curve, spans[i].start, spans[i].end)
    const from = b.ownClip ?? { file: cut.media[b.src], inSec: b.inSec, speed: 1 }
    const baked = bakeClipSound({ file: from.file, inSec: toFrames(from.inSec, fps) / fps, durSec: beatSec[i], speed: from.speed, points, outDir: path.join(out, 'build', 'clip-sound'), where })
    if (baked.rendered) rendered++
    if (hasSound(i)) {
      const key = `${b.src}~nosound`
      if (!media[key]) {
        media[key] = silentCopy(cut.media[b.src], path.join(out, 'silent'))
        probes[key] ??= probe(media[key])
      }
      beats[i] = { ...b, src: key }
    }
    files.push({ file: baked.file, startFrame: startFrames[i], durFrames: frameLens[i], name: `Clip sound beat ${i + 1}` })
  }
  writeStepStats({ clipSound: { beats: files.length, rendered, cached: files.length - rendered, sec: +((Date.now() - t0) / 1000).toFixed(2) } })
  return { cut: { ...cut, media, beats }, ducked: talked.size, files }
}

/**
 * The voice's integrated loudness (LUFS) for the music notes, measured with loudnorm once per voice file and then read from
 * <out>/build/voice-lufs.json, keyed by the file's path, size and modification time. A file that could not be measured
 * (null) is not kept, so the next build tries again. measure: (file) => LUFS or null.
 */
export function voiceLufs({ file, out, measure = f => measureLufs(f, spawnSync) }) {
  const cacheFile = path.join(out, 'build', 'voice-lufs.json')
  const st = fs.statSync(file)
  const key = `${path.resolve(file)}:${st.size}:${st.mtimeMs}`
  let cache = {}
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) } catch { cache = {} }
  if (!cache || typeof cache !== 'object' || Array.isArray(cache)) cache = {}
  if (typeof cache[key] === 'number') return cache[key]
  const lufs = measure(file)
  if (typeof lufs !== 'number' || !Number.isFinite(lufs)) return lufs ?? null
  // one entry per voice file: an older take of the same path is dropped
  for (const k of Object.keys(cache)) if (k.startsWith(`${path.resolve(file)}:`)) delete cache[k]
  cache[key] = lufs
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
  fs.writeFileSync(`${cacheFile}.part`, `${JSON.stringify(cache, null, 1)}\n`)
  fs.renameSync(`${cacheFile}.part`, cacheFile)
  return lufs
}

/** The refusal while OBS records, the same sentence yt cut preview prints. */
const RECORDING = 'OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.'

/** With the hook audio check on, the hook's end must be marked (hookEnd: true on a beat); else the check passes on nothing. */
/**
 * The timeline's name: "<cut name> <date> <time>". A Short's is "<long cut name> short <name> <date> <time>", so it
 * sorts next to its long video in the project; without a readable long cut it falls back to its own list's name.
 * A draft build (yt build --draft) puts "draft" right before the stamp, so the name says it and prune still reads the stamp.
 */
export function timelineNameFor({ cut, config, now, draft = false, readLong = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) }) {
  const stamp = `${draft ? 'draft ' : ''}${stampOf(now)}`
  if (!config?.short) return `${cut.name} ${stamp}`
  let longName = null
  try { longName = readLong(config.short.longCut)?.name ?? null } catch { /* the long cut is gone or broken */ }
  return `${longName || cut.name} short ${config.short.name} ${stamp}`
}

export function hookEndProblem(raw, hookAudioCheck) {
  if (!hookAudioCheck) return null
  return (raw.beats ?? []).some(b => b?.hookEnd) ? null : 'resolve.hookAudioCheck is on, but no beat has hookEnd: true; mark the last beat of the hook'
}

/** The LUT part of the hand-off: with resolve.lut.terminals on, the LUT's name and the files of the terminal beats. */
export function lutHandoff(cut, config) {
  return config.resolve?.lut?.terminals === true ? { lut: LUT_NAME, lutFiles: lutFilesOf(cut) } : { lut: '', lutFiles: [] }
}

/** Builds the timeline and books the seconds of every phase to the step's stats (YT_STEP_STATS) and one line at the end of the log, also when it fails. */
export function runTimeline(ctx, opts = {}) {
  const timer = phaseTimer()
  try {
    return runTimelineTimed(ctx, opts, timer)
  } finally {
    const r = timer.result()
    writeStepStats({ timeline: r })
    const line = phasesLine(r)
    if (line) console.log(`  ${line}`)
  }
}

function runTimelineTimed({ root, config, file, raw }, { gaps = false, noCaptions = false, focus = null, now = new Date(), draft: draftBuild = false, final: finalBuild = false, full = false } = {}, timer) {
  // slates, retimes and the music render with ffmpeg: never while OBS records
  if (isRecording(config, root)) throw new Error(RECORDING)
  // the temporary voice never goes into a timeline, final or not: stop before anything is written
  const draft = draftVoiceProblems({ config, root, raw })
  if (draft.length) throw new Error(`${draft.join('; ')}. The temporary voice is for the storyboard draft only and must be replaced by the real recording. This cannot be waived.`)
  const out = config.paths.output
  const outFile = path.join(out, path.basename(file).replace(/\.json$/i, '') + '.fcpxml')
  let cut = readCut(raw, { config })
  assertArtifactSound({ root, config, raw }, { cut })
  // the voice is placed on the beats as written (speed, focus renders and slates keep each beat's frames)
  const voice = voiceTrack({ root, config, raw, now }, cut)
  timer.lap('setup')
  // the recordings as written: readable, and no clip runs past its file (named by its source time)
  const probes = {}
  const missing = []
  // and the beat overlays (kinetic type), whose formats the FCPXML needs too
  for (const key of new Set([...cut.beats.filter(b => b.kind === 'clip').map(b => b.src), ...cut.beats.filter(b => b.overlay).map(b => b.overlay.src)])) {
    try { probes[key] = probe(cut.media[key]) } catch (e) { missing.push(`${key}: ${e.message}`) }
  }
  timer.lap('probe')
  if (missing.length) throw new Error(`can't read the media:\n  ${missing.join('\n  ')}`)
  // a clip 1 or 2 frames short of its beat plays a padded copy; further past the file fails here, in seconds, before the slow copies
  const padded = padShortClips(cut, probes, { dir: path.join(out, 'padded'), probe })
  cut = padded.cut
  Object.assign(probes, padded.probes)
  timer.lap('pad')
  const over = overruns(cut, probes)
  if (over.length) throw new Error(`clips past the end of their file:\n  ${over.join('\n  ')}`)
  // the voice's peak, measured once and only when something is held under it: the sound cues and the meme clips.
  // With no voice yet it is the peak yt audio brings a voice to, the same as in the preview
  const voicePeak = cut.sfx?.length || cut.beats.some(b => b.meme !== undefined) ? voicePeakFor(voice?.file, config).peak : null
  // meme clips are turned down on their timeline clip, the same as in the preview (measured on the recordings as written)
  const memes = memeBeatGains(cut, { config, voicePeak })
  // a beat with a focus render (focus: { 'focus-<i>': file }) plays the render, already cut and retimed; a Short's one
  // render gives every beat { file, inSec }, its piece of the render from the beat's start;
  // a beat that changes speed without one becomes a retimed clip of its own
  const media = { ...cut.media }
  for (const [k, v] of Object.entries(focus ?? {})) media[k] = typeof v === 'string' ? v : v.file
  let sped = 0
  let focused = 0
  const beats = cut.beats.map((b, i) => {
    const f = focus?.[`focus-${i}`]
    if (f) {
      focused++
      // a Short's render is silent: an ownSound beat keeps its own file's sound
      const ownClip = typeof f !== 'string' && playsOwnFile(cut, i) && (probes[b.src]?.audioChannels ?? 0) > 0 ? { ownClip: { file: cut.media[b.src], inSec: b.inSec, speed: b.speed ?? 1 } } : {}
      return { ...b, kind: 'clip', src: `focus-${i}`, inSec: typeof f === 'string' ? 0 : f.inSec, durSec: b.durSec / (b.speed ?? 1), speed: 1, ...ownClip }
    }
    if (b.kind !== 'clip' || (b.speed ?? 1) === 1) return b
    // slowed footage gets model frames in between (yt rife); a missing program falls back to repeated frames
    const smooth = wantsRife(b, config.rife) ? rifeSpeed({ src: cut.media[b.src], inSec: b.inSec, durSec: b.durSec, speed: b.speed, dir: path.join(out, 'rife'), settings: config.rife, what: `beat ${i + 1}${b.label ? ` "${b.label}"` : ''}` }) : null
    media[`speed-${i}`] = smooth ?? renderSpeed(b, cut.media[b.src], path.join(out, 'retimed'))
    sped++
    return { ...b, src: `speed-${i}`, inSec: 0, durSec: b.durSec / b.speed, speed: 1 }
  })
  cut = { ...cut, media, beats }
  timer.lap('slow')
  let made = 0
  if (!gaps) ({ cut, made } = withSlates(cut, path.join(out, 'slates'), config.look))
  timer.lap('slates')
  // generated clips (retimed, slates) are probed too; the FCPXML needs their formats
  for (const key of new Set(cut.beats.filter(b => b.kind === 'clip').map(b => b.src))) probes[key] ??= probe(cut.media[key])
  timer.lap('probe')
  // raw recordings (yuvj420p, full range, bt470bg) play colour-matched copies in Resolve, so they look like the designed shots (C300)
  // only the windows the beats use are copied, not the hours of raw footage around them
  const windowed = windowBeats(cut.beats, cut.media, path.join(out, 'colour'))
  for (const key of Object.keys(windowed.media)) if (windowed.media[key] !== cut.media[key]) probes[key] = probe(windowed.media[key])
  cut = { ...cut, media: windowed.media, beats: windowed.beats }
  timer.lap('colour')
  // a muted beat plays a copy of its clip with no audio stream: nothing exists on the audio track for it
  const media2 = { ...cut.media }
  const beats2 = cut.beats.map(b => {
    if (b.kind !== 'clip' || !b.mute || !probes[b.src]?.audioChannels) return b
    const key = `${b.src}~nosound`
    if (!media2[key]) {
      media2[key] = silentCopy(cut.media[b.src], path.join(out, 'silent'))
      probes[key] = probe(media2[key])
    }
    return { ...b, src: key }
  })
  cut = { ...cut, media: media2, beats: beats2 }
  timer.lap('silent')
  // the music, one clip per cue, timed to the beats exactly as the timeline lays them (whole frames)
  const beatSec = cut.beats.map(b => Math.max(1, toFrames(b.durSec, cut.fps)) / cut.fps)
  // the music ducks around the voice's heard words, the same envelope as the preview and the studio
  const musicCfg = musicSettings(config)
  const ducking = !!voice && clipSoundOn(config)
  const speech = cut.music?.length || ducking ? musicSpeech({ root, config, raw, read: cut, onDraft: f => console.log(draftSpeechLine(f)) }) : null
  const music = timelineMusic({ cut, beatSec, config, speech, out })
  timer.lap('music')
  // the clip's own sound under the voice: the same envelope, baked per beat on lane -5, the clip playing its silent copy
  // without ducking (no voice, or audio.clipSound off) only the beats with a level of their own, or a sound the render lost, are baked
  const levels = cut.beats.some(b => b.ownClip || (shapedBeat(b) && (probes[b.src]?.audioChannels ?? 0) > 0))
  const clip = ducking || levels ? timelineClipSound({ cut, probes, beatSec, speech: ducking ? speech : [], config, out }) : null
  timer.lap('clipSound')
  if (clip) cut = clip.cut
  if (clip?.files.length && music.mode === 'keyframes') music.notes.push('clip sound: keyframes are not built for clip sound yet; its level is baked into its own files')
  // an underVoice cue that stays too loud against the voice is named (the index has each track's loudness)
  const loudNotes = voice && cut.music?.some(c => c.underVoice)
    ? belowVoiceNotes({ cues: cut.music, media: cut.media, index: loadMusicIndex(musicLibrary(config)), libraryDir: musicLibrary(config), voiceLufs: voiceLufs({ file: voiceFile({ root, config }), out }), belowVoiceLu: musicCfg.belowVoiceLu, depthDb: musicCfg.duck.depthDb })
    : []
  timer.lap('loudness')
  const timelineSec = beatSec.reduce((a, b) => a + b, 0)
  // the sound cues, placed and held under the voice the same way as in the preview, each rendered to its own file at whole-frame starts
  const beatStarts = beatSec.map((_, i) => beatSec.slice(0, i).reduce((a, b) => a + b, 0))
  const sfx = limitedSfx(cut, { config, voicePeak, timelineStarts: beatStarts, previewStarts: beatStarts, totalSec: timelineSec })
  const cueDir = path.join(out, 'build', 'cues')
  const cues = sfx ? renderCueFiles(sfx.cues, sfx.files, { tailMs: sfx.tailMs, outDir: cueDir }).map((c, i) => ({
    file: c.file, startFrame: Math.round(c.startSec * cut.fps), durFrames: Math.max(1, toFrames(c.durSec, cut.fps)),
    name: c.meme !== undefined ? `Meme sound ${c.meme}` : `Sound cue ${sfx.cues[i].file}`,
  })) : []
  timer.lap('cues')
  const srt = path.resolve(root, expandHome(config.captions.srt ?? 'captions.srt'))
  // a portrait cut (a Short) draws its word chunks from captions.json next to the srt (yt audio captions); else the srt
  const shortJson = cut.height > cut.width ? shortCaptionsJson(srt) : null
  let captions = noCaptions ? null
    : shortJson ? (fs.existsSync(shortJson) ? shortCaptionOverlay(shortJson, timelineSec, config, path.join(out, 'preview', 'captions-overlay.mov'), shortCaptionOpts(file, root, config)) : null)
    : fs.existsSync(srt) ? captionOverlay(srt, timelineSec, config.captions, path.join(out, 'preview', 'captions-overlay.mov')) : null
  timer.lap('captions')
  const overlayProblem = shortOverlayProblem({ config, noCaptions, captions })
  if (overlayProblem) throw new Error(overlayProblem)
  if (captions) captions = { ...captions, file: contentName(captions.file, fs.readFileSync(`${captions.file}.key`, 'utf8'), { into: buildClipDir(path.dirname(captions.file), now) }) }
  timer.lap('captions')
  const { xml, totalSec, problems } = buildFcpxml(cut, probes, captions, voice, { cues, beatGains: memes.gains, music: music.clips, masterGainDb: masterGain(config), ...(clip ? { clipSound: clip.files } : {}) })
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(outFile, xml)
  timer.lap('fcpxml')
  const check = validateFcpxml(outFile, { dtd: expandHome(config.fcpxml.dtd.file) })
  if (!check.ok) throw new Error(`the FCPXML does not match the FCPXML 1.9 DTD, so Resolve may misread it:\n  ${check.errors.join('\n  ')}`)

  const past = assetOverruns(xml)
  if (past.length) throw new Error(`${past.length} clip(s) in the FCPXML run past the end of their media, so Resolve would show black:\n  ${past.join('\n  ')}`)

  const joinGaps = overlayJoinGaps(xml, { fps: cut.fps })
  if (joinGaps.length) throw new Error(`${joinGaps.length} overlay gap(s) at a join between two overlaid beats, a flicker of bare footage in Resolve (qa rule overlay-join-gap):\n  ${joinGaps.join('\n  ')}`)

  timer.lap('validation')
  const overlays = cut.beats.filter(b => b.overlay).length
  // what Resolve already has: the clips that changed since the last import are swapped in its timeline, unless --full or a change
  // the API cannot make in place (tools/roughcut/lib/resolve-patch.mjs); the state of this build is kept for the import to record
  const project = config.resolve.project ?? config.slug
  const stateFile = path.join(out, 'resolve-state.json')
  let prevState = null
  try { prevState = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { /* no earlier import */ }
  const builtName = timelineNameFor({ cut, config, now, draft: draftBuild })
  const nextState = stateOf({
    timeline: builtName, project, fps: cut.fps, width: cut.width, height: cut.height,
    beats: cut.beats.map((b, i) => ({ file: b.kind === 'clip' ? cut.media[b.src] : `placeholder ${i}`, inSec: b.inSec ?? 0, durFrames: Math.max(1, toFrames(b.durSec, cut.fps)) })),
    audioFiles: [voice?.file, captions?.file, ...music.clips.map(m => m.file), ...(clip?.files ?? []).map(c => c.file), ...cues.map(c => ({ file: c.file, at: c.startFrame, len: c.durFrames }))].filter(Boolean),
  })
  // a draft and a final never share a timeline, and the final is never patched into a draft
  const selection = selectUpdates(prevState && prevState.final === finalBuild && Boolean(prevState.draft) === draftBuild ? prevState : null, nextState, { full: full || finalBuild })
  const timelineName = selection.mode === 'full' ? builtName : prevState.timeline
  fs.writeFileSync(path.join(out, 'resolve-state-next.json'), JSON.stringify({ ...recordedState(prevState, nextState, selection), timeline: timelineName, final: finalBuild, draft: draftBuild, selection }, null, 1))
  console.log(`  ${selectionLine(selection)}`)
  // the end of the hook (the first beat marked hookEnd), for the optional hook audio check
  const hookProblem = hookEndProblem(raw, config.resolve.hookAudioCheck)
  if (hookProblem) throw new Error(hookProblem)
  let hookEndFrame = 0
  if (config.resolve.hookAudioCheck) {
    let at = 0
    for (const [i, b] of cut.beats.entries()) {
      at += Math.max(1, toFrames(b.durSec, cut.fps))
      if (raw.beats[i]?.hookEnd) { hookEndFrame = at; break }
    }
  }
  const markers = beatMarkers({ ...cut, beats: cut.beats.map(b => (b.placeholder ? { ...b, kind: 'placeholder' } : b)) })
  const handoff = path.join(config.paths.outputBase, importFileName(file, root))
  const render = renderSpec({ config, cut, timelineName, final: finalBuild, draft: draftBuild })
  // Resolve renders into this folder; it has to be there
  if (render) fs.mkdirSync(render.targetDir, { recursive: true })
  fs.mkdirSync(path.dirname(handoff), { recursive: true })
  fs.writeFileSync(handoff, importFile({
    fcpxml: outFile, timelineName, project: config.resolve.project ?? config.slug, createProject: config.resolve.createProject === true, markers, report: path.join(out, 'resolve-report.txt'),
    hookAudioCheck: config.resolve.hookAudioCheck, hookEndFrame, musicFiles: [...new Set(music.clips.map(m => path.basename(m.file)))], clipSoundFiles: [...new Set((clip?.files ?? []).map(c => path.basename(c.file)))], cutHash: cutStampOf({ raw, file, root }),
    masterPreset: config.resolve.masterPreset ?? null, width: cut.width, height: cut.height,
    render, patch: selection.mode === 'patch' ? { timeline: timelineName, clips: selection.clips } : null,
    ...lutHandoff(cut, config),
    // the beat overlays' lane, named in Resolve (lane 1 is V2, lane 2 over the captions is V3)
    ...(overlays ? { videoTrackNames: { [captions ? 3 : 2]: 'Kinetic type' } } : {}),
  }))

  // the main cut's timeline (or a Short's, in its own output folder), for yt export check: its name, its whole-frame
  // length and beats, and the cut stamp. Resolve does not have it yet, so it is pending: yt build --resolve marks it
  // after a clean import, and the export check also takes a clean import report for it (the owner ran the menu script by hand)
  if (path.basename(handoff) === 'next-import.lua' || config.short) {
    writeRecord(lastTimelineFile(config), timelineRecord({
      timelineName, fps: cut.fps, beatFrames: beatSec.map(s => Math.round(s * cut.fps)), labels: cut.beats.map(b => b.label ?? ''),
      cutHash: cutStampOf({ raw, file, root }), list: file, now, imported: false, report: path.join(out, 'resolve-report.txt'), draft: draftBuild,
    }))
  }

  timer.lap('handoff')
  const holes = cut.beats.filter(b => b.placeholder || b.kind === 'placeholder').length
  console.log(`yt cut timeline: ${outFile}`)
  if (draftBuild) console.log(`  draft timeline: yt export check and packaging refuse it; build without --draft for the one that ships`)
  console.log(`  timeline "${timelineName}", ${fmtTimeline(totalSec)} long: ${cut.beats.length - holes} clips, ${holes} placeholders${gaps ? ' (gaps)' : ` (slates, ${made} new)`}, ${sped} retimed${focus ? `, ${focused} with focus renders` : ''}`)
  if (music.clips.length) console.log(`  music: ${music.clips.length} cues, their own clips (${music.mode})`)
  if (clip?.ducked) console.log(`  clip sound: ${clip.ducked} beats ducked under the voice (baked, ${clipDuck(config).depthDb} dB)`)
  if (clip && clip.files.length > clip.ducked) console.log(`  clip sound: ${clip.files.length - clip.ducked} more beats baked with their own level or their own file's sound`)
  if (captions) console.log(`  captions: ${captions.file}${captions.fresh ? ' (new)' : ''} on track V2${shortJson ? ` (Short chunks, ${config.shorts.look.captions.engine})` : ''}`)
  if (overlays) console.log(`  kinetic type: ${overlays} overlays on track V${captions ? 3 : 2} ("Kinetic type")`)
  if (voice) console.log(`  voice: ${voice.file} (${voice.pieces.length} lines, its own audio track)`)
  if (sfx) console.log(`  sound cues: ${cueDir} (${cues.length} cues, their own audio track)`)
  for (const n of [...padded.notes, ...memes.notes, ...(sfx?.notes ?? []), ...loudNotes]) console.log(`  note: ${n}`)
  for (const n of music.notes) console.log(`  ${n}`)
  for (const w of voice?.warnings ?? []) console.log(`  warning: ${w}`)
  for (const p of problems) console.log(`  problem: ${p}`)
  if (path.basename(handoff) === 'next-import.lua') console.log(`  Resolve: Workspace > Scripts > ${config.resolve.scriptName} imports it into the project "${config.resolve.project ?? config.slug}"`)
  else if (config.short) console.log(`  Resolve: yt build --resolve imports it into the project "${config.resolve.project ?? config.slug}" through the menu script; next-import.lua is left alone`)
  else console.log(`  Resolve: not the main cut, so its import file is ${path.basename(handoff)} (next-import.lua is left alone; copy it over to import this list)`)
  if (!outFile.startsWith(path.join(os.homedir(), 'Movies') + path.sep)) console.log('  Note: the App Store Resolve can only read ~/Movies; this file is outside it')
  // which beats each music cue sits over now, so a later insert or move is noticed (yt audio music follow)
  recordAnchors(raw, { config, file })
  return { fcpxml: outFile, timelineName, totalSec, handoff, report: path.join(out, 'resolve-report.txt'), markers: markers.length }
}
