// yt cut timeline: turns the cut list into an FCPXML timeline for DaVinci Resolve with every clip in
// place. Placeholders become slates (a dark card naming the missing shot), unless --gaps; a beat that
// changes speed becomes its own retimed clip; a muted beat plays a copy with no audio stream. Reads
// each recording with ffprobe, stops before writing if a clip is missing or runs past its file,
// checks the FCPXML against the pinned DTD, and writes <outputBase>/next-import.lua for the Resolve
// menu script, which imports the timeline and adds a marker per beat (Resolve ignores FCPXML markers
// and clip names). Returns the timeline name.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expandHome } from '../core/lib/project.mjs'
import { outputProblem } from '../audio/lib/args.mjs'
import { loadTiming, matchSpans, voicePieces } from '../audio/lib/retime.mjs'
import { captionOverlay } from './lib/captions.mjs'
import { overruns, readCut } from './lib/cut.mjs'
import { buildFcpxml, frames as toFrames } from './lib/fcpxml.mjs'
import { validateFcpxml } from './lib/fcpxml-validate.mjs'
import { musicBed } from './lib/music.mjs'
import { beatMarkers, importFile } from './lib/resolve.mjs'
import { renderSpeed } from './lib/retime.mjs'
import { slateArgs, slateFile, slateText } from './lib/slate.mjs'
import { contentName, silentCopy } from './lib/stable.mjs'
import { fmtTimeline, timelineStarts } from './lib/timeline.mjs'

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

/** An audio file's length, channels and rate. */
export function probeAudio(file) {
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`)
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,channels,sample_rate', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' })
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr.trim()}`)
  const j = JSON.parse(r.stdout)
  const a = j.streams.find(x => x.codec_type === 'audio')
  if (!a) throw new Error(`no audio in ${file}`)
  return { durationSec: Number(j.format.duration), channels: a.channels, rate: Number(a.sample_rate) }
}

/**
 * The recorded voice for the timeline (config voice.file), cut into one piece per voiced beat at the times
 * yt audio retime found, or null when no voice file is set. Lines that run past their beat are named.
 */
export function voiceTrack({ root, config, raw }, read) {
  if (!config.voice?.file) return null
  const file = path.resolve(root, expandHome(config.voice.file))
  const timing = loadTiming(config)
  if (!timing) throw new Error(`voice.file is set, but the voice is not timed yet: run yt audio retime <words.json> --write first`)
  const a = probeAudio(file)
  const lead = timing.lead ?? config.audio.lead
  const tail = timing.tail ?? config.audio.tail
  const pieces = voicePieces(raw, read, matchSpans(raw, timing.spans, { config }), { lead, tail, recordingSec: a.durationSec })
  const ends = timelineStarts(read)
  const warnings = pieces
    .map(p => ({ p, over: p.toTimeline(p.to) - ends[p.beat - 1].end }))
    .filter(x => x.over > 0)
    .map(x => `beat ${x.p.beat} at ${fmtTimeline(ends[x.p.beat - 1].start)}: its line runs ${x.over.toFixed(1)} s past the beat; run yt audio retime --write`)
  // a file in a raw folder is used as it is: nothing is written next to a recording
  const named = outputProblem(file, { root, config }) ? file : contentName(file)
  return { file: named, sec: a.durationSec, channels: a.channels, rate: a.rate, pieces, warnings }
}

