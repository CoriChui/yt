// yt motion measure <shot.mp4 | shot-name> [--per-frame] [--json] [--width 1280]
// The designer's own check, run during the build on every frame of a rendered shot. A shot name is read from the video
// folder's motion.json (its draft render, or --final). It prints a few lines:
//   FLAG lines first: blinks (a few frames that depart from a steady picture), blank or muddy frames, a blank end, text
//   under 2.5% of the short side, ink within 30 px of the frame edge, an empty area over 30% of the frame.
//   Then: brightness, ink share and frame-to-frame change over the shot, the biggest jumps, text glyph heights, how
//   much of the frame the hero fills. Luma only, no OCR: it finds what to look at and does not judge it.
// --per-frame adds one row a frame (time, brightness, ink, change). --json prints the whole report.
import fs from 'node:fs'
import path from 'node:path'

import { resolveProjectRoot } from '../core/lib/project.mjs'
import { measureVideo, formatReport } from './lib/measure.mjs'

/** The file to measure: an existing path, else the named shot's render from the video folder's motion.json. */
async function resolveTarget(arg, final) {
  if (fs.existsSync(arg)) return path.resolve(arg)
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  const listFile = root && path.join(root, 'motion.json')
  if (!listFile || !fs.existsSync(listFile)) throw new Error(`${arg} is not a file, and there is no motion.json here to find a shot by that name`)
  const { openList } = await import('./render.mjs')
  const { profileFile } = await import('./lib/cache.mjs')
  const { list, out } = openList(listFile)
  const shot = list.shots.find((s) => s.name === arg)
  if (!shot) throw new Error(`no shot "${arg}" in motion.json (shots: ${list.shots.map((s) => s.name).join(', ')})`)
  const file = profileFile(path.join(out, `${shot.name}.mp4`), final ? 'final' : 'draft')
  if (!fs.existsSync(file)) throw new Error(`shot ${arg} has no ${final ? 'final' : 'draft'} render yet: ${file}`)
  return file
}

export async function main(args) {
  const opt = (n, d) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : d)
  const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--width')
  if (!target) throw new Error('usage: yt motion measure <shot.mp4 | shot-name> [--per-frame] [--json] [--width 1280] [--final]')
  const file = await resolveTarget(target, args.includes('--final'))
  const report = await measureVideo(file, { width: Number(opt('--width', 1280)) })
  if (args.includes('--json')) {
    const { grid, ...rest } = report
    console.log(JSON.stringify(rest))
  } else console.log(formatReport(report, { perFrame: args.includes('--per-frame') }).join('\n'))
  return true
}
