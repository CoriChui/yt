// yt cut preview <spec.json> [--no-voice]
//
// The sketch preview: a way to choose between edit options in a minute or two instead of rendering each one.
// A spec (docs/reference/preview-spec.md) lists options. Each option says which beats of the cut it replaces
// and gives rough sketch panels, each with its seconds and its voice line. For every option the page shows:
//   - a pacing strip: the cut as it is now, and the cut with the option's panels in place of the beats it replaces
//   - the beats as they are now (stills and a clip of the cut's preview) with a draft voice (macOS say)
//   - the sketch panels (rough.js) and a boardomatic: the panels at their real seconds, voice line as a subtitle, same draft voice
//   - a check badge per option and per panel (holds, fails, unchecked)
// Everything lands in ONE self-contained page, <output>/previews/<slug>/index.html. A failing option is still
// shown, marked, at the bottom. A sketch never touches the cut list, next-import*.lua or Resolve.
//
// It reads the "now" pictures from the cut's preview video (yt cut preview, made by yt build), so it refuses to
// run when that video is not this cut: a different cut stamp, or a length that differs from the cut list's by
// more than preview.maxLengthDiffSec (a build is running, or the cut list changed since the last build).

import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome } from '../core/lib/project.mjs'
import { logRun, timingsFile } from '../core/lib/timings.mjs'
import { readCut } from './lib/cut.mjs'
import { ffmpeg } from './lib/ffpool.mjs'
import { layoutPanel, parseStillPath } from './lib/sketch-layout.mjs'
import { esc, panelSvg, sketchTheme } from './lib/sketch-svg.mjs'
import { checkStamp, cutStampOf, writeStamp } from './lib/stamp.mjs'
import { fmtTimeline, timelineStarts } from './lib/timeline.mjs'

const STATUS = new Set(['holds', 'fails', 'unchecked'])
const DRAW_TYPES = new Set(['box', 'line', 'curve', 'arrow', 'screen', 'board', 'bars', 'ring', 'text', 'still'])
const hash = (x) => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 12)

class SketchError extends Error {}
const fail = (m) => { throw new SketchError(m) }

/** Is this JSON a preview spec (and not a cut list)? */
export const isPreviewSpec = (j) => !!j && Array.isArray(j.options) && !Array.isArray(j.beats)

/** Problems in a spec, as plain sentences ([] when it is fine). beatCount: how many beats the cut has. */
export function checkSpec(spec, beatCount) {
  const out = []
  if (!spec.slug || !/^[a-z0-9-]+$/.test(spec.slug)) out.push('spec needs a "slug" of lowercase letters, digits and dashes')
  if (!(spec.options ?? []).length) out.push('spec needs "options"')
  if (spec.range !== undefined && !(Array.isArray(spec.range) && spec.range.length === 2 && spec.range.every(Number.isInteger) && spec.range[0] >= 1 && spec.range[0] <= spec.range[1])) out.push('"range" must be [first beat, last beat]')
  const ids = new Set()
  for (const [k, o] of (spec.options ?? []).entries()) {
    const where = `option ${o.id ?? k + 1}`
    if (!o.id || ids.has(o.id)) out.push(`${where}: needs a unique "id"`)
    ids.add(o.id)
    if (!o.title) out.push(`${where}: needs a "title"`)
    if (o.idea !== undefined && (typeof o.idea !== 'string' || !o.idea.trim())) out.push(`${where}: "idea" must be text, one sentence on what the shot tells`)
    if (!o.check || !STATUS.has(o.check.status)) out.push(`${where}: check.status must be holds, fails or unchecked`)
    else if (o.check.status !== 'unchecked' && !o.check.source) out.push(`${where}: a checked option names its source (check.source)`)
    const r = o.replaces ?? []
    if (!r.length) out.push(`${where}: "replaces" lists the beat numbers it replaces`)
    if (r.some((n, i) => !Number.isInteger(n) || n < 1 || n > beatCount || (i && n <= r[i - 1]))) out.push(`${where}: "replaces" must be beat numbers from 1 to ${beatCount}, in order`)
    if (!(o.panels ?? []).length) out.push(`${where}: needs "panels"`)
    for (const [j, p] of (o.panels ?? []).entries()) {
      if (!(p.sec >= 0) && !(spec.shotSec ?? {})[p.shows]) out.push(`${where} panel ${j + 1}: needs "sec" (0 for a cut with no picture), or "shows" with an estimate in shotSec`)
      for (const d of p.draw ?? []) if (!DRAW_TYPES.has(d.type)) out.push(`${where} panel ${j + 1}: unknown draw type "${d.type}"`)
      if (p.check && !STATUS.has(p.check.status)) out.push(`${where} panel ${j + 1}: check.status must be holds, fails or unchecked`)
    }
  }
  return out
}

