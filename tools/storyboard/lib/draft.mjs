// The draft video of yt storyboard --draft: the whole cut at draft size with the best picture each beat has
// (a render of the real scene, a drawn stand-in, footage, or a slate) and a temporary computer voice, so the
// owner can press play on the storyboard page and hear the pace. It is built on preview() and is a different
// file from the one the QA gate reads: <output>/storyboard/<cut>-draft.mp4, never <output>/preview/.
// Beside it: <cut>-draft.json (the sidecar the page reads) and <cut>-draft.mp4.cut-stamp.json.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { isRecording } from '../../../hooks/lib/context.mjs'
import { guideTiming, matchGuide } from '../../voice/lib/guide-match.mjs'
import { guideTts } from '../../audio/lib/guide-tts.mjs'
import { defaultFfmpeg, sayAvailable, tts, wavSec } from '../../audio/lib/tts.mjs'
import { DEFAULT_GUIDE_VOICE, guideInstalled, guidePythonOf } from '../../voice/lib/guide-run.mjs'
import { withSlates } from '../../roughcut/build-timeline.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { PREVIEW_CLOCK, checkStamp, cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { guideSlots, placeLines, placementProblems } from '../../voice/lib/guide-place.mjs'
import { motionListFor } from '../../roughcut/lib/shot-beats.mjs'
import { preview } from '../../roughcut/preview.mjs'
import { planFrames } from './frames.mjs'
import { pickFont } from './sheet.mjs'
import { withStandinTiles } from './standin-tile.mjs'

export const RECORDING_MESSAGE = 'OBS is recording; taking frames would make the recording stutter. Run it after yt rec stop.'
const OUT_OF_DATE = 'the draft is out of date, run yt storyboard --draft'

const hash = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12)

/** Where the draft video and its sidecar go for this cut list: { video, sidecar }. */
export function draftPaths(config, file) {
  const base = path.basename(file, '.json')
  const dir = path.join(config.paths.output, 'storyboard')
  return { video: path.join(dir, `${base}-draft.mp4`), sidecar: path.join(dir, `${base}-draft.json`) }
}

/**
 * The picture a draft uses for a beat, from planFrames: a render of its shot (final or stand-in), as { file },
 * else null (the beat is then its footage or its slate, as in yt cut preview).
 */
export function draftPictures(plan) {
  return (i) => {
    const e = plan[i]
    if (e?.kind === 'standin-tile' && e.file) return { file: e.file }
    if (!e || e.kind !== 'motion' || (e.status !== 'final' && e.status !== 'standin')) return null
    const file = e.file ?? e.source
    return file ? { file } : null
  }
}

const probeSeconds = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const s = parseFloat(r.stdout)
  return r.status === 0 && Number.isFinite(s) ? s : null
}

/**
 * The sidecar of this cut's draft with `video` and `sidecarFile` added, or null when there is none. A sidecar that
 * cannot be read or has the wrong shape is { broken: true, why, video, sidecarFile }, so the page names it.
 */
export function readDraft(config, file) {
  const p = draftPaths(config, file)
  if (!fs.existsSync(p.sidecar)) return null
  const broken = { broken: true, why: `the draft file ${path.basename(p.sidecar)} cannot be read, run yt storyboard --draft`, video: p.video, sidecarFile: p.sidecar }
  try {
    const d = JSON.parse(fs.readFileSync(p.sidecar, 'utf8'))
    if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.beats)) return broken
    return { ...d, video: p.video, sidecarFile: p.sidecar }
  } catch {
    return broken
  }
}

/**
 * Is this draft the cut as it is now? { ok: true } or { ok: false, why }. The video must exist, carry the cut
 * list's stamp, and be within maxDiffSec of totalSec long. readSeconds(video) is injectable.
 */
export function draftState(draft, { raw, file, root = null, totalSec, maxDiffSec = 0.5, readSeconds = probeSeconds }) {
  if (!draft) return { ok: false, why: 'no draft yet' }
  if (draft.broken) return { ok: false, why: draft.why }
  if (!draft.video || !fs.existsSync(draft.video)) return { ok: false, why: 'the draft video is gone' }
  const now = cutStampOf({ raw, file, root })
  // a draft made on the old clock times its beats differently from the timeline: out of date like a changed cut
  if (checkStamp(draft.video, now, { fix: 'yt storyboard --draft', clock: PREVIEW_CLOCK }) || draft.cutHash !== now) return { ok: false, why: OUT_OF_DATE }
  const sec = readSeconds(draft.video)
  if (sec == null || Math.abs(sec - totalSec) > maxDiffSec) return { ok: false, why: OUT_OF_DATE }
  return { ok: true }
}

