// One frame per beat for the storyboard. It never renders: footage beats take a frame from the source at
// the middle of their span, a push-in beat takes the middle of its focus render, a graphic uses its motion
// still or render, and a placeholder is a card with its text. A push-in or graphic with no render yet falls
// back to its source frame, marked, so the storyboard works on a half-built cut. A render is only shown as
// current when its key matches the one the motion tool would make now (tools/motion/lib/cache.mjs); an old
// push-in gives way to the source frame, an old graphic is shown marked "out of date".
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expandHome } from '../../core/lib/project.mjs'
import { focusDir, pickFocus } from '../../roughcut/focus.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { shotsByBeat } from '../../roughcut/lib/shot-beats.mjs'
import { profileFile, readKey } from '../../motion/lib/cache.mjs'
import { isStandin as standinShot } from '../../motion/lib/standin.mjs'
import { isImage } from '../../motion/lib/proxy.mjs'

const RENDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'motion', 'render.mjs')

/** The motion tool's current keys for a motion list ({ name: { draft, final, still: { draft, final } } }), or null. */
export function currentMotionKeys(motionFile) {
  const r = spawnSync(process.execPath, [RENDER, motionFile, '--keys'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) return null
  try {
    return JSON.parse(r.stdout.trim().split('\n').pop())
  } catch {
    return null
  }
}

/** Where the motion tool writes a list's renders: its `out` (relative to the list), else <video output>/motion. */
export function motionOut(motion, config) {
  const out = motion?.list?.out
  return out ? resolve(dirname(motion.file), expandHome(out)) : join(config.paths.output, 'motion')
}

/**
 * A graphic's render: a current one first (final still, final video, draft still, draft video), else the
 * newest that exists, marked. keys: the shot's current keys, or null when they could not be worked out.
 */
function pickMotion(dir, name, keys) {
  const cands = ['final', 'draft'].flatMap((profile) => [
    { file: profileFile(join(dir, `${name}.png`), profile), key: keys?.still?.[profile], still: true, profile },
    { file: profileFile(join(dir, `${name}.mp4`), profile), key: keys?.[profile], still: false, profile },
  ]).filter((c) => existsSync(c.file))
  const current = cands.find((c) => c.key && readKey(c.file) === c.key)
  if (current) return { ...current, stale: false }
  const newest = cands.sort((x, y) => statSync(y.file).mtimeMs - statSync(x.file).mtimeMs)[0]
  return newest ? { ...newest, stale: true } : null
}

/**
 * cut: the raw cut list. motion: { file, list } for the motion list (lib/shot-beats.mjs motionListFor), or
 * null. motionKeys: how the current render keys are found (the motion tool's --keys). Returns per beat
 * { beat, kind: 'footage' | 'focus' | 'motion' | 'placeholder' | 'missing', file?, source?, t?, card?, note?,
 * status: 'card' | 'standin' | 'final', why, error? }.
 */
export function planFrames(cut, { config, motion = null, motionKeys = currentMotionKeys }) {
  if (!Array.isArray(cut.beats) || !cut.beats.length) throw new Error('the cut list has no beats')
  const read = readCut(cut, { config })
  const outDir = motionOut(motion, config)
  const shotFor = shotsByBeat(Array.isArray(motion?.list?.shots) ? motion.list.shots : [], cut.beats, cut.media)
  let keys
  const keysOf = () => {
    if (keys === undefined) keys = motion?.file ? motionKeys(motion.file) : null
    return keys
  }
  const plan = read.beats.map((b, i) => {
    const raw = cut.beats[i]
    const n = i + 1
    const shot = shotFor.get(n)
    const isStandin = standinShot(shot)
    // a placeholder with no shot is a card; with a shot it shows the shot's render once there is one
    if (b.kind === 'placeholder' && !shot) {
      return { beat: n, kind: 'placeholder', card: raw.note || raw.label || 'placeholder', status: 'card', why: 'a placeholder, nothing drawn or filmed yet' }
    }
    const source = b.kind === 'placeholder' ? null : read.media[b.src]
    const footage = (note, why) => {
      if (!source || !existsSync(source)) {
        const gone = `${source ? basename(source) : `media ${b.src}`} is missing`
        return { beat: n, kind: 'missing', note: gone, status: 'card', why: gone, error: true }
      }
      const t = b.inSec + b.durSec / 2
      return { beat: n, kind: 'footage', source, t, ...(note ? { note } : {}), status: why ? 'standin' : 'final', why: why ?? 'real footage' }
    }
    const mid = b.durSec / (b.speed ?? 1) / 2
    if (shot || raw.type === 'graphic') {
      const all = shot ? keysOf() : null
      const pick = shot && pickMotion(outDir, shot.name, all?.[shot.name] ?? null)
      if (pick) {
        const refused = all?.[shot.name]?.refused
        const note = !pick.stale ? null : refused ? `the render checks refuse this shot (${refused}), so the render may be out of date` : all ? 'graphic render is out of date' : 'could not check the graphic render is current: it may be out of date'
        const at = pick.still ? { file: pick.file } : { source: pick.file, t: mid }
        const wired = b.kind === 'placeholder' ? 'real render, not wired into the cut yet' : 'a current render of the real scene'
        let st
        if (pick.stale) st = { status: 'standin', why: `${note}, so it stands in` }
        else if (isStandin) st = { status: 'standin', why: `${wired}; a drawn stand-in, not the real scene` }
        else st = { status: 'final', why: pick.profile === 'draft' ? `${wired}, draft size` : wired }
        return { beat: n, kind: 'motion', ...at, ...(note ? { note } : {}), ...st }
      }
      if (b.kind === 'placeholder') return { beat: n, kind: 'placeholder', card: raw.note || raw.label || 'placeholder', status: 'card', why: 'shot not rendered yet' }
      return footage('no render yet: the source frame stands in', 'no render yet, the source frame stands in')
    }
    if (raw.fx) {
      const pick = pickFocus(focusDir(config), b)
      if (pick?.file && existsSync(pick.file)) {
        if (!pick.stale) return { beat: n, kind: 'focus', source: pick.file, t: mid, status: 'final', why: 'a current push-in render' }
        return footage('push-in render is out of date: the source frame stands in', 'push-in render is out of date, the source frame stands in')
      }
      return footage('no push-in render yet: the source frame stands in', 'no push-in render yet, the source frame stands in')
    }
    return footage()
  })
  // a beat whose own shot is marked as not the real one yet (standin: why), whatever it is made of
  return plan.map((p, i) => (cut.beats[i].standin && p.status === 'final' ? { ...p, status: 'standin', why: `not the real shot yet: ${cut.beats[i].standin}` } : p))
}

const stamp = (source) => {
  const st = statSync(source)
  return [source, st.size, st.mtimeMs]
}
const keyOf = (source, t, width) => crypto.createHash('sha1').update(JSON.stringify([...stamp(source), t, width])).digest('hex').slice(0, 16)

const STILL = /\.(png|jpe?g|webp|tiff?|bmp)$/i

// source durations, by path, size and mtime: one ffprobe per file per run
const durations = new Map()
function durationOf(source, run) {
  const k = JSON.stringify(stamp(source))
  if (!durations.has(k)) {
    const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', source])
    const d = Number(String(r.stdout ?? '').trim())
    durations.set(k, r.status === 0 && d > 0 ? d : null)
  }
  return durations.get(k)
}

/**
 * Takes the frames the plan needs into dir (JPG, cached by source path, size, mtime, time and width). Returns
 * the plan entries with `image`: a file path, or null for a card or a missing source. A time past the end of
 * the source is pulled back to its last frames, and the tile says so.
 */
export function extractFrames(plan, { dir, width = 640, run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }) }) {
  mkdirSync(dir, { recursive: true })
  return plan.map((p) => {
    if (p.file) return { ...p, image: p.file }
    if (!p.source) return { ...p, image: null }
    // a picture (a plate, a PNG still) has no time: its one frame, scaled, whatever the beat's in and dur say
    if (isImage(p.source)) {
      const out = join(dir, `${keyOf(p.source, 0, width)}.jpg`)
      if (!existsSync(out)) {
        const r = run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'image2', '-pattern_type', 'none', '-i', p.source, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', '-update', '1', out])
        if (r.status !== 0 || !existsSync(out)) return { ...p, image: null, note: `${p.note ? `${p.note}; ` : ''}could not read the picture ${basename(p.source)}` }
      }
      return { ...p, image: out }
    }
    let { t, note } = p
    // a still image is one frame: a seek past it gives nothing, so take it whole
    const still = STILL.test(p.source)
    if (still) t = 0
    const len = still ? null : durationOf(p.source, run)
    if (len !== null && t > len - 0.1) {
      t = Math.max(0, len - 0.1)
      note = `${note ? `${note}; ` : ''}the beat runs past the end of its source`
    }
    const out = join(dir, `${keyOf(p.source, t, width)}.jpg`)
    if (!existsSync(out)) {
      const r = run('ffmpeg', ['-v', 'error', '-y', ...(still ? [] : ['-ss', String(t)]), '-i', p.source, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', '-update', '1', out])
      if (r.status !== 0 || !existsSync(out)) return { ...p, t, image: null, note: `${note ? `${note}; ` : ''}could not take a frame at ${t.toFixed(1)} s` }
    }
    return { ...p, t, image: out, ...(note ? { note } : {}) }
  })
}
