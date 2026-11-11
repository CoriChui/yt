// yt cut beat [cut.json] --beats 6,24 [--stills]
// The fix-and-check loop for a few beats: no timeline, no preview, no Resolve. Footage beats with effects are planned and rendered by
// focus; a designed beat (type "graphic") is the motion shot that names it in motion.json, rendered by tools/motion/render.mjs. In order:
//   1. plan the beats (writes their layout data) and run QA on them from that data (exact, milliseconds); stop here when it fails
//   2. with --stills: render 3 stills of each (start, middle, end), say where they are, and stop
//   3. render the beats as drafts (renders whose inputs did not change are kept)
//   4. write a contact sheet PNG: each beat's start, middle and end, and its underline drawing frame by frame
// The full build is for a batch of fixes that already passed this. The sheet and the stills carry the stamp of the cut list they came from.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expandHome } from '../core/lib/project.mjs'
import { logRun, timingsFile } from '../core/lib/timings.mjs'
import { profileFile } from '../motion/lib/cache.mjs'
import { focus, focusDir, pickFocus } from './focus.mjs'
import { readCut } from './lib/cut.mjs'
import { runPooled } from './lib/ffpool.mjs'
import { motionListFor, shotsByBeat } from './lib/shot-beats.mjs'
import { cutStampOf, writeStamp } from './lib/stamp.mjs'
import { runQa } from './qa.mjs'

const RENDER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'motion', 'render.mjs')
// seconds an underline takes to draw, and the stills the --stills step takes (seconds into the shot)
const DRAW_SEC = 0.45
const STILL_AT = '0.4,2,4'

/** Where a video's contact sheets go: <output>/qa/beats. */
export const sheetDir = (config) => path.join(config.paths.output, 'qa', 'beats')

/** The sheet of these beats of a cut list: <output>/qa/beats/<cut>-<beats>.png. */
export const sheetFile = (config, cutFile, beats) => path.join(sheetDir(config), `${path.basename(cutFile, '.json')}-${beats.join('_')}.png`)

/** "6,24" as [6, 24]: sorted, no repeats, each one a beat of the cut (count beats). */
export function parseBeats(text, count) {
  const parts = String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!parts.length) throw new Error('--beats needs beat numbers, like --beats 6,24')
  const out = new Set()
  for (const p of parts) {
    const n = Number(p)
    if (!Number.isInteger(n) || n < 1) throw new Error(`"${p}" is not a beat number (beats count from 1)`)
    if (n > count) throw new Error(`beat ${n} is not in the cut list, which has ${count} beats`)
    out.add(n)
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * The designed beats among `only` and the motion shots behind them: [{ n, name, file, fx }], file being the shot's draft render.
 * A beat is designed when the cut list gives it type "graphic" and a motion shot names it (by number or label). With fx (a pop card
 * over the card), focus renders the beat over that draft, so the draft goes first and the sheet shows the focus render.
 */
export function designedBeats({ raw, file, root, config }, only) {
  const found = motionListFor(file, root)
  if (!found) return []
  const list = found.list
  const out = list.out ? path.resolve(path.dirname(found.file), expandHome(list.out)) : path.join(config.paths.output, 'motion')
  const byBeat = shotsByBeat(list.shots ?? [], raw.beats ?? [])
  return only
    .filter((n) => raw.beats[n - 1]?.type === 'graphic' && byBeat.has(n))
    .map((n) => ({ n, name: byBeat.get(n).name, file: profileFile(path.join(out, `${byBeat.get(n).name}.mp4`), 'draft'), fx: !!raw.beats[n - 1].fx }))
}

/** The moments (seconds into a beat's render) a contact sheet shows: start, middle, end, and the underline's draw in four steps. */
export function sheetTimes(seconds, props = null) {
  const t = [0.05, seconds / 2, Math.max(0.05, seconds - 0.05)]
  // the underline draws from kindAt, else (as the Focus scene does) from when the spotlight or the camera move starts
  const from = props?.kindAt ?? (props?.spotAt > 0 ? props.spotAt : props?.camAt !== undefined ? props.camAt + (props.camDur ?? 0.7) * 0.6 : 0.3)
  const draws = props?.kind ? [0, 1, 2, 3].map((k) => from + (DRAW_SEC * k) / 3) : []
  return { frames: [...t, ...draws.map((x) => Math.min(seconds - 0.02, Math.max(0, x)))].map((x) => +x.toFixed(3)), drawFrom: draws.length ? t.length : -1 }
}

/** Sheet moments as times in the recording, for a footage beat read straight from its source. */
export const sourceTimes = (times, { inSec, speed = 1 }) => times.map((t) => +(inSec + t * speed).toFixed(3))

const timed = async (stages, name, fn) => {
  const t = Date.now()
  try {
    return await fn()
  } finally {
    stages[name] = +(((stages[name] ?? 0) * 1000 + Date.now() - t) / 1000).toFixed(2)
  }
}

/** Runs render.mjs on a motion list for these shots; extra: more render.mjs flags. */
function renderMotion(listFile, names, extra = []) {
  if (!names.length) return
  const r = spawnSync('node', [RENDER, listFile, '--only', names.join(','), ...extra], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`motion render failed for ${names.join(', ')}`)
}

/** Stamps the stills a step wrote (every png in these folders newer than `since`). */
function stampStills(dirs, since, stamp, cutFile) {
  for (const dir of new Set(dirs)) {
    if (!fs.existsSync(dir)) continue
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f)
      if (f.endsWith('.png') && fs.statSync(p).mtimeMs >= since) writeStamp(p, stamp, { cut: cutFile })
    }
  }
}

