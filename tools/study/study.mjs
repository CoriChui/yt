#!/usr/bin/env node
// yt study <url|file> [--out dir] [--scene 0.3] [--under 2] [--hold 20] [--json]
//
// Studies how someone else's video is cut: the cut count, the median and spread of shot lengths, the share of shots under 2 s,
// the holds over 20 s and a contact sheet. A URL is downloaded with yt-dlp at 480p or less; a file is read where it is. Work goes
// under <output base>/_study/<video id> (never into a git repo); --out picks another folder outside one. Writes study.json and
// contact.jpg there. Heavy: refused while OBS records, and ffmpeg runs capped at 8 threads at utility priority.
// The numbers are the ones `yt cut story` reads off our own cut, so the two can be compared.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { findProjectRoot, loadConfig } from '../core/lib/project.mjs'
import { formatStudy, study } from './lib/study.mjs'

export function main(args) {
  const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
  const valued = new Set(['--out', '--scene', '--under', '--hold'])
  const pos = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]))
  if (pos.length !== 1) throw new Error('usage: yt study <url|file> [--out dir] [--scene 0.3] [--under 2] [--hold 20] [--json]')
  const root = findProjectRoot(process.cwd())
  const { config } = loadConfig(root ?? null)
  const base = path.resolve(opt('--out') ?? path.join(config.paths.outputBase, '_study'))
  const opts = {}
  if (opt('--scene')) opts.scene = Number(opt('--scene'))
  if (opt('--under')) opts.underSec = Number(opt('--under'))
  if (opt('--hold')) opts.holdSec = Number(opt('--hold'))
  const r = study(pos[0], { base, recording: () => isRecording(config, root), opts })
  console.log(args.includes('--json') ? JSON.stringify({ name: r.name, dir: r.dir, sheet: r.sheet, ...r.stats }, null, 2) : formatStudy(r.name, r.stats, { sheet: r.sheet }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(`yt study: ${e.message}`)
    process.exit(1)
  }
}