/** Renders missing slates and turns placeholder beats into clips of them. */
function withSlates(cut, dir, look) {
  fs.mkdirSync(dir, { recursive: true })
  let made = 0
  const media = { ...cut.media }
  const beats = cut.beats.map((b, i) => {
    if (b.kind !== 'placeholder') return b
    const file = slateFile(dir, b, cut)
    if (!fs.existsSync(file)) {
      const textFiles = slateText(b).split('\n').map((line, k) => {
        const f = path.join(os.tmpdir(), `yt-slate-${process.pid}-${i}-${k}.txt`)
        fs.writeFileSync(f, line)
        return f
      })
      const r = spawnSync('ffmpeg', slateArgs({ textFiles, out: file, durSec: b.durSec, fps: cut.fps, width: cut.width, height: cut.height, font: look.slateFont, ink: look.slateInk, paper: look.slatePaper }), { encoding: 'utf8' })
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

/** With the hook audio check on, the hook's end must be marked (hookEnd: true on a beat); else the check passes on nothing. */
export function hookEndProblem(raw, hookAudioCheck) {
  if (!hookAudioCheck) return null
  return (raw.beats ?? []).some(b => b?.hookEnd) ? null : 'resolve.hookAudioCheck is on, but no beat has hookEnd: true; mark the last beat of the hook'
}

export function runTimeline({ root, config, file, raw }, { gaps = false, noCaptions = false, focus = null, now = new Date() } = {}) {
  const out = config.paths.output
  const outFile = path.join(out, path.basename(file).replace(/\.json$/i, '') + '.fcpxml')
  let cut = readCut(raw, { config })
  // the voice is placed on the beats as written (speed, focus renders and slates keep each beat's frames)
  const voice = voiceTrack({ root, config, raw }, cut)
  // the recordings as written: readable, and no clip runs past its file (named by its source time)
  const probes = {}
  const missing = []
  for (const key of new Set(cut.beats.filter(b => b.kind === 'clip').map(b => b.src))) {
    try { probes[key] = probe(cut.media[key]) } catch (e) { missing.push(`${key}: ${e.message}`) }
  }
  if (missing.length) throw new Error(`can't read the media:\n  ${missing.join('\n  ')}`)
  const over = overruns(cut, probes)
  if (over.length) throw new Error(`clips past the end of their file:\n  ${over.join('\n  ')}`)
  // a beat with a focus render (focus: { 'focus-<i>': file }) plays the render, already cut and retimed;
  // a beat that changes speed without one becomes a retimed clip of its own
  const media = { ...cut.media, ...(focus ?? {}) }
  let sped = 0
  let focused = 0
  const beats = cut.beats.map((b, i) => {
    if (focus?.[`focus-${i}`]) {
      focused++
      return { ...b, src: `focus-${i}`, inSec: 0, durSec: b.durSec / (b.speed ?? 1), speed: 1 }
    }
    if (b.kind !== 'clip' || (b.speed ?? 1) === 1) return b
    media[`speed-${i}`] = renderSpeed(b, cut.media[b.src], path.join(out, 'retimed'))
    sped++
    return { ...b, src: `speed-${i}`, inSec: 0, durSec: b.durSec / b.speed, speed: 1 }
  })
  cut = { ...cut, media, beats }
  let made = 0
  if (!gaps) ({ cut, made } = withSlates(cut, path.join(out, 'slates'), config.look))
  // generated clips (retimed, slates) are probed too; the FCPXML needs their formats
  for (const key of new Set(cut.beats.filter(b => b.kind === 'clip').map(b => b.src))) probes[key] ??= probe(cut.media[key])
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
  // the music bed, timed to the beats exactly as the timeline lays them (whole frames)
  const beatSec = cut.beats.map(b => Math.max(1, toFrames(b.durSec, cut.fps)) / cut.fps)
  let bed = musicBed(cut, beatSec, outFile.replace(/\.fcpxml$/i, '') + '-music.wav')
  if (bed) bed = { ...bed, file: contentName(bed.file) }
  const timelineSec = beatSec.reduce((a, b) => a + b, 0)
  const srt = path.resolve(root, expandHome(config.captions.srt ?? 'captions.srt'))
  let captions = !noCaptions && fs.existsSync(srt) ? captionOverlay(srt, timelineSec, config.captions, path.join(out, 'preview', 'captions-overlay.mov')) : null
  if (captions) captions = { ...captions, file: contentName(captions.file, fs.readFileSync(`${captions.file}.key`, 'utf8')) }
  const { xml, totalSec } = buildFcpxml(cut, probes, bed, captions, voice)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(outFile, xml)
  const check = validateFcpxml(outFile, { dtd: expandHome(config.fcpxml.dtd.file) })
  if (!check.ok) throw new Error(`the FCPXML does not match the FCPXML 1.9 DTD, so Resolve may misread it:\n  ${check.errors.join('\n  ')}`)

  const timelineName = `${cut.name} ${stampOf(now)}`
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
  const handoff = path.join(config.paths.outputBase, 'next-import.lua')
  fs.mkdirSync(path.dirname(handoff), { recursive: true })
  fs.writeFileSync(handoff, importFile({
    fcpxml: outFile, timelineName, project: config.resolve.project ?? config.slug, markers, report: path.join(out, 'resolve-report.txt'),
    hookAudioCheck: config.resolve.hookAudioCheck, hookEndFrame, bedFile: bed ? path.basename(bed.file) : '',
  }))

  const holes = cut.beats.filter(b => b.placeholder || b.kind === 'placeholder').length
  console.log(`yt cut timeline: ${outFile}`)
  console.log(`  timeline "${timelineName}", ${fmtTimeline(totalSec)} long: ${cut.beats.length - holes} clips, ${holes} placeholders${gaps ? ' (gaps)' : ` (slates, ${made} new)`}, ${sped} retimed${focus ? `, ${focused} with focus renders` : ''}`)
  if (bed) console.log(`  music bed: ${bed.file} (${bed.placed.length} cues, its own audio track)`)
  if (captions) console.log(`  captions: ${captions.file}${captions.fresh ? ' (new)' : ''} on track V2`)
  if (voice) console.log(`  voice: ${voice.file} (${voice.pieces.length} lines, its own audio track)`)
  for (const w of voice?.warnings ?? []) console.log(`  warning: ${w}`)
  console.log(`  Resolve: Workspace > Scripts > ${config.resolve.scriptName} imports it into the project "${config.resolve.project ?? config.slug}"`)
  if (!outFile.startsWith(path.join(os.homedir(), 'Movies') + path.sep)) console.log('  Note: the App Store Resolve can only read ~/Movies; this file is outside it')
  return { fcpxml: outFile, timelineName, totalSec, handoff, report: path.join(out, 'resolve-report.txt'), markers: markers.length }
}
