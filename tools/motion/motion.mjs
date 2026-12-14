#!/usr/bin/env node
// yt motion render <motion.json> [options]   render the motion list's shots (HyperFrames)
// yt motion render <motion.json> --part intro --chain   a quick test of one part: its shots joined in cut order into one silent mp4 (640x360, 30 fps; --full for the 720p draft) and a join sheet
// yt motion check <motion.json> [options]    read the renders back at phone size
// The motion list defaults to motion.json in the video folder.
// yt motion follow-words [motion.json] [--write]   name tags anchored to a voice word (marks[].word) follow it after a retime
// yt motion measure <shot.mp4|shot> [--per-frame] [--json]   every frame of a render: blinks, blank or muddy frames, text size, edges, empty areas
// yt motion scale-check <t0:t1:step|t,t,...> [--limit 0.002] [--design 1920x1080] -- <card command...>   a card drawn at 2x (4K) must match 1x: every position and size scales
// yt motion cause <mp4> --from S --to S [--crop x:y:w:h] [--step 0.05]   a tiled, timed strip of one moment, cropped to the action
// yt motion proportion <mp4|png> [--at t...]   leg length against body height per frame; FLAG stilts and stretched legs
// yt motion proportion --shot <shot.mjs>       the same from a traced shot's pose data at its framing (dark legs, dark plate)
// yt motion compare <reference> <render> --out <sheet.png> [options]   aligned reference and render frames
// yt motion seek-check <motion.json> --only <shot> [--at <seconds,...>]   compare frames across seek orders
// yt motion loop-check <video> [--json]   check whether the picture jumps at the loop seam
// yt motion reveal-start <cue seconds> --duration <seconds> --reveal <fraction>   time the start from the visible reveal
// yt motion continuity <a.mp4> <b.mp4>      a's last frame against b's first: side-by-side, difference, body position and size
// yt motion overlap <index.html | motion.json --only shot> --hero selector --text selector [--timeline-start S]   check moving subject and text boxes
// yt motion merge <side file> [--dry-run]   add a designer's side file of shots to motion.json and point their beats at them (the editor owns cut.json)
// yt motion lock take|release|status|run [--who name] [-- <command...>]   the lock on motion.json: take it before you edit the file by hand, free it after
// yt motion track <media> --from S --to S --seed x,y,w,h [--id name] [--out dir]   follow one object through a clip: a box per frame, a check sheet, a clear failure when it is lost
// yt motion registry [words...]             search the offline curated HyperFrames reference index
// yt motion starters                        list the starter scenes (working 3D, light and shader-transition scenes to copy), with their status
// yt motion library [--port N]               open the motion library page: browse, stack components, save a recipe
// yt motion recipes                          list the saved recipes
// yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]   print the composed prompt
// yt motion use <recipe>                     in a video folder: write the recipe and its prompt into motion.json ("recipe")
// yt motion suggest "<shot>" [--screen] [--pick id,id,...]   propose a stack from the catalog, save it as a draft recipe
// yt motion suggest ["<shot>"] --references [--screen]       list reference sources or find up to three matches
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveProjectRoot } from '../core/lib/project.mjs'
import { LIBRARY_COMMANDS, LIBRARY_USAGE, libraryMain } from './lib/library/cli.mjs'