/** A panel's seconds: its own (0 is a cut with no picture), else the spec's estimate for its kind of shot. */
export const panelSec = (spec, p) => (p.sec >= 0 ? p.sec : (spec.shotSec ?? {})[p.shows])

/** An option's estimate per kind of shot ({ card: 4, explain: 6 }) as the blocks its strip row shows. */
export const estimateBlocks = (est) => Object.entries(est ?? {}).filter(([, s]) => s > 0).map(([k, s]) => ({ sec: s, shows: k, peak: null, n: null }))

/**
 * The pacing strip: the cut's beats in spec.range ([first, last], all by default) as blocks { sec, shows, peak, n },
 * and for each option the same row with its replaced beats swapped for its panels.
 * beats: [{ n, len, shows, peak }].
 */
export function stripRows(spec, beats) {
  const [a, b] = spec.range ?? [1, beats.length]
  const now = beats.filter((x) => x.n >= a && x.n <= b).map((x) => ({ sec: +x.len.toFixed(2), shows: x.shows ?? 'card', peak: x.peak ?? null, n: x.n }))
  const rows = [{ id: 'now', title: 'Now', blocks: now }]
  for (const o of spec.options) {
    // the option's blocks go where its first replaced beat was; every replaced beat leaves the row (they need not be next to each other)
    const gone = new Set(o.replaces)
    const first = now.findIndex((x) => gone.has(x.n))
    const panels = o.estimate ? estimateBlocks(o.estimate) : o.panels.map((p) => ({ sec: panelSec(spec, p), shows: p.shows ?? 'explain', peak: p.peak ?? null, n: null })).filter((x) => x.sec > 0)
    const blocks = first < 0 ? now : [...now.slice(0, first).filter((x) => !gone.has(x.n)), ...panels, ...now.slice(first).filter((x) => !gone.has(x.n))]
    rows.push({ id: o.id, title: o.title, blocks })
  }
  return rows.map((r) => ({ ...r, total: +r.blocks.reduce((s, x) => s + x.sec, 0).toFixed(2) }))
}

/** Beat numbers in words: "29 and 31", "18, 25, 26 and 34 to 36". */
export function beatList(ns) {
  const runs = []
  for (const n of ns) {
    const last = runs[runs.length - 1]
    if (last && n === last[1] + 1) last[1] = n
    else runs.push([n, n])
  }
  const parts = runs.map(([a, b]) => (a === b ? String(a) : b === a + 1 ? `${a}, ${b}` : `${a} to ${b}`))
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]
}

/** Options in page order: failing ones last, the rest as the spec lists them. */
export const pageOrder = (options) => [...options.filter((o) => o.check.status !== 'fails'), ...options.filter((o) => o.check.status === 'fails')]

/**
 * The refusal text when the preview video is not the cut, or null when it is. previewSec: the video's length, or null when it
 * cannot be read (a build is rewriting it). cutSec: what the cut list adds up to.
 */
export function lengthProblem(previewSec, cutSec, { file = 'the preview', tol = 0.5 } = {}) {
  if (previewSec == null) return `${file} cannot be read (a build may be writing it right now). Wait for the build, then run this again.`
  if (Math.abs(previewSec - cutSec) > tol) {
    return `${file} is ${previewSec.toFixed(1)} s and the cut list is ${cutSec.toFixed(1)} s: a build is running, or the cut list changed since the last build. The "now" pictures would be from the wrong cut. Build the cut (yt build), then run this again.`
  }
  return null
}

/**
 * The cut list's beats as the sketch needs them: n, label, start and len on the timeline (the owner's times), pStart and
 * pLen in the preview video (which joins parts of their real length), shows, peak and the voice line.
 */
export function previewBeats(raw, cut) {
  const starts = timelineStarts(cut)
  let at = 0
  return cut.beats.map((b, i) => {
    const pLen = b.durSec / (b.speed ?? 1)
    const out = {
      n: i + 1, label: b.label, start: starts[i].start, len: starts[i].end - starts[i].start, end: starts[i].end,
      pStart: at, pLen, shows: raw.beats[i]?.shows, peak: raw.beats[i]?.peak, voice: String(raw.beats[i]?.voice ?? '').trim(),
    }
    at += pLen
    return out
  })
}

/**
 * A panel that keeps beat n as it is: its seconds, its voice line, and a still taken from the cut's preview video at
 * `at` (0.6 by default) of its length. For a spec built by a script from the live cut.
 */
export function keptBeat(raw, n, { config = null, previewFile, at = 0.6 } = {}) {
  const cut = readCut(raw, { config })
  const b = previewBeats(raw, cut)[n - 1]
  if (!b) throw new Error(`beat ${n} is not in the cut list, which has ${cut.beats.length} beats`)
  const sec = +(b.pStart + b.pLen * at).toFixed(2)
  return { sec: +b.len.toFixed(2), shows: b.shows, voice: b.voice || undefined, kept: true, draw: [{ type: 'still', path: `${previewFile} @ ${sec} (beat ${n} as it is)` }] }
}

