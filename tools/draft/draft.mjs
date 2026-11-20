#!/usr/bin/env node
// yt draft <shots.json> [--out <folder>]   a quick 360p30 draft of a shots list, built from proxies
//   in:  a JSON list, { "shots": [ { "src": "~/clip.mp4", "in": 12, "dur": 3, "label": "open" }, { "src": "card.png", "dur": 2 } ] }
//        (a shot is a video or a picture; "in" is the second of the source it starts at, "dur" how long it plays or "out"
//        the second it stops at; paths are relative to the list file; "label" is optional)
//   out: <folder>/draft.mp4 (silent, 640x360, 30 fps), <folder>/contact.jpg (one labelled frame per shot, mid-shot),
//        <folder>/plan.txt (every shot by timeline time). The folder defaults to "draft" next to the list.
// A source with no proxy gets one first (once per source, cached; see docs/how-to/draft-and-proxy-loop.md), so the first
// loop is slower. The job takes one of the two shared heavy-job slots and waits while the machine is loaded.
// For cut rhythm, order and timing only. Not for judging blur, fine type or 60 fps feel, and never a final.
import fs from 'node:fs'
import path from 'node:path'

import { buildDraft, parseShots } from './lib/draft.mjs'

const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const [, v] = args.splice(i, 2); return v ?? '' }
const out = flag('--out')
const file = args.find((a) => !a.startsWith('--'))
if (!file || args.some((a) => a.startsWith('--')) || out === '') {
  console.error('usage: yt draft <shots.json> [--out <folder>]')
  process.exit(2)
}
try {
  const abs = path.resolve(file)
  const shots = parseShots(JSON.parse(fs.readFileSync(abs, 'utf8')), { baseDir: path.dirname(abs) })
  const outDir = path.resolve(out ?? path.join(path.dirname(abs), 'draft'))
  const r = buildDraft(shots, outDir, { log: (m) => console.error(m) })
  console.log(r.plan)
  console.log(`draft: ${r.draft}`)
  for (const s of r.sheets) console.log(`contact sheet: ${s}`)
  console.log(`plan: ${path.join(outDir, 'plan.txt')}${r.proxiesBuilt ? ` (${r.proxiesBuilt} proxies built this time)` : ''}`)
} catch (e) {
  console.error(`yt draft: ${e.message}`)
  process.exit(1)
}