/** The lines the draft voice speaks: [{ n, line }] in beat order. */
const voicedLines = (raw) => raw.beats.map((b, i) => ({ n: i + 1, line: typeof b.voice === 'string' ? b.voice.trim() : '' })).filter((x) => x.line)

/**
 * Makes the draft. ctx: { root, config, file, raw, motion? } (motion: { file, list } as motionListFor gives it).
 * opts: say (null for "no say on this machine"), ff (voice file ffmpeg), run (preview ffmpeg), recording (the
 * OBS check), guide ({ python, run }: the guide voice's Python path and runner, for tests), now. Returns { dest, sidecar (the object written), sidecarFile, notes }.
 */
export async function makeDraft(ctx, { say, ff, run, guide = {}, recording = () => isRecording(ctx.config, ctx.root), now = new Date(), plan: planner = planFrames } = {}) {
  if (recording()) throw new Error(RECORDING_MESSAGE)
  const { root, config, file, raw } = ctx
  const motion = ctx.motion === undefined ? motionListFor(file, root) : ctx.motion
  const read = readCut(raw, { config })
  const starts = timelineStarts(read)
  const out = config.paths.output
  const paths = draftPaths(config, file)
  fs.mkdirSync(path.dirname(paths.video), { recursive: true })
  // an old sidecar must not outlive a run that dies half way
  fs.rmSync(paths.sidecar, { force: true })

  const notes = []
  // a new shot not drawn yet plays its drawn stand-in tile, the one the storyboard page shows
  const plan = withStandinTiles(planner(raw, { config, motion }), { cut: raw, root, config, dir: path.join(out, 'storyboard', 'standins'), font: pickFont(config) })
  // a picture that vanished after the plan was made never aborts a draft: the beat falls back to its slate or its
  // source frame, and the note names the beat and the file
  const pick = draftPictures(plan)
  const pics = read.beats.map((b, i) => {
    const pic = pick(i, b)
    if (!pic || fs.existsSync(pic.file)) return pic
    notes.push(`beat ${i + 1}${raw.beats[i].label ? ` "${raw.beats[i].label}"` : ''}: its picture ${pic.file} is gone, so the draft shows ${b.kind === 'placeholder' ? 'the slate' : 'the source'} instead`)
    return null
  })
  const pictureFor = (i) => pics[i]
  // a placeholder with no picture plays its slate: made here, the same way yt cut timeline makes them
  const needSlate = read.beats.filter((b, i) => b.kind === 'placeholder' && !pictureFor(i, b))
  if (needSlate.length) withSlates({ ...read, beats: needSlate }, path.join(out, 'slates'), config.look)

  // the temporary voice
  const voice = { name: config.preview?.voice?.name ?? 'Samantha', wpm: config.preview?.voice?.wpm ?? 165 }
  const lines = voicedLines(raw)
  // engine "guide" reads the lines with the booth's guide voice; without its Python it falls back to say, said once
  let engine = config.preview?.voice?.engine ?? 'say'
  const guideVoice = config.preview?.voice?.guideVoice ?? config.voice?.booth?.guideVoice ?? DEFAULT_GUIDE_VOICE
  const guidePython = guide.python !== undefined ? guide.python : guidePythonOf(config)
  if (engine === 'guide' && !guideInstalled(guidePython)) {
    notes.push(`draft voice: the guide voice is not installed (${guidePython ?? 'no path'}), using say instead`)
    engine = 'say'
  }
  const guideOn = engine === 'guide'
  const sayOn = guideOn || (say === null ? false : say === undefined ? sayAvailable() : true)
  if (!sayOn) notes.push('no draft voice: say not found')
  const voiceKey = guideOn
    ? { engine: 'guide', name: guideVoice, wpm: voice.wpm, hash: hash(lines.map((x) => [x.n, x.line])) }
    : { ...voice, hash: hash(lines.map((x) => [x.n, x.line])) }
  let voiceOverride = { file: null, pieces: [], warnings: [] }
  const voiceLines = []
  if (sayOn && lines.length) {
    // a say that fails (a voice not installed, odd text) gives a silent draft and a note, the same as no say
    try {
      const cache = path.join(out, 'previews', '.cache')
      fs.mkdirSync(cache, { recursive: true })
      const sayFn = say ?? undefined
      const fps = read.fps
      const lead = config.audio?.lead ?? 0.25
      const files = new Map() // say: by line text; guide: by beat number (the slot is part of a reading)
      if (guideOn) {
        // Unmatched readings fit the beat; matched readings preserve clone speed and expose overruns.
        // a line with voiceSpan has the beats it runs over too
        const slotOf = new Map(guideSlots(raw, read, { lead }).map((s) => [s.n, s]))
        const slots = lines.map(({ n, line }) => ({ n, line, slot: slotOf.get(n).slotEnd - slotOf.get(n).slotStart }))
        const match = await matchGuide({ root, config }, { ...guide, python: guidePython })
        Object.assign(voiceKey, guideTiming(match))
        const got = await guideTts(slots, { cache, python: guidePython, voice: guideVoice, ...guideTiming(match), pronFile: path.resolve(root, expandHome(config.voice?.pronounce ?? 'pronounce.json')), ...(guide.run ? { run: guide.run } : {}), ...(ff ? { ff } : {}) })
        for (const [n, f] of got) files.set(n, f)
      } else {
        const todo = [...new Set(lines.map((x) => x.line))]
        for (let k = 0; k < todo.length; k += 4) {
          await Promise.all(todo.slice(k, k + 4).map(async (l) => files.set(l, await tts(l, voice, cache, { ...(sayFn ? { say: sayFn } : {}), ...(ff ? { ff } : {}) }))))
        }
      }
      const fileOf = (n, line) => files.get(guideOn ? n : line)
      let at = 0
      // placed as yt voice guide places them: at the slot, never over the line before (lib/guide-place.mjs)
      const slotOf = new Map(guideSlots(raw, read, { lead }).map((s) => [s.n, s]))
      const frameSec = (sec) => Math.max(1, Math.ceil(sec * fps - 1e-6)) / fps
      const placed = placeLines(lines.map(({ n, line }) => ({ ...slotOf.get(n), sec: frameSec(wavSec(fileOf(n, line))) })))
      for (const p of placementProblems(placed, fmtTimeline)) notes.push(`draft voice: ${p}`)
      const pieces = lines.map(({ n, line }, k) => {
        const sec = wavSec(fileOf(n, line))
        const durFrames = Math.max(1, Math.ceil(sec * fps - 1e-6))
        const voiceAt = raw.beats[n - 1].voiceAt ?? lead
        const piece = { beat: n, srcFrame: at, durFrames, startFrame: starts[n - 1].startFrame + Math.round(voiceAt * fps) + Math.round(placed[k].late * fps), src: fileOf(n, line), sec }
        at += durFrames
        voiceLines.push({ n, sec: Math.round(sec * 1000) / 1000 })
        return piece
      })
      const audioDir = path.join(out, 'audio')
      fs.mkdirSync(audioDir, { recursive: true })
      const wav = path.join(audioDir, `draft-sb-voice-${hash([voiceKey, fps, pieces.map((p) => p.durFrames)])}.wav`)
      if (!fs.existsSync(wav)) {
        // every line padded to whole frames so a piece's start frame is exact in the joined file
        const args = pieces.flatMap((p) => ['-i', p.src])
        const graph = pieces.map((p, k) => `[${k}:a]apad=whole_dur=${(p.durFrames / fps).toFixed(6)},atrim=duration=${(p.durFrames / fps).toFixed(6)}[a${k}]`).join(';')
        args.push('-filter_complex', `${graph};${pieces.map((_, k) => `[a${k}]`).join('')}concat=n=${pieces.length}:v=0:a=1[a]`, '-map', '[a]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', `${wav}.part.wav`)
        await (ff ?? defaultFfmpeg)(args)
        fs.renameSync(`${wav}.part.wav`, wav)
      }
      voiceOverride = { file: wav, pieces: pieces.map(({ beat, srcFrame, durFrames, startFrame }) => ({ beat, srcFrame, durFrames, startFrame })), warnings: [] }
    } catch (e) {
      voiceLines.length = 0
      voiceOverride = { file: null, pieces: [], warnings: [] }
      notes.push(`no draft voice: ${String(e?.message ?? e).split('\n')[0]}`)
    }
  }

  const height = config.storyboard?.draftHeight ?? 1080
  const r = preview({ root, config, file, raw }, { out: paths.video, height, pictureFor, voiceOverride, ...(run ? { run } : {}) })
  const sidecar = {
    cutHash: cutStampOf({ raw, file, root }),
    voiceKey,
    draftVoice: true,
    beats: r.partStarts.map((s, i) => ({ n: i + 1, previewStart: Math.round(s * 1e6) / 1e6, previewLen: Math.round(r.partLens[i] * 1e6) / 1e6 })),
    voiceLines,
    notes,
    at: now.toISOString(),
  }
  fs.writeFileSync(paths.sidecar, JSON.stringify(sidecar, null, 1) + '\n')
  return { dest: r.dest, sidecar, sidecarFile: paths.sidecar, notes }
}
