#!/usr/bin/env node
// node tools/roughcut/shorts-look.mjs --spec <file> [--out <dir>]
//
// The Shorts look sheet: the owner's one page to approve the vertical look before any Short is built. From real recordings
// (named in a spec file kept outside the repo) it builds a portrait list in the sheet's own folder (not a Short, so no from
// checks): a follow crop, a fixed crop, a stack, a Card and Lines, each with a caption chunk. Through yt cut focus, yt motion
// render and the Short caption overlay it writes, under --out (default ~/Movies/yt/_stage-sheet/shorts-look/):
//   video/       video.json, look.json, motion.json (the build output goes to build/)
//   stills/      one 1080x1920 still per shot with its caption chunk
//   look-clip.mp4, sheet.png (the stills at 540x960 side by side)
//   phone/ladder.png (one real line of text at 24 to 56 px OCR height), phone/look-clip.mp4
//   notes.txt    the config values used and the sources by file name
// The caption words are one real sentence of the long video's voiceover, timed evenly, since no Short reading exists yet.
// Every ffmpeg call runs with the shared thread cap (FF_THREADS); the script refuses to start while OBS records.
//
// The spec (JSON):
// { "follow": { "file", "in", "dur", "target" },
//   "crop": { "file", "in", "dur", "crop": [x, y, w, h], "sharp" },
//   "stack": { "top": { "file", "in", "crop" | "target", "sharp" }, "bottom": { "file", "in", "target" | "crop" }, "dur", "apart" },
//   "card": "<2 or 3 real words>", "lines": ["<word>", ...], "caption": "<one real sentence>", "emphasis": "<a word of it>",
//   "ladder": { "file", "at", "match" } }
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { chunkWords } from '../audio/lib/chunks.mjs'
import { expandHome, loadConfig } from '../core/lib/project.mjs'
import { shortCaptionOverlay } from './lib/captions.mjs'
import { ocrBoxes } from './lib/ocr.mjs'
import { FF_THREADS } from '../core/lib/ffthreads.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const YT = path.join(here, '..', 'yt', 'yt.mjs')
const FONT = path.join(here, '..', 'motion', 'hf', '_shared', 'fonts', 'MartianMono-VF.ttf')

/** The OCR line heights of the phone ladder, top to bottom (px on the 1080x1920 frame). */
export const LADDER = [24, 30, 36, 42, 48, 56]
/** How much a line whose OCR box is boxH px tall is scaled to stand `target` px tall. */
export const ladderScale = (boxH, target) => target / boxH

export const RULING_21 = 'The look sheet is built from a portrait list in its own folder (not a Short, so no from checks), over real recordings of the NES video read in place. Its caption words are one real sentence of that video\'s voiceover, timed evenly, since no Short reading exists yet. The sheet is for the owner\'s eyes only.'

const fail = (m) => { throw new Error(`shorts-look: ${m}`) }
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isRect = (r) => Array.isArray(r) && r.length === 4 && r.every((v) => Number.isInteger(v) && v >= 0)

/** The spec checked, with every file path expanded. Throws one plain sentence a problem. */
export function readSpec(spec) {
  const s = structuredClone(spec ?? {})
  const file = (o, where) => {
    if (typeof o?.file !== 'string' || !o.file) fail(`${where}.file is the recording`)
    o.file = path.resolve(expandHome(o.file))
  }
  file(s.follow, 'follow')
  if (!isNum(s.follow.in) || !isNum(s.follow.dur) || typeof s.follow.target !== 'string') fail('follow needs in, dur and target')
  file(s.crop, 'crop')
  if (!isNum(s.crop.in) || !isNum(s.crop.dur) || !isRect(s.crop.crop)) fail('crop needs in, dur and crop [x, y, w, h]')
  file(s.stack?.top, 'stack.top')
  file(s.stack?.bottom, 'stack.bottom')
  if (!isNum(s.stack.dur)) fail('stack needs dur')
  for (const k of ['top', 'bottom']) {
    const p = s.stack[k]
    if (!isNum(p.in) || !(isRect(p.crop) || typeof p.target === 'string')) fail(`stack.${k} needs in and a crop or a target`)
  }
  const words = (t) => String(t ?? '').split(/\s+/).filter(Boolean)
  const cardWords = words(s.card).length
  if (cardWords < 1 || cardWords > 3) fail('card is 1 to 3 real words')
  if (!Array.isArray(s.lines) || !s.lines.length || s.lines.reduce((a, l) => a + words(l).length, 0) > 3) fail('lines are 1 to 3 words over all lines')
  if (!words(s.caption).length) fail('caption is one real sentence of the voiceover')
  if (s.emphasis !== undefined && !words(s.caption).some((w) => norm(w) === norm(s.emphasis))) fail(`emphasis "${s.emphasis}" is not a word of the caption`)
  file(s.ladder, 'ladder')
  if (!isNum(s.ladder.at)) fail('ladder.at is seconds into the recording')
  return s
}

