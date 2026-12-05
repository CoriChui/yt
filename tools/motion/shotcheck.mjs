// yt motion cause <mp4> --from S --to S [--crop x:y:w:h] [--step 0.05] [--cols 6] [--out file.png]
//   a tiled strip of one moment, a time on every tile, cropped to what moves (or to --crop, in the render's pixels)
// yt motion proportion <mp4|png> [--at t...] [--json]
//   the character's body by colour, its legs as thin dark limbs below it: leg length against body height per frame.
//   FLAG legs over the canon ratio (trace.proportion) or stretched past the shot's median; legs out of frame are "cropped"
// yt motion proportion --shot <shot.mjs> [--json]
//   the same from the shot's pose data at its framing (yt trace lint's leg check). Use it for a traced shot: pixels miss dark
//   legs on a dark plate. FLAG a leg over canon, or a leg the frame cuts when the part in frame is already over canon
// yt motion continuity <a.mp4> <b.mp4> [--out file.png] [--json]
//   a's last frame against b's first: a side-by-side with a difference image, the changed share, the body's position, size
//   and colour shares. FLAG past trace.continuity
// All three take --color #rrggbb (the body colour) and --channel <id>; else the video's and channel's trace.body.color.
// See docs/how-to/check-a-shots-motion.md.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { findProjectRoot, loadChannelConfig, loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { hexColour, pyEnv, traceSettings } from '../trace/lib/config.mjs'
import { legLint, legSummary, loadShot } from '../trace/lib/lint.mjs'

const SCRIPT = path.join(FOUNDATION_ROOT, 'tools', 'motion', 'py', 'shotcheck.py')
export const USAGE = {
  cause: 'usage: yt motion cause <mp4> --from S --to S [--crop x:y:w:h] [--step 0.05] [--cols 6] [--out file.png]',
  proportion: 'usage: yt motion proportion <mp4|png> [--at t...] [--json] [--color #rrggbb] [--channel id] | --shot <shot.mjs> [--json]',
  continuity: 'usage: yt motion continuity <a.mp4> <b.mp4> [--out file.png] [--json] [--color #rrggbb] [--channel id]',
}
export const SHOT_CHECKS = Object.keys(USAGE)