const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => reject(new SketchError(`${cmd} could not run: ${e.message}`)))
    p.on('close', (code) => (code === 0 ? resolve() : reject(new SketchError(`${cmd} failed: ${err.trim().split('\n').slice(-3).join('\n')}`))))
  })
const ff = async (args) => {
  const r = await ffmpeg(['-v', 'error', '-y', ...args])
  if (r.status !== 0) throw new SketchError(`ffmpeg failed: ${(r.error?.message ?? r.stderr).trim().split('\n').slice(-3).join('\n')}`)
}
async function poolAll(items, n, fn) {
  const queue = items.map((x, i) => [x, i])
  const out = []
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    for (let it = queue.shift(); it; it = queue.shift()) out[it[1]] = await fn(it[0])
  }))
  return out
}

/** One draft voice line as a 48 kHz stereo wav, cached by its text and voice. */
async function tts(line, voice, cache) {
  const out = path.join(cache, `tts-${hash([line, voice])}.wav`)
  if (fs.existsSync(out)) return out
  const aiff = path.join(cache, `tts-${process.pid}-${hash(line)}.aiff`)
  await run('say', ['-v', voice.name, '-r', String(voice.wpm), '-o', aiff, line])
  await ff(['-i', aiff, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-ac', '2', '-c:a', 'pcm_s16le', `${out}.part.wav`])
  fs.renameSync(`${out}.part.wav`, out)
  fs.rmSync(aiff, { force: true })
  return out
}

/** Seconds in a 48 kHz stereo 16-bit wav of our own making (header of 44 bytes or a little more). */
const wavSec = (file) => Math.max(0, fs.statSync(file).size - 78) / 192000

/** Work on one output file runs once, even when two options ask for the same file at the same time. */
const inFlight = new Map()
const once = (out, make) => {
  if (!inFlight.has(out)) inFlight.set(out, make().finally(() => inFlight.delete(out)))
  return inFlight.get(out)
}

/** One track: each voice file starting lead seconds into its slot, as long as the slots add up to. slots: [{ sec, file|null }]. */
async function voiceTrack(slots, out, lead) {
  return once(out, async () => {
    if (fs.existsSync(out)) return out
    const total = slots.reduce((s, x) => s + x.sec, 0)
    const used = []
    let at = 0
    for (const s of slots) {
      if (s.file) used.push({ file: s.file, ms: Math.round((at + lead) * 1000) })
      at += s.sec
    }
    const args = ['-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo']
    for (const u of used) args.push('-i', u.file)
    const parts = used.map((u, i) => `[${i + 1}:a]adelay=${u.ms}|${u.ms}[a${i}]`)
    const mix = `[0:a]${used.map((_, i) => `[a${i}]`).join('')}amix=inputs=${used.length + 1}:normalize=0:duration=first[m]`
    args.push('-filter_complex', [...parts, mix].join(';'), '-map', '[m]', '-c:a', 'aac', '-b:a', '64k', `${out}.part.m4a`)
    await ff(args)
    fs.renameSync(`${out}.part.m4a`, out)
    return out
  })
}

/** A video's length in seconds from ffprobe, or null when it can't be read. */
export const probeSeconds = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const s = parseFloat(r.stdout)
  return r.status === 0 && Number.isFinite(s) ? s : null
}

const dataUri = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/** The cut's preview video: spec.preview, else the focus preview, else the plain one, as yt cut preview names them. */
export function previewCandidates({ config, cutFile, spec, specDir }) {
  if (spec.preview) return [path.resolve(specDir, expandHome(spec.preview))]
  const base = path.join(config.paths.output, 'preview', path.basename(cutFile, '.json'))
  return [`${base}-focus.mp4`, `${base}.mp4`]
}

/** The first candidate that exists and carries the cut list's stamp; else throws with the reason of the first one that exists. */
export function pickPreview(candidates, stamp) {
  const found = candidates.filter((f) => fs.existsSync(f))
  if (!found.length) fail(`no preview of the cut at ${candidates[0]}: run yt build first`)
  const reasons = []
  for (const f of found) {
    const why = checkStamp(f, stamp, { fix: 'yt build', what: `the preview ${path.basename(f)}` })
    if (!why) return f
    reasons.push(why)
  }
  return fail(reasons[0])
}

/** Runs the sketch preview. ctx: { root, config, file (the spec), raw (the spec, parsed) }. Returns { page, total, steps, cutHash }. */
export async function sketchPreview(ctx, { log = console.log, voice: useVoice = true } = {}) {
  const t0 = Date.now()
  const steps = {}
  const step = async (name, fn) => {
    const t = Date.now()
    try { return await fn() } finally { steps[name] = +((Date.now() - t) / 1000).toFixed(1) }
  }
  const { root, config, file: specFile, raw: spec } = ctx
  const specDir = path.dirname(specFile)
  const cutFile = path.resolve(specDir, expandHome(spec.cut ?? path.join(root, 'cut.json')))
  let rawCut
  try { rawCut = JSON.parse(fs.readFileSync(cutFile, 'utf8')) } catch (e) { fail(`could not read the cut list ${cutFile}: ${e.message}`) }
  const cut = readCut(rawCut, { config })
  const problems = checkSpec(spec, cut.beats.length)
  if (problems.length) fail(`the spec has problems:\n  ${problems.join('\n  ')}`)
  const theme = sketchTheme(config)
  const prev = config.preview ?? {}
  const voice = useVoice && prev.voice?.name ? { name: prev.voice.name, wpm: prev.voice.wpm ?? 165 } : null
  const lead = prev.leadSec ?? 0.25
  const outDir = path.join(config.paths.output, 'previews', spec.slug)
  const cache = path.join(config.paths.output, 'previews', '.cache')
  fs.mkdirSync(outDir, { recursive: true })
  fs.mkdirSync(cache, { recursive: true })

  // the "now" pictures come from the cut's preview video, so it must be this cut: same stamp, same length
  const stamp = cutStampOf({ raw: rawCut, file: cutFile, root })
  const previewFile = pickPreview(previewCandidates({ config, cutFile, spec, specDir }), stamp)
  const beats = previewBeats(rawCut, cut)
  const cutSec = beats.length ? beats[beats.length - 1].pStart + beats[beats.length - 1].pLen : 0
  const bad = lengthProblem(probeSeconds(previewFile), cutSec, { file: `the preview (${path.basename(previewFile)})`, tol: prev.maxLengthDiffSec ?? 0.5 })
  if (bad) fail(bad)
  const rows = stripRows(spec, beats)
  const previewKey = hash(`${previewFile}|${fs.statSync(previewFile).mtimeMs}`)

  // 1. in parallel: every draft voice line, the grey stills named by panels, a still of each replaced beat as it is now
  const lines = new Set()
  for (const o of spec.options) {
    for (const n of o.replaces) if (beats[n - 1].voice) lines.add(beats[n - 1].voice)
    for (const p of o.panels) if (p.voice) lines.add(p.voice)
  }
  const voiceOf = new Map()
  const nowStill = new Map()
  const stillOf = new Map()
  const stillParts = [...new Set(spec.options.flatMap((o) => o.panels.flatMap((p) => (p.draw ?? []).filter((d) => d.type === 'still' && d.path).map((d) => d.path))))]
  await step('voice+now', () =>
    Promise.all([
      voice ? poolAll([...lines], 6, async (l) => voiceOf.set(l, await tts(l, voice, cache))) : null,
      poolAll(stillParts, 8, async (sp) => {
        // a still named as "<video> @ <time> (note)": one frame of it, grey
        const p = parseStillPath(sp)
        const file = p ? expandHome(p.file) : null
        if (!file || !fs.existsSync(file)) return
        const f = path.join(cache, `still-${hash([file, p.sec, fs.statSync(file).mtimeMs])}.jpg`)
        if (!fs.existsSync(f)) await ff(['-ss', p.sec.toFixed(3), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-2,hue=s=0', '-q:v', '5', f])
        if (fs.existsSync(f)) stillOf.set(sp, dataUri(f, 'image/jpeg'))
      }),
      poolAll([...new Set(spec.options.flatMap((o) => o.replaces))], 8, async (n) => {
        const b = beats[n - 1]
        const f = path.join(cache, `now-${previewKey}-${n}.jpg`)
        if (!fs.existsSync(f)) await ff(['-ss', (b.pStart + b.pLen / 2).toFixed(3), '-i', previewFile, '-frames:v', '1', '-vf', 'scale=480:-2,hue=s=0', '-q:v', '5', f])
        nowStill.set(n, f)
      }),
    ]),
  )
  const unreadable = stillParts.filter((sp) => !stillOf.has(sp))
  const warnings = unreadable.map((sp) => `a still could not be read, so its panel shows an empty box: ${sp}`)

  // 2. the voice tracks, the clip of the beats as they are now (with the same draft voice), the sketch SVGs
  const media = {}
  await step('tracks', () =>
    poolAll(spec.options, 4, async (o) => {
      const segs = o.replaces.map((n) => beats[n - 1])
      const nowSlots = segs.map((b) => ({ sec: b.len, file: b.voice ? voiceOf.get(b.voice) ?? null : null }))
      const used = o.panels.filter((p) => panelSec(spec, p) > 0)
      const optSlots = used.map((p) => ({ sec: panelSec(spec, p), file: p.voice ? voiceOf.get(p.voice) ?? null : null }))
      const nowAudio = await voiceTrack(nowSlots, path.join(cache, `now-voice-${hash([nowSlots, lead])}.m4a`), lead)
      const optAudio = await voiceTrack(optSlots, path.join(cache, `opt-voice-${hash([optSlots, lead])}.m4a`), lead)
      const nowClip = path.join(cache, `nowclip-${hash([previewKey, o.replaces, nowAudio])}.mp4`)
      await once(nowClip, async () => {
        if (fs.existsSync(nowClip)) return
        // the replaced beats one after another (they need not be next to each other in the cut), with the same draft voice
        const graph = segs.map((b, i) => `[0:v]trim=start=${b.pStart.toFixed(3)}:end=${(b.pStart + b.pLen).toFixed(3)},setpts=PTS-STARTPTS,scale=960:-2[v${i}]`).join(';') + `;${segs.map((_, i) => `[v${i}]`).join('')}concat=n=${segs.length}:v=1:a=0[v]`
        await ff(['-i', previewFile, '-i', nowAudio, '-filter_complex', graph, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-f', 'mp4', `${nowClip}.part.mp4`])
        fs.renameSync(`${nowClip}.part.mp4`, nowClip)
      })
      const svgs = o.panels.map((p, j) => panelSvg(layoutPanel(p.draw ?? [], (d) => stillOf.get(d.path) ?? null), theme, { seed: 7 + j }))
      media[o.id] = { nowClip, optAudio, svgs }
    }),
  )

  // draft voice longer than its slot: say so, the option's seconds are then too short for its words
  const voiceNotes = {}
  for (const o of spec.options) {
    voiceNotes[o.id] = o.panels.map((p) => {
      const f = p.voice ? voiceOf.get(p.voice) : null
      const sec = panelSec(spec, p)
      return f && sec > 0 && lead + wavSec(f) > sec + 0.05 ? +(lead + wavSec(f)).toFixed(1) : null
    })
    voiceNotes[o.id].forEach((v, j) => v && warnings.push(`option ${o.id} panel ${j + 1}: the draft voice needs ${v} s and the panel has ${panelSec(spec, o.panels[j])} s`))
  }

  // 3. the page
  const page = await step('page', async () => {
    const file = path.join(outDir, 'index.html')
    fs.writeFileSync(file, html({ spec, rows, beats, media, nowStill, theme, stampShort: stamp.slice(0, 8), voice, voiceNotes, warnings }))
    writeStamp(file, stamp, { cut: cutFile })
    return file
  })
  const total = +((Date.now() - t0) / 1000).toFixed(1)
  logRun('sketch', { spec: path.basename(specFile), slug: spec.slug, options: spec.options.length, total, steps }, timingsFile(config))
  log(`yt cut preview: ${page}`)
  log(`  ${spec.options.length} options, ${total} s (${Object.entries(steps).map(([k, v]) => `${k} ${v} s`).join(', ')})${voice ? '' : '; no draft voice'}`)
  for (const w of warnings) log(`  warning: ${w}`)
  return { page, total, steps, cutHash: stamp, warnings }
}

/** The command: refuses while OBS records, then runs the sketch preview. Returns false when it refused or failed. */
export async function runSketch(ctx, opts = {}) {
  if (isRecording(ctx.config, ctx.root)) {
    console.error('yt cut preview: OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.')
    return false
  }
  try {
    await sketchPreview(ctx, opts)
    return true
  } catch (e) {
    console.error(`yt cut preview: ${e.message}`)
    return false
  }
}

function html({ spec, rows, beats, media, nowStill, theme, stampShort, voice, voiceNotes, warnings }) {
  const colorOf = (name) => esc(theme.colors[name] ?? name ?? theme.graphite)
  const kinds = [...new Set(rows.flatMap((r) => r.blocks.map((b) => b.shows)))]
  const kindCss = kinds.map((k) => `.track .k-${esc(k.replace(/[^a-z0-9]/gi, ''))},.legend .k-${esc(k.replace(/[^a-z0-9]/gi, ''))}{background:${esc(theme.kinds[k] ?? theme.graphite)}}`).join('')
  const maxT = Math.max(...rows.map((r) => r.total))
  const strip = rows
    .map((r) => `<div class="trow"><span class="rl">${esc(r.title)}</span><div><div class="track" style="width:${((r.total / maxT) * 100).toFixed(2)}%">${r.blocks
      .map((b) => `<span class="k-${esc(String(b.shows).replace(/[^a-z0-9]/gi, ''))}${b.peak ? ' pk' : ''}" style="flex:${b.sec}${b.peak ? `;--pk:${colorOf(theme.peaks[b.peak] ?? theme.peaks.default ?? 'accent')}` : ''}" title="${b.n ? `beat ${b.n}, ` : 'draft, '}${b.sec} s, ${esc(b.shows)}${b.peak ? `, peak: ${esc(b.peak)}` : ''}"></span>`)
      .join('')}</div></div><span class="t">${fmt(r.total)}</span></div>`)
    .join('')
  const badge = { holds: 'checked: holds', fails: 'checked: fails', unchecked: 'not checked yet' }
  const sections = pageOrder(spec.options)
    .map((o) => {
      const m = media[o.id]
      const nowLen = o.replaces.reduce((s, n) => s + beats[n - 1].len, 0)
      const used = o.panels.map((p, j) => ({ p, j, sec: panelSec(spec, p) })).filter((x) => x.sec > 0)
      const optLen = used.reduce((s, x) => s + x.sec, 0)
      const starts = used.map((_, i) => used.slice(0, i).reduce((s, x) => s + x.sec, 0))
      // the clip joins the replaced beats one after another: where each starts in the clip and on the timeline
      const nowSegs = o.replaces.reduce((a, n) => [...a, { c: a.length ? a[a.length - 1].c + a[a.length - 1].len : 0, len: beats[n - 1].len, tl: beats[n - 1].start }], [])
      const nowCards = o.replaces
        .map((n) => `<figure class="panel"><img src="${dataUri(nowStill.get(n), 'image/jpeg')}" alt="beat ${n} as it is now"><figcaption><span class="dur">beat ${n} at ${fmtTimeline(beats[n - 1].start)} · ${beats[n - 1].len.toFixed(1)} s</span><span class="cap">${esc(beats[n - 1].voice || '(no voice)')}</span></figcaption></figure>`)
        .join('')
      const optCards = o.panels
        .map((p, j) => {
          const sec = panelSec(spec, p)
          const note = voiceNotes[o.id][j]
          return `<figure class="panel"><div class="sheet">${m.svgs[j]}</div><figcaption><span class="dur">${j + 1} · ${sec > 0 ? `${sec.toFixed(1)} s${p.sec >= 0 ? '' : ' (estimate)'}` : 'cut (no picture)'}</span>${p.kept ? '<span class="pv v-kept">kept as it is</span>' : p.check?.status ? `<span class="pv v-${esc(p.check.status)}">${badge[p.check.status]}${p.check.note ? `: ${esc(p.check.note)}` : ''}</span>` : ''}${note ? `<span class="pv v-fails">draft voice needs ${note} s</span>` : ''}<span class="cap">${esc(p.voice || '(no voice)')}</span></figcaption></figure>`
        })
        .join('')
      const stage = used.map((x, i) => `<div class="bp" data-voice="${esc(x.p.voice ?? '')}"${i ? ' hidden' : ''}>${m.svgs[x.j]}</div>`).join('')
      return `<section class="opt ${o.check.status}" aria-labelledby="h-${esc(o.id)}">
  <div class="mhead"><h2 id="h-${esc(o.id)}">${esc(o.title)}</h2><span class="verdict v-${o.check.status}">${badge[o.check.status]}</span></div>
  ${o.idea ? `<p class="idea">${esc(o.idea)}</p>` : ''}
  <p class="meta">Replaces beat${o.replaces.length > 1 ? 's' : ''} ${beatList(o.replaces)} (${nowLen.toFixed(1)} s now, about ${optLen.toFixed(1)} s as sketched${o.estimate ? `; estimate by kind of shot: ${Object.entries(o.estimate).filter(([, v]) => v > 0).map(([k, v]) => `${esc(k)} ${v} s`).join(', ')}` : ''}).${o.check.note ? ` ${esc(o.check.note)}` : ''}${o.check.source ? ` <span class="src">Source: ${esc(o.check.source)}</span>` : ''}</p>
  <div class="pins" data-opt="${esc(o.id)}" data-now="${esc(JSON.stringify(nowSegs))}" data-new="${beats[o.replaces[0] - 1].start}"><button type="button" data-side="now">Pin this frame of Now</button><button type="button" data-side="new">Pin this moment of Option</button></div>
  <div class="cols">
    <div><div class="lab now">Now · ${nowLen.toFixed(1)} s</div><video controls preload="metadata" poster="${dataUri(nowStill.get(o.replaces[0]), 'image/jpeg')}" src="${dataUri(m.nowClip, 'video/mp4')}"></video><div class="board">${nowCards}</div></div>
    <div><div class="lab optl">Option · ${optLen.toFixed(1)} s</div><div class="bm" data-starts="${esc(JSON.stringify(starts))}"><div class="stage">${stage}<div class="sub" hidden></div></div><audio controls preload="auto" src="${dataUri(m.optAudio, 'audio/mp4')}"></audio></div><div class="board">${optCards}</div></div>
  </div>
</section>`
    })
    .join('\n')
  const legend = kinds.map((k) => `<span><i class="k-${esc(k.replace(/[^a-z0-9]/gi, ''))}"></i>${esc(k)}</span>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(spec.title ?? spec.slug)}</title>
<style>
:root{color-scheme:light;--paper:#eef1f4;--sheet:${esc(theme.paper)};--ink:${esc(theme.ink)};--graphite:${esc(theme.graphite)};--rule:${esc(theme.rule)};--match:${colorOf('match')};--fail:${colorOf('fail')};--hand:${esc(theme.font)}}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding:28px 16px 64px;display:grid;gap:24px}
h1{font:700 clamp(26px,4vw,38px)/1.1 system-ui,sans-serif;margin:0}h2{font:700 22px/1.2 system-ui,sans-serif;margin:0}
p{margin:0;max-width:72ch}.eyebrow{font:600 12px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--graphite)}
.box,.opt{background:var(--sheet);border:1px solid var(--rule);border-radius:10px;padding:18px;display:grid;gap:12px}
.opt.fails{border:2px solid var(--fail)}
.mhead{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;justify-content:space-between}
.verdict{font:600 13px/1 ui-monospace,Menlo,monospace;padding:5px 9px;border-radius:99px;border:1px solid currentColor}
.v-holds{color:var(--match)}.v-fails{color:var(--fail)}.v-unchecked{color:var(--graphite)}.v-kept{color:var(--graphite)}
.pv{font:600 11px/1.3 ui-monospace,Menlo,monospace}
.idea{margin:0;font:600 16px/1.4 system-ui,sans-serif;color:var(--ink)}.meta{font:14px/1.45 system-ui,sans-serif;color:var(--graphite)}.src{font:12px ui-monospace,Menlo,monospace}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media (max-width:760px){.cols{grid-template-columns:1fr}}.cols>*{min-width:0}
.lab{font:600 12px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px}.now{color:var(--graphite)}.optl{color:var(--match)}
video{width:100%;aspect-ratio:16/9;background:#000;border-radius:4px;display:block;margin-bottom:10px}
.stage{position:relative;aspect-ratio:16/9;border:1.5px solid var(--ink);border-radius:3px;overflow:hidden;background:var(--sheet)}.stage svg{width:100%;height:100%;display:block}.bp[hidden]{display:none}
.sub{position:absolute;left:50%;bottom:6%;transform:translateX(-50%);max-width:86%;background:#000;color:#fff;font:600 15px/1.25 system-ui,sans-serif;padding:4px 10px;border-radius:4px;text-align:center}
.bm audio{width:100%;display:block;margin:8px 0 10px}
.board{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px}
.panel{margin:0;display:grid;gap:4px}.panel img,.panel .sheet{width:100%;display:block;border:1.5px solid var(--ink);border-radius:3px;background:var(--sheet)}.panel .sheet svg{display:block;width:100%;height:auto}
.panel figcaption{display:grid;gap:2px}.dur{font:12px ui-monospace,Menlo,monospace;color:var(--graphite)}.cap{font:15px/1.25 var(--hand)}
.strip{display:grid;gap:8px}.trow{display:grid;grid-template-columns:150px 1fr 48px;gap:10px;align-items:center;font:13px ui-monospace,Menlo,monospace}
.rl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.t{color:var(--graphite);text-align:right}
.track{display:flex;height:30px;border-radius:4px;overflow:hidden;border:1px solid var(--rule)}.track span{height:100%;border-right:1px solid var(--sheet);position:relative;background:var(--graphite)}
.track span.pk::after{content:"";position:absolute;left:50%;top:-1px;width:8px;height:8px;transform:translate(-50%,0) rotate(45deg);background:var(--sheet);border:2px solid var(--pk)}
${kindCss}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;font:12px ui-monospace,Menlo,monospace;color:var(--graphite)}.legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:5px;vertical-align:-2px}
.pins{display:flex;flex-wrap:wrap;gap:8px}.pins button,#rn button{font:600 14px system-ui,sans-serif;min-height:44px;padding:0 14px;border:1px solid var(--ink);border-radius:6px;background:var(--sheet);color:var(--ink)}
#rn form{display:grid;grid-template-columns:110px 1fr auto;gap:8px}#rn input{font:16px system-ui,sans-serif;min-height:44px;padding:0 10px;border:1px solid var(--rule);border-radius:6px;min-width:0}
.nl{margin:0;padding-left:22px;display:grid;gap:4px}.nb{display:flex;flex-wrap:wrap;gap:8px;align-items:center}@media (max-width:560px){#rn form{grid-template-columns:1fr}}
footer{font:12px ui-monospace,Menlo,monospace;color:var(--graphite)}
</style></head><body><div class="wrap">
<header style="display:grid;gap:10px"><div class="eyebrow">Edit options · sketch preview</div><h1>${esc(spec.title ?? spec.slug)}</h1>${spec.note ? `<p>${esc(spec.note)}</p>` : ''}${spec.recommended ? `<p class="meta">Recommended: ${esc([].concat(spec.recommended).join(', '))}.</p>` : ''}
<p class="meta">Sketches show the idea, never the final look. ${voice ? `Voice lines are a draft text-to-speech voice (${esc(voice.name)}). ` : 'There is no draft voice in this page. '}"Now" is the cut as it is${voice ? ', with the same draft voice' : ''}. Seconds marked "estimate" come from the spec's estimate for that kind of shot.</p>${warnings.length ? `<p class="meta">${warnings.map((w) => `Warning: ${esc(w)}`).join('<br>')}</p>` : ''}</header>
<section class="box" aria-label="Pacing strip"><h2>Pacing strip</h2><div class="strip">${strip}</div>
<div class="legend">${legend}</div></section>
${sections}
<section class="box" id="rn" aria-label="Review notes"><h2>Review notes</h2>
<p class="meta">Pin a frame above, write the note, add it. Times are timeline times (a pin in an option counts from where the option starts). Send all notes as one batch.</p>
<ol id="nl" class="nl"></ol>
<form id="nf" autocomplete="off"><input id="nt" aria-label="Timeline time" placeholder="pin a frame, or type m:ss.s"><input id="nx" aria-label="Note" placeholder="What should change here?"><button type="submit">Add note</button></form>
<div class="nb"><button type="button" id="ncopy">Copy all as one batch</button><button type="button" id="nclear">Clear</button><span id="nmsg" class="meta"></span></div></section>
<footer>Made from cut list ${esc(stampShort)}. A new build of the cut makes this page stale.</footer>
</div><script>
document.querySelectorAll('.bm').forEach(function(bm){
  var starts=JSON.parse(bm.dataset.starts),panels=bm.querySelectorAll('.bp'),sub=bm.querySelector('.sub'),a=bm.querySelector('audio');
  function show(t){var k=0;for(var i=0;i<starts.length;i++)if(t>=starts[i])k=i;panels.forEach(function(p,i){p.hidden=i!==k});var v=panels[k]?panels[k].dataset.voice:'';sub.textContent=v;sub.hidden=!v}
  ['timeupdate','seeked','play','ended'].forEach(function(ev){a.addEventListener(ev,function(){show(a.currentTime)})});show(0)
})

(function(){
var list=[],nl=document.getElementById('nl'),nt=document.getElementById('nt'),nx=document.getElementById('nx'),msg=document.getElementById('nmsg'),KEY='yt-options-notes-'+location.pathname;
function fmt(s){var t=Math.round(s*10),m=Math.floor(t/600);return m+':'+((t-m*600)/10).toFixed(1).padStart(4,'0')}
function parse(v){var m=/^(?:(\\d+):)?(\\d+(?:\\.\\d+)?)$/.exec(String(v).trim());return m?(m[1]?Number(m[1])*60:0)+Number(m[2]):null}
function line(n,i){return (i+1)+'. '+fmt(n.at)+(n.opt?' ('+n.opt+(n.side==='new'?', new':', now')+')':'')+' '+n.text}
function draw(){nl.innerHTML='';list.forEach(function(n,i){var li=document.createElement('li');li.textContent=line(n,i).replace(/^\\d+\\. /,'');nl.appendChild(li)});try{localStorage.setItem(KEY,JSON.stringify(list))}catch(e){}}
try{list=JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){list=[]}draw();
var pinned={opt:null,side:null};
document.querySelectorAll('.pins').forEach(function(box){box.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;
 var sec=box.closest('section'),side=b.dataset.side,at;
 if(side==='now'){var v=sec.querySelector('video'),t=v.currentTime,segs=JSON.parse(box.dataset.now),h=segs[0];segs.forEach(function(x){if(t>=x.c-1e-6)h=x});at=h.tl+Math.min(Math.max(0,t-h.c),h.len)}
 else{var a=sec.querySelector('.bm audio');at=Number(box.dataset.new)+a.currentTime}
 pinned={opt:box.dataset.opt,side:side};nt.value=fmt(at);msg.textContent='Pinned '+fmt(at)+' ('+box.dataset.opt+', '+side+'). Write the note.';nx.focus()})});
document.getElementById('nf').addEventListener('submit',function(e){e.preventDefault();var at=parse(nt.value),text=nx.value.replace(/\\s+/g,' ').trim();
 if(at===null){msg.textContent='Time looks wrong: use m:ss.s';return}if(!text){msg.textContent='Write the note first';return}
 list.push({at:at,text:text,opt:pinned.opt,side:pinned.side});nx.value='';nt.value='';pinned={opt:null,side:null};msg.textContent='Added note '+list.length;draw()});
document.getElementById('nclear').addEventListener('click',function(){list=[];draw();msg.textContent='Cleared'});
document.getElementById('ncopy').addEventListener('click',function(){var txt=list.map(line).join('\\n');if(!txt){msg.textContent='No notes yet';return}
 function done(){msg.textContent='Copied '+list.length+' notes as one batch'}
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(done,function(){nx.value=txt;msg.textContent='Copy blocked: the batch is in the note box, select it'});
 else{nx.value=txt;msg.textContent='Select the text in the note box and copy it'}})
})();
</script></body></html>
`
}