const norm = (w) => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
const panel = (p) => ({ ...(p.crop ? { crop: p.crop } : { follow: { target: p.target } }) })

/** The sheet's video.json, portrait cut list and motion list (objects) for a read spec, with the build under out/build. */
export function lookFiles(spec, out) {
  const media = { F: spec.follow.file, G: spec.crop.file, T: spec.stack.top.file, B: spec.stack.bottom.file }
  const screens = {}
  if (spec.crop.sharp) screens.G = { sharp: true }
  if (spec.stack.top.sharp) screens.T = { sharp: true }
  const top = spec.stack.top
  const bottom = spec.stack.bottom
  const cut = {
    name: 'Shorts look sheet', fps: 30, width: 1080, height: 1920, media,
    ...(Object.keys(screens).length ? { screens } : {}),
    beats: [
      { scene: 'L1', label: 'Follow', src: 'F', in: spec.follow.in, dur: spec.follow.dur, frame: { mode: 'follow' }, fx: { target: spec.follow.target } },
      { scene: 'L2', label: 'Crop', src: 'G', in: spec.crop.in, dur: spec.crop.dur, frame: { mode: 'crop', crop: spec.crop.crop } },
      {
        scene: 'L3', label: 'Stack', src: 'T', in: top.in, dur: spec.stack.dur,
        frame: { mode: 'stack', top: panel(top), bottom: { src: 'B', in: bottom.in, ...panel(bottom) }, ...(spec.stack.apart ? { apart: spec.stack.apart } : {}) },
        ...(top.target ? { fx: { target: top.target } } : {}),
      },
      { scene: 'L4', label: 'Card', placeholder: 2 },
      { scene: 'L5', label: 'Lines', placeholder: 2 },
    ],
  }
  const motion = {
    out: path.join(out, 'build', 'motion'), cut: 'look.json',
    shots: [
      { name: 'look-card', composition: 'Card', engine: 'hyperframes', beat: 4, props: { lines: [{ text: spec.card }] } },
      { name: 'look-lines', composition: 'Lines', engine: 'hyperframes', beat: 5, props: { lines: spec.lines.map((text) => ({ text })) } },
    ],
  }
  const video = { slug: 'shorts-look', title: 'Shorts look sheet', pitch: { id: 'shortslook' }, paths: { output: path.join(out, 'build') }, timeline: { fps: 30, width: 1080, height: 1920 } }
  return { video, cut, motion }
}

/**
 * The sheet's caption cues: the sentence's words timed evenly over the footage beats (none over the Card and Lines, Ruling 8),
 * chunked as a Short's are, with the emphasis word as the accent.
 */
export function sheetCues(sentence, footageSec, look, emphasis = null) {
  const words = sentence.split(/\s+/).filter(Boolean)
  const per = footageSec / words.length
  const timed = words.map((word, i) => ({ word, start: +(i * per).toFixed(3), end: +((i + 0.85) * per).toFixed(3) }))
  let used = false
  return chunkWords(timed, look).map((c) => ({
    start: c.start, end: c.end,
    words: c.words.map((text) => {
      const accent = !used && emphasis !== null && norm(text) === norm(emphasis)
      if (accent) used = true
      return { text, accent }
    }),
  }))
}

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts })
  if (r.status !== 0) fail(`${path.basename(cmd)} ${args.slice(0, 3).join(' ')} failed: ${(r.stderr || r.stdout || r.error?.message || '').trim().split('\n').slice(-4).join('\n')}`)
  return r.stdout
}
const ff = (args) => run('ffmpeg', ['-v', 'error', '-y', '-threads', String(FF_THREADS), ...args])
const drawPath = (p) => p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")