const USAGE = `usage: yt motion render|check [motion.json] [--only a,b] [--part name] [--chain [--full]] [--still] [--final]
       yt motion scale-check <times> [--limit 0.002] -- <card command...>
       yt motion merge <side file> [--dry-run] [--list motion.json]
       yt motion lock take|release|status|run [--who name] [-- <command...>]
       yt motion track <media> --from S --to S --seed x,y,w,h [--out dir]
       yt motion measure <shot.mp4|shot> [--per-frame] [--json]
       yt motion follow-words [motion.json] [--write]
       yt motion registry [words...]
       yt motion compare <reference> <render> --out <sheet.png> [--reference-start S] [--render-start S] [--duration S] [--samples N]
       yt motion seek-check <motion.json> --only <shot> [--at <seconds,...>] [--out <folder>]
       yt motion loop-check <video> [--json]
       yt motion reveal-start <cue seconds> --duration <seconds> --reveal <fraction>
       yt motion overlap <index.html | motion.json --only shot> --hero selector --text selector [--timeline-start S]
       yt motion cause <mp4> --from S --to S [--crop x:y:w:h] [--step 0.05] | proportion <mp4|png> [--at t...] | proportion --shot <shot.mjs> | continuity <a.mp4> <b.mp4>
${LIBRARY_USAGE}`
const [sub, ...rest] = process.argv.slice(2)
if (LIBRARY_COMMANDS.includes(sub)) {
  try {
    process.exit(await libraryMain(sub, rest))
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub === 'scale-check') {
  try {
    const { parseTimes, scaleCheck } = await import('./lib/scale-check.mjs')
    const cut = rest.indexOf('--')
    const head = cut < 0 ? rest : rest.slice(0, cut)
    const run = cut < 0 ? [] : rest.slice(cut + 1)
    const opt = (n, d) => (head.includes(n) ? head[head.indexOf(n) + 1] : d)
    if (!head[0] || head[0].startsWith('--') || !run.length) throw new Error('usage: yt motion scale-check <t0:t1:step|t,t,...> [--limit 0.002] [--design 1920x1080] [--scale-env CARD_SCALE] [--stills-env CW_STILLS] -- <card command...>')
    const [width, height] = opt('--design', '1920x1080').split('x').map(Number)
    const times = parseTimes(head[0])
    const bad = scaleCheck({ run, times, design: { width, height }, limit: Number(opt('--limit', 0.002)), scaleEnv: opt('--scale-env', 'CARD_SCALE'), stillsEnv: opt('--stills-env', 'CW_STILLS') })
    for (const b of bad) console.log(`card-scale: ${run.at(-1).split('/').pop()} at ${b.t} s: the 4K draw differs from the 1080p draw in ${(b.share * 100).toFixed(2)}% of the pixels`)
    console.log(bad.length ? `${bad.length} of ${times.length} frames differ` : `card-scale: ${times.length} frames match at 1x and 2x`)
    process.exit(bad.length ? 1 : 0)
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub === 'merge') {
  try {
    const { main } = await import('./merge.mjs')
    main(rest)
    process.exit(0)
  } catch (e) {
    console.error(`yt motion merge: ${e.message}`)
    process.exit(e.message.startsWith('usage:') ? 2 : 1)
  }
}
if (sub === 'lock') {
  try {
    const { main } = await import('./lock.mjs')
    process.exit(main(rest) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion lock: ${e.message}`)
    process.exit(1)
  }
}
if (sub === 'track') {
  try {
    const { main } = await import('./track.mjs')
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion track: ${e.message}`)
    process.exit(e.message.startsWith('usage:') ? 2 : 1)
  }
}
if (sub === 'registry') {
  if (rest.some((s) => s.startsWith('--'))) {
    console.error('usage: yt motion registry [words...]')
    process.exit(2)
  }
  const { revision, searchReferences } = await import('./lib/registry/catalog.mjs')
  const hits = searchReferences(rest.join(' '))
  console.log(`HyperFrames registry references, revision ${revision.slice(0, 12)} (offline; adaptation required):`)
  if (!hits.length) console.log('  No curated reference matches. Try fewer words.')
  for (const hit of hits) console.log(`\n${hit.id}: ${hit.summary}\n  ${hit.caution}\n  ${hit.url}`)
  process.exit(0)
}
if (sub === 'starters') {
  const { listStarters, startersText } = await import('./lib/starters.mjs')
  console.log(startersText(listStarters(join(import.meta.dirname, 'hf'))))
  process.exit(0)
}
const gardenChecks = {
  'seek-check': () => import('./seek-check.mjs'),
  'loop-check': () => import('./loop-check.mjs'),
  'reveal-start': () => import('./lib/reveal-timing.mjs'),
}
if (Object.hasOwn(gardenChecks, sub)) {
  try {
    const { main } = await gardenChecks[sub]()
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion ${sub}: ${e.message}`)
    process.exit(e.message.startsWith('usage:') ? 2 : 1)
  }
}
if (['cause', 'proportion', 'continuity'].includes(sub)) {
  try {
    const { main } = await import('./shotcheck.mjs')
    process.exit((await main(sub, rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion ${sub}: ${e.message}`)
    process.exit(e.message.startsWith('usage:') ? 2 : 1)
  }
}
if (sub === 'compare') {
  try {
    const { main } = await import('./compare.mjs')
    process.exit(main(rest) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion compare: ${e.message}`)
    process.exit(e.message.startsWith('usage:') ? 2 : 1)
  }
}
if (sub === 'overlap') {
  try {
    const { main } = await import('./overlap.mjs')
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion overlap: ${e.message}`)
    process.exit(2)
  }
}
if (sub === 'follow-words') {
  try {
    const { main } = await import('./follow-words.mjs')
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub === 'measure') {
  try {
    const { main } = await import('./measure.mjs')
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub !== 'render' && sub !== 'check') {
  console.error(USAGE)
  process.exit(2)
}
// the motion list: the first argument that is a file, else the video folder's motion.json
if (!rest[0] || rest[0].startsWith('--')) {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { console.error(`yt motion: ${e.message}`); process.exit(1) }
  if (!root || !existsSync(join(root, 'motion.json'))) {
    console.error('yt motion: give a motion list, or run it in a video folder with motion.json')
    process.exit(1)
  }
  rest.unshift(join(root, 'motion.json'))
}
try {
  const { main } = await import(sub === 'render' ? './render.mjs' : './check.mjs')
  process.exit((await main(rest)) ? 0 : 1)
} catch (e) {
  console.error(`yt motion: ${e.message}`)
  process.exit(1)
}