export async function beatLoop(ctx, opts = {}) {
  const at = new Date().toISOString()
  const t0 = Date.now()
  const stages = {}
  let result = { ok: false, stage: 'error' }
  try {
    result = await beatLoopStages(ctx, opts, stages)
    return result
  } finally {
    logRun('beat', { at, cut: path.basename(ctx.file, '.json'), beats: opts.beats, ok: result.ok, stage: result.stage, total: +((Date.now() - t0) / 1000).toFixed(1), stages }, timingsFile(ctx.config))
  }
}

async function beatLoopStages(ctx, { beats: only, stills = false, log = console.log }, stages) {
  const { config, file, raw, root } = ctx
  const designed = designedBeats(ctx, only)
  const motionList = designed.length ? motionListFor(file, root).file : null
  const designedNames = (list) => list.map((d) => d.name)
  // 1. plan + exact QA. A designed beat with fx is planned on its motion render (the clip is cut from it), so that render goes first.
  await timed(stages, 'plan', async () => {
    renderMotion(motionList, designedNames(designed.filter((d) => d.fx)))
    await focus(ctx, { only, plan: true })
  })
  const ok = await timed(stages, 'qa', () => runQa(ctx, { beats: only, layoutOnly: true, gate: true }))
  if (!ok) {
    log(`yt cut beat: QA failed on the layout data of beats ${only.join(', ')}; nothing was rendered`)
    return { ok: false, stage: 'qa' }
  }
  const stamp = cutStampOf({ raw, file, root })
  const motionDirs = designed.map((d) => path.dirname(d.file))
  // 2. stills first, when asked for
  if (stills) {
    const since = Date.now() - 1000
    await timed(stages, 'stills', async () => {
      renderMotion(motionList, designedNames(designed.filter((d) => !d.fx)), ['--still', '--at', STILL_AT])
      await focus(ctx, { only, still: true, stillAt: STILL_AT })
    })
    stampStills([focusDir(config), ...motionDirs], since, stamp, file)
    log(`yt cut beat: stills for beats ${only.join(', ')} are in ${[focusDir(config), ...new Set(motionDirs)].join(' and ')} (name@seconds.draft.png); look at them, then run again without --stills`)
    return { ok: true, stage: 'stills' }
  }
  // 3. drafts
  await timed(stages, 'video', async () => {
    renderMotion(motionList, designedNames(designed.filter((d) => !d.fx))) // the ones with fx were rendered before planning
    await focus(ctx, { only })
  })
  // 4. contact sheet
  const t1 = Date.now()
  const sheet = await contactSheet(ctx, only, designed, stamp, log)
  stages.sheet = +((Date.now() - t1) / 1000).toFixed(2)
  return { ok: true, stage: 'video', sheet }
}