// the phone ladder: one real line of text from a frame, scaled to each OCR height, on the stage colour
async function ladder(spec, out, work, config) {
  const frame = path.join(work, 'ladder-frame.png')
  ff(['-ss', String(spec.ladder.at), '-i', spec.ladder.file, '-frames:v', '1', frame])
  const [fw, fh] = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', frame]).trim().split(',').map(Number)
  const lines = (await ocrBoxes([frame], { cacheDir: config.paths.cacheDir })).get(frame) ?? []
  const pick = lines.filter((l) => l.box && (spec.ladder.match ? l.text.includes(spec.ladder.match) : true)).sort((a, b) => b.text.length - a.text.length)[0]
  if (!pick) fail(`no line${spec.ladder.match ? ` with "${spec.ladder.match}"` : ''} found in ${path.basename(spec.ladder.file)} at ${spec.ladder.at} s`)
  const [bx, by, bw, bh] = pick.box
  const h = bh * fh
  const crop = { x: Math.max(0, Math.round(bx * fw - 0.4 * h)), y: Math.max(0, Math.round(by * fh - 0.3 * h)), w: Math.round(bw * fw + 0.8 * h), h: Math.round(1.6 * h) }
  const bg = config.look.motion.hf.colors.bg
  const muted = config.look.motion.hf.colors.muted
  const parts = []
  let y = 220
  LADDER.forEach((target, i) => {
    const k = ladderScale(h, target)
    const w = Math.min(crop.w, Math.floor(880 / k))
    parts.push(`[0:v]crop=${w}:${Math.min(crop.h, fh - crop.y)}:${crop.x}:${crop.y},scale=${Math.round(w * k / 2) * 2}:-2:flags=lanczos[l${i}]`)
    parts.push({ i, y, target })
    y += Math.round(crop.h * k) + 120
  })
  const chain = []
  let last = '[1:v]'
  for (const p of parts.filter((x) => typeof x === 'object')) {
    const next = `[c${p.i}]`
    chain.push(`${last}[l${p.i}]overlay=150:${p.y}${next}`)
    last = next
  }
  const labels = parts.filter((x) => typeof x === 'object').map((p) => `drawtext=fontfile='${drawPath(FONT)}':text='${p.target}':fontsize=26:fontcolor=${muted}:x=24:y=${p.y + 4}`).join(',')
  const graph = [...parts.filter((x) => typeof x === 'string'), ...chain, `${last}${labels}[o]`].join(';')
  const outFile = path.join(out, 'phone', 'ladder.png')
  ff(['-i', frame, '-f', 'lavfi', '-i', `color=c=${bg}:s=1080x1920:d=1`, '-filter_complex', graph, '-map', '[o]', '-frames:v', '1', outFile])
  return { file: outFile, text: pick.text, boxPx: +h.toFixed(1) }
}

