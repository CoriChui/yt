#!/usr/bin/env node
// yt rea <url|file> [--out dir] [--craft] [--json]
// yt rea check <dir>
// yt rea craft <dir>
//
// Reverse-engineers someone else's video into a package an agent reads story first, craft second. How to use it, what the reader
// agent does and what check enforces: docs/how-to/reverse-engineer-a-video.md.
//
// yt rea <url|file>   runs yt study, then writes <output base>/_study/<id>/rea/ with VIDEO.md (card and map), reader-brief.md,
//                     video/timeline.md, sheets/overview-NN.jpg (times printed on the tiles) and sheets.json, transcript.json,
//                     hints.json (loud bursts, silences, holds). When yt-dlp finds no subtitles, a .vtt that yt outliers saved for the id
//                     (hook/outliers/subs of this video folder, or its cache) is used, and the log says which. A URL is downloaded at 480p or less with yt-dlp, English subtitles
//                     too. --out picks another base folder outside a git repo. --craft also runs rea-video when it is installed.
//                     --json prints the package path and counts.
// yt rea check <dir>  checks the reader's beats.json (roles, order, times, evidence that exists), then writes video/story.md and
//                     updates VIDEO.md. Exits 1 and lists every problem when it fails.
// yt rea craft <dir>  runs `rea-video decompose <video> -o <dir>/craft` (the program in $REA_VIDEO, else rea-video on PATH). When it is
//                     not installed, prints how to install it in its own venv, installs nothing and exits 1.
//
// Heavy: refused while OBS records; ffmpeg runs at utility priority capped at 8 threads. Ideas from rea-video (Apache-2.0).
// How-to: docs/how-to/reverse-engineer-a-video.md
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { findProjectRoot, loadConfig } from '../core/lib/project.mjs'
import { build, check, craft } from './lib/rea.mjs'

// where yt outliers saves subtitles: the video folder's hook/outliers (and its cache), here and in the output folder
const savedDirsOf = (root, config) => [...new Set([root, config.paths?.output].filter(Boolean).flatMap((r) => [path.join(r, 'hook', 'outliers', 'subs'), path.join(r, 'hook', 'outliers', 'cache', 'subs')]))]

const USAGE = 'usage: yt rea <url|file> [--out dir] [--craft] [--json] | yt rea check <dir> | yt rea craft <dir>'

export function main(args) {
  const root = findProjectRoot(process.cwd())
  const { config } = loadConfig(root ?? null)
  const recording = () => isRecording(config, root)
  const valued = new Set(['--out'])
  const pos = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]))
  const sub = pos[0]

  if (sub === 'check' || sub === 'craft') {
    if (pos.length !== 2) throw new Error(USAGE)
    const dir = path.resolve(pos[1])
    if (sub === 'check') {
      const r = check(dir)
      for (const w of r.warnings) console.log(`warning: ${w}`)
      if (!r.ok) {
        for (const e of r.errors) console.error(`  ${e}`)
        console.error(`yt rea check: ${r.errors.length} problem${r.errors.length === 1 ? '' : 's'}`)
        process.exit(1)
      }
      console.log(`ok: beats.json passes. story: ${r.story}`)
      return
    }
    console.log(`craft: ${craft(dir, { recording }).dir}`)
    return
  }

  if (pos.length !== 1) throw new Error(USAGE)
  const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)
  const base = path.resolve(opt('--out') ?? path.join(config.paths.outputBase, '_study'))
  const json = args.includes('--json')
  const r = build(pos[0], { base, recording, config, savedDirs: savedDirsOf(root, config), log: (m) => !json && console.error(m) })
  let craftNote = null
  if (args.includes('--craft')) {
    try {
      craft(r.dir, { recording })
    } catch (e) {
      craftNote = e.message
    }
  }
  if (json) console.log(JSON.stringify({ package: r.dir, name: r.name, ...r.card, sheets: r.sheets, labelled: r.labelled, hints: r.hints, transcriptLines: r.lines, transcriptWhy: r.why }, null, 2))
  else console.log([`package: ${r.dir}`, `${r.card.durationSec} s, ${r.card.cuts} cuts, ${r.lines} transcript lines${r.why ? ` (${r.why})` : ''}, ${r.sheets} sheets, ${r.hints} hints`, `next: have a reader agent follow ${path.join(r.dir, 'reader-brief.md')}, then yt rea check ${r.dir}`].join('\n'))
  if (craftNote) console.error(craftNote)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(`yt rea: ${e.message}`)
    process.exit(1)
  }
}
