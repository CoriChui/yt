// Match the guide to clone word timings before any guide cache is consulted.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { guideCommand, guidePythonOf, runGuide } from './guide-run.mjs'
import { inlineWpm, matchedSpeed, median } from './guide-rate.mjs'
import { whisperTranscriber } from './free-transcribe.mjs'

export const CALIBRATION_TEXT = 'The gate opens and the first team moves across the field. One player stays behind to watch the road. The others stop beside the bridge and wait for the signal. A second team comes into view, but there is still time to change the plan. They turn back, take the longer path, and reach the tower before the next round begins.'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const save = (file, value) => {
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(`${file}.part`, file)
}

/** Clone apply writes voice-clone[.chain][.loud].words.json. Older reads use *-pvc.words.json.
 * A renamed clone can identify itself with its existing { clone: true } voice sidecar.
 */
export function cloneWordFiles(config) {
  const dir = path.join(config.paths.output, 'audio')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((file) => {
    if (!file.endsWith('.words.json')) return false
    if (/(?:-pvc|^voice-clone(?:\.[^.]+)*)\.words\.json$/.test(file)) return true
    try { return read(path.join(dir, `${file.split('.')[0]}.json`)).clone === true } catch { return false }
  }).sort().map((file) => {
    const bytes = fs.readFileSync(path.join(dir, file))
    return { file, hash: hash(bytes), bytes }
  })
}

/** Cached Liam rate at speed 1, measured with the same word-timing reader as clone takes.
 * run and transcribe are injectable so tests never load a voice model.
 */
export async function liamRate(ctx, { python = guidePythonOf(ctx.config), run = runGuide, transcribe = whisperTranscriber(ctx) } = {}) {
  const cache = path.join(ctx.config.paths.output, 'audio', 'guide-calibration')
  fs.mkdirSync(cache, { recursive: true })
  const key = hash(JSON.stringify([CALIBRATION_TEXT, 'am_liam', 1, python, ctx.config.audio]))
  const file = path.join(cache, `${key}.words.json`)
  if (fs.existsSync(file)) return inlineWpm(read(file))
  const list = path.join(cache, 'lines.json')
  save(list, { lines: [{ n: 1, slug: 'calibration', text: CALIBRATION_TEXT, slotStart: 0, slotEnd: 120 }] })
  await run(guideCommand({ guidePython: python, list, outDir: cache, voice: 'am_liam', speed: 1, fit: false }))
  const words = await transcribe(path.join(cache, 'draft-guide-calibration.wav'))
  const rate = inlineWpm(words)
  save(file, words)
  return rate
}

const cloneRate = (found) => median(found.map(({ file, bytes }) => {
  try { const value = JSON.parse(bytes); return inlineWpm(Array.isArray(value) ? value : value.words) }
  catch (e) { throw new Error(`${file}: ${e.message}`) }
}))

/** Write one value into the video's own video.json and the loaded config, never the expanded defaults. */
function writeLocal(ctx, keys, value) {
  const set = (obj) => {
    let at = obj
    for (const key of keys.slice(0, -1)) at = (at[key] ??= {})
    at[keys.at(-1)] = value
  }
  const file = path.join(ctx.root, 'video.json')
  const local = read(file)
  set(local)
  save(file, local)
  set(ctx.config)
}

const round3 = (x) => Math.round(x * 1000) / 1000

/** voice.pace.wpm set: the guide reads at that speed and never follows the clone. Clone takes are brought to the
 * same speed with the shape tempo (audio.shape.tempo), clamped to the range Praat keeps natural.
 */
async function matchPace(ctx, wpm, { write, force, log, guide }) {
  const liamWpm = await liamRate(ctx, guide)
  const match = { speed: matchedSpeed(wpm, liamWpm), wpm, liamWpm }
  const found = cloneWordFiles(ctx.config)
  if (!found.length) return match
  const cloneWpm = cloneRate(found)
  const shape = ctx.config.audio?.shape ?? {}
  const min = shape.tempoMin ?? 0.85
  const max = shape.tempoMax ?? 1.15
  const want = wpm / cloneWpm
  const tempo = round3(Math.max(min, Math.min(max, want)))
  const clamped = tempo !== round3(want)
  const changed = shape.tempo !== tempo
  if (write && changed) writeLocal(ctx, ['audio', 'shape', 'tempo'], tempo)
  if (force || (write && changed)) {
    log(`${cloneWpm.toFixed(1)} clone wpm against the fixed ${wpm} wpm: shape tempo ${tempo}${write && changed ? ' written to video.json (audio.shape.tempo)' : ''}`)
    if (clamped) log(`warning: the clone needs tempo ${round3(want)}, past the natural range ${min} to ${max}; re-read the takes ${want < 1 ? 'slower' : 'faster'}`)
  }
  return { ...match, cloneWpm, tempo, clamped }
}

/** With no takes yet, legacy fitting remains. Once takes exist, matching starts automatically.
 * With voice.pace.wpm set, the guide keeps that speed and the clone is brought to it instead (matchPace).
 * Write only the video's own config, never the expanded defaults or channel layer.
 */
export async function matchGuide(ctx, { write = true, force = false, now = () => new Date(), log = console.log, ...guide } = {}) {
  const wpm = ctx.config.voice?.pace?.wpm
  if (wpm != null) return matchPace(ctx, wpm, { write, force, log, guide })
  const found = cloneWordFiles(ctx.config)
  const takes = found.map(({ file, hash }) => ({ file, hash }))
  const old = ctx.config.voice?.guide?.matchClone
  if (!found.length) {
    if (force) throw new Error('no clone word timings found in the video audio folder; transcribe the clone reading first')
    return old ?? null
  }
  if (!force && old && JSON.stringify(old.takes) === JSON.stringify(takes)) return old
  const cloneWpm = cloneRate(found)
  const liamWpm = await liamRate(ctx, guide)
  const match = { speed: matchedSpeed(cloneWpm, liamWpm), cloneWpm, liamWpm, takes, at: now().toISOString() }
  if (write) writeLocal(ctx, ['voice', 'guide', 'matchClone'], match)
  return match
}

/** A match (clone or fixed pace) reads at its speed with no fitting; no match fits each line to its slot. */
export const guideTiming = (match) => ({ speed: match?.speed ?? 1, fit: !match })
