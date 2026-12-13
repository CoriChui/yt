// yt voice guide [cut.json] [--gap <seconds>] [--out <file.wav>]
// Every voice line of the cut read by the guide voice (Kokoro, am_liam unless voice.booth.guideVoice), placed on the
// timeline by lib/guide-place.mjs (its slot, never over the line before, gap 0.2 s) and mixed into one wav as long as the
// cut: <output>/audio/draft-guide-mix.wav, with draft-guide-mix.json next to it (every line: slot, start, end, late, over).
// It prints each line that starts late or runs past its slot. A draft voice: the name starts with draft-, so the draft
// voice check keeps it out of a final. For the whole cut as a video with this voice, run yt storyboard --draft with
// preview.voice.engine "guide" (it places the lines the same way).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { guideTts } from '../audio/lib/guide-tts.mjs'
import { wavSec } from '../audio/lib/tts.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'
import { fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs'
import { DEFAULT_GUIDE_VOICE, guideInstalled, guidePythonOf } from './lib/guide-run.mjs'
import { guideTiming, matchGuide } from './lib/guide-match.mjs'
import { guideSlots, mixArgs, placeLines, placementProblems } from './lib/guide-place.mjs'

const USAGE = 'usage: yt voice guide [cut.json] [--gap <seconds>] [--out <file.wav>] | yt voice guide match [--write]'

const fail = (msg, code = 1) => {
  console.error(`yt voice guide: ${msg}`)
  process.exit(code)
}

/**
 * Reads, places and mixes. ctx: { root, config, raw }. opts: gapSec, out, guide ({ python, run } for tests), ff (runs an
 * ffmpeg argument list, for tests). Returns { wav, report, placed, problems, totalSec }.
 */
export async function guideMix({ root, config, raw }, { gapSec = 0.2, out = null, guide = {}, ff = null } = {}) {
  const read = readCut(raw, { config })
  const totalSec = timelineStarts(read).at(-1).end
  const slots = guideSlots(raw, read)
  if (!slots.length) throw new Error('the cut has no voice lines')
  const python = guide.python !== undefined ? guide.python : guidePythonOf(config)
  if (!guideInstalled(python)) throw new Error(`the guide voice is not installed (${python ?? 'no path'}); yt doctor says how to install it`)
  const cache = join(config.paths.output, 'previews', '.cache')
  mkdirSync(cache, { recursive: true })
  const voice = config.preview?.voice?.guideVoice ?? config.voice?.booth?.guideVoice ?? DEFAULT_GUIDE_VOICE
  const match = await matchGuide({ root, config }, { ...guide, python })
  const files = await guideTts(slots.map((s) => ({ n: s.n, line: s.text, slot: s.slotEnd - s.slotStart })), {
    cache, python, voice, ...guideTiming(match), pronFile: resolve(root, expandHome(config.voice?.pronounce ?? 'pronounce.json')), ...(guide.run ? { run: guide.run } : {}), ...(ff ? { ff: async (a) => ff(a) } : {}),
  })
  const placed = placeLines(slots.map((s) => ({ ...s, file: files.get(s.n), sec: Math.round(wavSec(files.get(s.n)) * 1000) / 1000 })), { gapSec })
  const audio = join(config.paths.output, 'audio')
  mkdirSync(audio, { recursive: true })
  const wav = out ?? join(audio, 'draft-guide-mix.wav')
  const part = `${wav}.part.wav`
  const args = mixArgs(placed, part, { totalSec })
  if (ff) await ff(args)
  else {
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr ?? r.error?.message ?? '').trim().split('\n').slice(-3).join('\n')}`)
  }
  renameSync(part, wav)
  const problems = placementProblems(placed, fmtTimeline)
  const report = wav.replace(/\.wav$/i, '.json')
  writeFileSync(report, `${JSON.stringify({ wav, voice, ...guideTiming(match), gapSec, totalSec: Math.round(totalSec * 1000) / 1000, lines: placed }, null, 1)}\n`)
  return { wav, report, placed, problems, totalSec }
}

export async function runGuideMix(args) {
  if (args[0] === 'match') {
    if (args.length > 2 || (args[1] && args[1] !== '--write')) fail(USAGE, 2)
    const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
    if (!root) fail('run it in a video folder (no video.json found)')
    const { config } = loadConfigOrExit(root, 'yt voice')
    if (isRecording(config, root)) fail('OBS is recording: wait for it to stop')
    try {
      const said = []
      const match = await matchGuide({ root, config }, { write: args.includes('--write'), force: true, log: (l) => said.push(l) })
      if (match.wpm != null) {
        console.log(`yt voice guide match: fixed pace ${match.wpm} wpm / ${match.liamWpm.toFixed(1)} Liam wpm = guide speed ${match.speed.toFixed(4)} (voice.pace.wpm)`)
        for (const l of said) console.log(l)
        if (match.tempo == null) console.log('no clone word timings yet: the clone tempo is set once the clone reading is transcribed')
        else if (!args.includes('--write')) console.log('preview only; --write stores audio.shape.tempo in video.json')
        return
      }
      console.log(`yt voice guide match: ${match.cloneWpm.toFixed(1)} clone wpm / ${match.liamWpm.toFixed(1)} Liam wpm = speed ${match.speed.toFixed(4)} (${match.takes.length} takes)`)
      console.log(args.includes('--write') ? 'stored voice.guide.matchClone in video.json' : 'preview only; --write stores voice.guide.matchClone in video.json')
    } catch (e) { fail(e.message) }
    return
  }
  const flag = (name) => {
    const i = args.indexOf(name)
    if (i < 0) return null
    const v = args[i + 1]
    args.splice(i, 2)
    return v ?? ''
  }
  const gap = flag('--gap')
  const outArg = flag('--out')
  const gapSec = gap === null ? 0.2 : Number(gap)
  if (!Number.isFinite(gapSec) || gapSec < 0) fail('--gap needs seconds, 0 or more')
  if (outArg === '' || args.length > 1 || args.some((a) => a.startsWith('-'))) fail(USAGE, 2)
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  if (isRecording(config, root)) fail('OBS is recording: wait for it to stop')
  const file = resolve(args[0] ?? join(root, 'cut.json'))
  if (!existsSync(file)) fail(`no cut list at ${file}`)
  let raw
  try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { fail(`could not read ${file}: ${e.message}`) }
  let r
  try { r = await guideMix({ root, config, raw }, { gapSec, out: outArg ? resolve(expandHome(outArg)) : null }) } catch (e) { fail(e.message) }
  const over = r.placed.filter((l) => l.over > 0.0005).length
  const late = r.placed.filter((l) => l.late > 0.0005).length
  console.log(`yt voice guide: ${r.wav}`)
  console.log(`  ${r.placed.length} lines, ${fmtTimeline(r.totalSec)} long, gap ${gapSec} s; ${over} run past their slot, ${late} start late`)
  for (const p of r.problems) console.log(`  ${p}`)
  console.log(`  every line: ${r.report}`)
  if (over) console.log('  a line past its slot talks over the next beat: shorten it, or give its beat more time (yt voice pace, voiceSpan)')
}