/** flags and positional arguments: { pos, opt: { name: value | true }, at: [numbers] } */
export function parseArgs(argv) {
  const pos = [], opt = {}, at = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') opt.json = true
    else if (a === '--at') { while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) at.push(Number(argv[++i])) }
    else if (a.startsWith('--')) { if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`); opt[a.slice(2)] = argv[++i] }
    else pos.push(a)
  }
  return { pos, opt, at }
}

/** "x:y:w:h" as four whole numbers, or an error */
export function parseCrop(s) {
  const v = String(s).split(':').map(Number)
  if (v.length !== 4 || v.some((n) => !Number.isInteger(n) || n < 0) || !v[2] || !v[3]) throw new Error('--crop needs x:y:w:h in whole pixels, like 600:300:640:360')
  return v
}

/** the default strip path: next to the render, <stem>-cause-<from>-<to>.png */
export const causeOut = (mp4, from, to) => path.join(path.dirname(path.resolve(mp4)), `${path.basename(mp4).replace(/\.[^.]+$/, '')}-cause-${from}-${to}.png`)
/** the default continuity path: next to b, <a>-to-<b>-continuity.png */
export const continuityOut = (a, b) => path.join(path.dirname(path.resolve(b)), `${path.basename(a).replace(/\.[^.]+$/, '')}-to-${path.basename(b).replace(/\.[^.]+$/, '')}-continuity.png`)

function settings(file, opt) {
  let config
  if (opt.channel) {
    const r = loadChannelConfig(opt.channel)
    if (!r.config) throw new Error(r.errors.join('; '))
    config = r.config
  } else {
    const root = findProjectRoot(path.dirname(path.resolve(file))) ?? resolveProjectRoot({ cwd: process.cwd(), env: process.env })
    config = loadConfig(root, { lenient: true }).config
  }
  const color = opt.color === undefined ? undefined : hexColour(opt.color)
  if (color === null) throw new Error('--color needs a #rrggbb colour')
  return traceSettings(config, { over: color ? { body: { color } } : {} })
}

function run(args, s) {
  const r = spawnSync('python3', ['-B', SCRIPT, ...args], { encoding: 'utf8', env: pyEnv(s), maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`could not start python3: ${r.error.message}`)
  if (r.status !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').at(-1))
  return JSON.parse(r.stdout.trim().split('\n').at(-1))
}

const fmt = (t) => (t === null || t === undefined ? 'still' : `${Number(t).toFixed(2)} s`)

/** the report lines of a proportion result */
export function proportionLines(r) {
  const out = [`legs against body height, canon ${r.canon} (FLAG over ${r.limit})${r.median !== null ? `, median ${r.median}` : ''}:`]
  for (const f of r.frames) out.push(`  ${fmt(f.t).padEnd(8)} ${f.status.padEnd(9)} ${f.ratio !== undefined ? `ratio ${f.ratio}  ` : ''}${f.body ? `body ${f.body.height} px  ` : ''}${f.legs ? `${f.legs.length} leg(s) ${f.legs.map((l) => l.length).join(', ')} px  ` : ''}${f.why ?? ''}`.trimEnd())
  const blind = r.frames.filter((f) => f.status === 'cropped' || f.status === 'unclear').length
  if (blind) out.push(`pixels saw no whole leg in ${blind} of ${r.frames.length} frames (dark legs on a dark plate read as cropped). For a traced shot run yt motion proportion --shot <shot.mjs>`)
  return out
}

/** the report lines of a continuity result */
export function continuityLines(r) {
  const out = [`changed ${(r.changed * 100).toFixed(1)} % of the pixels`]
  if (r.shiftPx1080 !== undefined) out.push(`body moved ${r.shiftPx1080} px at 1080p, size ${(r.sizeChange * 100).toFixed(1)} %`)
  else out.push(`body: ${r.body.a ? 'in a' : 'not in a'}, ${r.body.b ? 'in b' : 'not in b'}`)
  out.push(`colour shares a body ${r.shares.a.body} ink ${r.shares.a.ink}, b body ${r.shares.b.body} ink ${r.shares.b.ink}`)
  for (const f of r.flags) out.push(`FLAG ${f}`)
  out.push(`sheet: ${r.out}`)
  return out
}

/** runs one check; returns true when nothing is flagged */
export async function main(sub, argv) {
  const { pos, opt, at } = parseArgs(argv)
  if (sub === 'cause') {
    const [mp4] = pos
    if (!mp4 || pos.length > 1 || opt.from === undefined || opt.to === undefined) throw new Error(USAGE.cause)
    if (!fs.existsSync(mp4)) throw new Error(`no render at ${mp4}`)
    const from = Number(opt.from), to = Number(opt.to), step = Number(opt.step ?? 0.05)
    if (!(to > from) || from < 0) throw new Error('--from and --to are seconds, --to after --from')
    if (!(step > 0)) throw new Error('--step is seconds, more than 0')
    if ((to - from) / step > 200) throw new Error(`${Math.floor((to - from) / step) + 1} tiles: shorten the moment or take a bigger --step`)
    const out = path.resolve(opt.out ?? causeOut(mp4, from, to))
    const r = run(['cause', path.resolve(mp4), out, String(from), String(to), String(step), opt.crop ? parseCrop(opt.crop).join(':') : '', String(opt.cols ?? 6)], {})
    console.log(`${r.tiles} tiles, ${r.times[0]} to ${r.times.at(-1)} s, crop ${r.crop.join(':')}${opt.crop ? '' : ' (what moves)'}`)
    console.log(`strip: ${r.out}`)
    return true
  }
  if (sub === 'proportion' && opt.shot !== undefined) {
    if (pos.length || at.length) throw new Error(USAGE.proportion)
    if (!fs.existsSync(opt.shot)) throw new Error(`no shot module at ${opt.shot}`)
    const p = settings(opt.shot, opt).proportion, { shot, page } = await loadShot(opt.shot), r = legLint(shot, page, p)
    if (opt.json) console.log(JSON.stringify({ canon: p.canonLegRatio, tolerance: p.tolerance, ...r }, null, 2))
    else [legSummary(r, p), ...r.flags.map((f) => `FLAG ${f}`)].forEach((l) => console.log(l))
    return !r.flags.length
  }
  if (sub === 'proportion') {
    const [src] = pos
    if (!src || pos.length > 1) throw new Error(USAGE.proportion)
    if (!fs.existsSync(src)) throw new Error(`no file at ${src}`)
    if (at.some((t) => !(t >= 0))) throw new Error('--at takes times in seconds')
    const r = run(['proportion', path.resolve(src), ...at.map(String)], settings(src, opt))
    if (opt.json) console.log(JSON.stringify(r, null, 2))
    else proportionLines(r).forEach((l) => console.log(l))
    return !r.frames.some((f) => f.status === 'FLAG')
  }
  if (sub === 'continuity') {
    const [a, b] = pos
    if (!a || !b || pos.length > 2) throw new Error(USAGE.continuity)
    for (const f of [a, b]) if (!fs.existsSync(f)) throw new Error(`no file at ${f}`)
    const r = run(['continuity', path.resolve(a), path.resolve(b), path.resolve(opt.out ?? continuityOut(a, b))], settings(b, opt))
    if (opt.json) console.log(JSON.stringify(r, null, 2))
    else continuityLines(r).forEach((l) => console.log(l))
    return !r.flags.length
  }
  throw new Error(`unknown shot check ${sub}`)
}