async function main(argv) {
  const at = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null }
  const specFile = at('--spec')
  if (!specFile) fail('usage: node tools/roughcut/shorts-look.mjs --spec <file> [--out <dir>]')
  const out = path.resolve(expandHome(at('--out') ?? '~/Movies/yt/_stage-sheet/shorts-look'))
  const spec = readSpec(JSON.parse(fs.readFileSync(specFile, 'utf8')))
  const videoDir = path.join(out, 'video')
  for (const d of [videoDir, path.join(out, 'stills'), path.join(out, 'phone')]) fs.mkdirSync(d, { recursive: true })
  const { video, cut, motion } = lookFiles(spec, out)
  fs.writeFileSync(path.join(videoDir, 'video.json'), `${JSON.stringify(video, null, 2)}\n`)
  fs.writeFileSync(path.join(videoDir, 'look.json'), `${JSON.stringify(cut, null, 2)}\n`)
  fs.writeFileSync(path.join(videoDir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`)
  const { config } = loadConfig(videoDir)
  if (isRecording(config, videoDir)) fail('OBS is recording; renders would make the recording stutter. Run it after yt rec stop.')
  const env = { ...process.env, YT_PROJECT: '' }
  const yt = (...a) => {
    console.log(`yt ${a.join(' ')}`)
    const r = spawnSync(process.execPath, [YT, ...a], { cwd: videoDir, env, encoding: 'utf8', maxBuffer: 1 << 26 })
    process.stdout.write(r.stdout ?? '')
    if (r.status !== 0) fail(`yt ${a.join(' ')} failed:\n${(r.stderr || '').trim().split('\n').slice(-6).join('\n')}`)
  }
  yt('cut', 'lint', 'look.json')
  yt('cut', 'focus', 'look.json', '--final')
  yt('motion', 'render', 'motion.json', '--final')

  // the renders in beat order: three focus shots (shots.json is in beat order), then the Card and the Lines
  const focusList = JSON.parse(fs.readFileSync(path.join(config.paths.output, 'focus', 'shots.json'), 'utf8'))
  const renders = [...focusList.shots.map((s) => path.join(focusList.out, `${s.name}.mp4`)), ...motion.shots.map((s) => path.join(motion.out, `${s.name}.mp4`))]
  for (const f of renders) if (!fs.existsSync(f)) fail(`no render at ${f}`)
  const durs = [spec.follow.dur, spec.crop.dur, spec.stack.dur, 2, 2]
  const footageSec = durs.slice(0, 3).reduce((a, b) => a + b, 0)
  const totalSec = durs.reduce((a, b) => a + b, 0)

  // the captions: one real sentence over the footage beats, drawn by the Short caption overlay
  const cues = sheetCues(spec.caption, footageSec, config.shorts.look.captions, spec.emphasis ?? null)
  const capsJson = path.join(config.paths.output, 'captions.json')
  fs.writeFileSync(capsJson, `${JSON.stringify({ cues }, null, 2)}\n`)
  const overlay = shortCaptionOverlay(capsJson, totalSec, config, path.join(config.paths.output, 'captions-overlay.mov'))

  // the clip: the five renders in order, the captions over them, 1080x1920 at 30 fps, no sound
  const clip = path.join(out, 'look-clip.mp4')
  const norm5 = renders.map((_, i) => `[${i}:v]fps=30,scale=1080:1920,setsar=1,trim=duration=${durs[i]},setpts=PTS-STARTPTS[v${i}]`).join(';')
  const graph = `${norm5};${renders.map((_, i) => `[v${i}]`).join('')}concat=n=${renders.length}:v=1:a=0[cat];[cat][${renders.length}:v]overlay=0:0:format=auto,format=yuv420p[o]`
  ff([...renders.flatMap((f) => ['-i', f]), '-i', overlay.file, '-filter_complex', graph, '-map', '[o]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', '30', '-t', String(totalSec), '-movflags', '+faststart', clip])

  // one still a shot, from the middle of its beat in the clip (so it carries the caption chunk of that moment)
  const names = ['follow', 'crop', 'stack', 'card', 'lines']
  let t = 0
  const stills = names.map((n, i) => {
    const f = path.join(out, 'stills', `${n}.png`)
    ff(['-ss', (t + durs[i] / 2).toFixed(3), '-i', clip, '-frames:v', '1', f])
    t += durs[i]
    return f
  })
  ff([...stills.flatMap((f) => ['-i', f]), '-filter_complex', `${stills.map((_, i) => `[${i}:v]scale=540:960[s${i}]`).join(';')};${stills.map((_, i) => `[s${i}]`).join('')}hstack=inputs=${stills.length}[o]`, '-map', '[o]', '-frames:v', '1', path.join(out, 'sheet.png')])

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shorts-look-'))
  let lad
  try {
    lad = await ladder(spec, out, work, config)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  fs.copyFileSync(clip, path.join(out, 'phone', 'look-clip.mp4'))

  const s = config.shorts
  const notes = [
    'Shorts look sheet',
    '',
    `shorts.safeBox: ${JSON.stringify(s.safeBox)}`,
    `shorts.reframe: ${JSON.stringify(s.reframe)}`,
    `shorts.look: ${JSON.stringify(s.look)}`,
    '',
    `follow: ${path.basename(spec.follow.file)} from ${spec.follow.in} s, target "${spec.follow.target}"`,
    `crop: ${path.basename(spec.crop.file)} from ${spec.crop.in} s, crop ${JSON.stringify(spec.crop.crop)}`,
    `stack: top ${path.basename(spec.stack.top.file)} from ${spec.stack.top.in} s, bottom ${path.basename(spec.stack.bottom.file)} from ${spec.stack.bottom.in} s`,
    `ladder: ${path.basename(spec.ladder.file)} at ${spec.ladder.at} s, the line "${lad.text}" (OCR box ${lad.boxPx} px tall in the recording), shown at ${LADDER.join(', ')} px`,
    `caption: "${spec.caption}"`,
    '',
    RULING_21,
    '',
  ].join('\n')
  fs.writeFileSync(path.join(out, 'notes.txt'), notes)
  console.log(`shorts-look: wrote ${out} (sheet.png, look-clip.mp4 ${totalSec} s, stills/, phone/, notes.txt)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