/** Where each beat's picture comes from: a motion draft, a focus render, or (a beat with no effects) its recording. Null when there is none. */
function pictureOf(ctx, cut, n, designed, shots, log) {
  const b = cut.beats[n - 1]
  const d = designed.find((x) => x.n === n && !x.fx) // with fx, the picture is the focus render over the card
  if (d) return fs.existsSync(d.file) ? { file: d.file, props: null, seconds: b.durSec / (b.speed ?? 1) } : null
  if (b.kind !== 'clip') return null
  const seconds = b.durSec / (b.speed ?? 1)
  if (b.fx) {
    const pick = pickFocus(focusDir(ctx.config), b)
    if (!pick) return null
    if (pick.stale) {
      log(`yt cut beat: beat ${n} has a focus render that is not current (${path.basename(pick.file)}); left out of the sheet, run yt cut focus --only ${n}`)
      return null
    }
    const props = shots.find((s) => s.name === path.basename(pick.file).replace(/\.(draft|final)\.mp4$/, '').replace(/\.mp4$/, ''))?.props ?? null
    return { file: pick.file, props, seconds }
  }
  const src = cut.media[b.src]
  return src && fs.existsSync(src) ? { file: src, props: null, seconds, source: { inSec: b.inSec, speed: b.speed ?? 1 } } : null
}

/** Writes the sheet for these beats and returns its path, or null when no beat had a picture. An old sheet is removed first. */
async function contactSheet(ctx, only, designed, stamp, log) {
  const { config, file, raw } = ctx
  const cut = readCut(raw, { config })
  const sheet = sheetFile(config, file, only)
  fs.mkdirSync(sheetDir(config), { recursive: true })
  fs.rmSync(sheet, { force: true })
  fs.rmSync(`${sheet}.cut-stamp.json`, { force: true }) // an old sheet must never pass for this run's
  const shotsFile = path.join(focusDir(config), 'shots.json')
  const shots = fs.existsSync(shotsFile) ? JSON.parse(fs.readFileSync(shotsFile, 'utf8')).shots ?? [] : []
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-beatsheet-'))
  try {
    const strips = []
    for (const n of only) {
      const pick = pictureOf(ctx, cut, n, designed, shots, log)
      if (!pick) continue
      const times = sheetTimes(pick.seconds, pick.props).frames
      const at = pick.source ? sourceTimes(times, pick.source) : times
      const frames = await Promise.all(at.map(async (t, k) => {
        const f = path.join(tmp, `${n}-${k}.png`)
        await runPooled('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', pick.file, '-frames:v', '1', '-vf', 'scale=480:-1', f])
        return f
      }))
      const strip = path.join(tmp, `strip-${n}.png`)
      const present = frames.filter((f) => fs.existsSync(f))
      if (present.length !== frames.length) {
        log(`yt cut beat: beat ${n}: ${frames.length - present.length} of ${frames.length} frames could not be read from ${pick.file}`)
        continue
      }
      await runPooled('ffmpeg', ['-v', 'error', '-y', '-start_number', '0', '-i', path.join(tmp, `${n}-%d.png`), '-vf', `tile=4x${Math.ceil(frames.length / 4)}`, '-frames:v', '1', strip])
      if (fs.existsSync(strip)) strips.push(strip)
    }
    if (strips.length === 1) fs.copyFileSync(strips[0], sheet) // vstack needs two inputs or more
    else if (strips.length) await runPooled('ffmpeg', ['-v', 'error', '-y', ...strips.flatMap((s) => ['-i', s]), '-filter_complex', `${strips.map((_, k) => `[${k}:v]`).join('')}vstack=inputs=${strips.length}`, '-frames:v', '1', sheet])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  if (!fs.existsSync(sheet)) {
    log(`yt cut beat: no contact sheet (no picture found for beats ${only.join(', ')})`)
    return null
  }
  writeStamp(sheet, stamp, { cut: file })
  log(`yt cut beat: contact sheet ${sheet}`)
  return sheet
}
