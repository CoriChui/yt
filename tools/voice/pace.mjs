// yt voice pace [cut.json] [--booth] [--shots voice-shots.json] [--estimate] [--write]
// Beat lengths from the guide voice, before the owner's own: a copy of the cut to record against, with room to talk
// (--booth, voice.booth.room); pauses by kind (voice.pauses); shots cut to the phrase (--shots). It writes a proposal next to the
// other audio files; cut.json changes only with --write. See docs/how-to/pace-a-cut-before-the-voice.md.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { expandHome } from '../core/lib/project.mjs'
import { guideTiming, matchGuide } from './lib/guide-match.mjs'
import { guideCommand, guideInstalled, guidePythonOf, runGuide } from './lib/guide-run.mjs'
import { pacePlan, roomProblem } from './lib/pace.mjs'
import { shortRefusal } from './lib/short-guard.mjs'

const USAGE = 'usage: yt voice pace [cut.json] [--booth] [--shots <voice-shots.json>] [--estimate] [--write]'

/** Seconds of each line read by the guide voice at its own speed: Map line -> seconds. Readings are kept and made once. */
export async function guideSeconds({ root, config, raw, log, run = runGuide, guide = {} }) {
  const python = guidePythonOf(config)
  if (!guideInstalled(python)) {
    log('the guide voice is not installed (yt doctor says how): line lengths are estimated from their words')
    return new Map()
  }
  if (isRecording(config, root)) {
    log('OBS is recording, so the guide voice waits: line lengths are estimated from their words')
    return new Map()
  }
  const match = await matchGuide({ root, config }, { ...guide, python, run })
  const dir = join(config.paths.output, 'audio', 'pace-guides')
  mkdirSync(dir, { recursive: true })
  const slug = (t) => `l${createHash('sha1').update(t).digest('hex').slice(0, 10)}`
  const texts = [...new Set(raw.beats.map((b) => String(b.voice ?? '').trim()).filter(Boolean))]
  // a slot of two minutes: the guide is never sped up to fit
  writeFileSync(join(dir, 'lines.json'), JSON.stringify({ lines: texts.map((text, n) => ({ n, slug: slug(text), text, slotStart: 0, slotEnd: 120 })) }))
  const pron = resolve(root, expandHome(config.voice?.pronounce ?? 'pronounce.json'))
  await run(guideCommand({ guidePython: python, list: join(dir, 'lines.json'), outDir: dir, pronFile: existsSync(pron) ? pron : null, voice: config.voice?.booth?.guideVoice, ...guideTiming(match) }))
  const index = JSON.parse(readFileSync(join(dir, 'guides.json'), 'utf8'))
  return new Map(texts.filter((t) => index[slug(t)]).map((t) => [t, index[slug(t)].dur]))
}

function sourceLengths(raw, root) {
  const out = {}
  for (const [key, file] of Object.entries(raw.media ?? {})) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', resolve(root, expandHome(String(file)))], { encoding: 'utf8' })
    const sec = Number(String(r.stdout ?? '').trim())
    if (!r.error && r.status === 0 && sec > 0) out[key] = sec
  }
  return out
}

export async function runPace(args, { fail, project }) {
  const pos = []
  const opt = {}
  for (let i = 0; i < args.length; i++) {
    if (['--booth', '--estimate', '--write'].includes(args[i])) opt[args[i].slice(2)] = true
    else if (args[i] === '--shots' && args[i + 1]) opt.shots = args[++i]
    else if (args[i].startsWith('--')) fail(USAGE)
    else pos.push(args[i])
  }
  if (pos.length > 1 || (opt.booth && opt.write)) fail(pos.length > 1 ? USAGE : '--booth makes a copy to record against; it never changes the cut')
  const { root, config } = project()
  if (isFree(config)) fail('pace is for lines mode; in free mode the picture follows the take (yt voice free retime)')
  const file = resolve(root, expandHome(pos[0] ?? 'cut.json'))
  const short = shortRefusal(file, root, 'pace')
  if (short) fail(short)
  if (!existsSync(file)) fail(`no cut list at ${file}`)
  if (opt.booth && roomProblem(config.voice?.booth?.room)) fail(roomProblem(config.voice?.booth?.room))
  if (!opt.booth && !opt.shots && !config.voice?.pauses) fail('nothing to do: set voice.pauses in video.json, or pass --shots or --booth')
  if (opt.write && config.voice?.file) fail('the cut is timed to a recording (voice.file): yt audio retime keeps its lengths')
  const json = (f) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'))
    } catch (e) {
      return fail(`could not read ${f}: ${e.message}`)
    }
  }
  const raw = json(file)
  const shots = opt.shots ? json(resolve(root, expandHome(opt.shots))) : null
  let plan
  try {
    const heard = opt.estimate ? new Map() : await guideSeconds({ root, config, raw, log: (l) => console.log(l) })
    plan = pacePlan(raw, { config, booth: !!opt.booth, shots, sourceLen: sourceLengths(raw, root), guide: (_, t) => heard.get(String(t).trim()) ?? null })
  } catch (e) {
    fail(e.message)
  }
  for (const b of plan.beats) console.log(`${b.sec.toFixed(1).padStart(6)} s  ${b.label}: line ${b.guide.toFixed(1)} s${b.guessed ? ' (estimated)' : ''}, ${opt.booth ? 'room' : b.kind}${plan.split.includes(b.label) ? ', cut by phrase' : ''}${b.held ? `, the recording is ${b.held} frames short: the last one holds` : ''}`)
  const total = plan.beats.reduce((a, b) => a + b.sec, 0)
  console.log(`${plan.beats.length} lines, ${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}${plan.dropped.length ? `, ${plan.dropped.length} silent beats left out` : ''}`)
  if (plan.cuesLeft) console.log('warning: music and effect cues were not moved over the new shots; check them')
  const save = (f, data) => {
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(`${f}.part`, `${JSON.stringify(data, null, 2)}\n`)
    renameSync(`${f}.part`, f)
  }
  if (opt.write) {
    save(file, plan.cut)
    return console.log(`wrote ${file}: the approval of the storyboard no longer matches it`)
  }
  const out = join(config.paths.output, 'audio', opt.booth ? 'booth-cut.json' : 'pace-cut.json')
  save(out, plan.cut)
  console.log(`wrote ${out}`)
  console.log(opt.booth ? `next: yt cut preview ${out} --no-voice, then yt voice booth ${out}` : 'nothing in cut.json changed (--write changes it)')
}
