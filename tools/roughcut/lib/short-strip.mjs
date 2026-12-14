// The storyboard strip and the phone look copy of a Short.
//
// yt cut strip <cut>          stills at 0, 0.5, 1, 2, 4 and 8 s plus the middle of each beat, tiled into <output>/strip.png,
//                             with strip.txt naming each tile's timeline time, beat and line. One look at the first seconds
//                             and every beat, before anyone opens the timeline.
// yt cut review --copy <cut>  <output>/review.mp4: the preview at constant 12 Mbps, so a phone shows the motion and the type
//                             the way the upload will (lib review-encode.mjs). QA reads its bitrate (shorts-encode).
//
// A Short's <output> is its own folder (listConfig). Neither has an owner gate in code; skills/shorts/SKILL.md says when the
// owner looks. A still takes no render lock; the review copy does.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { stalePreview } from './preview-fresh.mjs'
import { cutStampOf } from './stamp.mjs'
import path from 'node:path'

import { shortOf } from '../../core/lib/short.mjs'
import { reviewEncode } from '../../motion/lib/review-encode.mjs'
import { fmtTimeline, rawStarts } from './timeline.mjs'
import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

const FIXED = [0, 0.5, 1, 2, 4, 8]
const NEAR = 0.1
const COLS = 5
const TILE_W = 216

/** The strip's tiles from the Short's beats [{ n, start, end, line }]: [{ t, beat, line }], sorted by time. */
export function stripTimes(beats) {
  const total = beats.at(-1)?.end ?? 0
  const ts = FIXED.filter((t) => t < total - 1e-9)
  for (const b of beats) {
    const mid = Math.round(((b.start + b.end) / 2) * 1000) / 1000
    if (!ts.some((t) => Math.abs(t - mid) < NEAR - 1e-9)) ts.push(mid)
  }
  ts.sort((a, b) => a - b)
  return ts.map((t) => {
    const b = beats.find((x) => t >= x.start - 1e-9 && t < x.end - 1e-9) ?? beats.at(-1)
    return { t, beat: b.n, line: b.line }
  })
}

/** strip.txt: one row per tile, in the order the strip reads (left to right, top to bottom). */
export function stripText(tiles) {
  return tiles.map((x, i) => `tile ${i + 1}  ${fmtTimeline(x.t)}  beat ${x.beat}  ${x.line}`.trimEnd()).join('\n') + '\n'
}

/** The ffmpeg arguments that cut one still per tile from `preview` and tile them into one image at `out`. */
export function stripArgs(preview, tiles, out) {
  const ins = tiles.flatMap((x) => ['-ss', x.t.toFixed(3), '-i', preview])
  const each = tiles.map((_, k) => `[${k}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${TILE_W}:-2,setsar=1[v${k}]`)
  const rows = Math.max(1, Math.ceil(tiles.length / COLS))
  const cols = Math.min(COLS, Math.max(1, tiles.length))
  const graph = `${each.join(';')};${tiles.map((_, k) => `[v${k}]`).join('')}concat=n=${tiles.length}:v=1:a=0,tile=${cols}x${rows}:padding=6:margin=6:color=0x202020[out]`
  return ['-v', 'error', '-y', ...ins, '-filter_complex', graph, '-map', '[out]', '-frames:v', '1', '-threads', String(FF_THREADS), out]
}

function needShort(ctx, what) {
  if (!shortOf(ctx.file, ctx.root)) throw new Error(`${what} is for a Short (shorts/<name>/cut.json)`)
}

/** The Short's preview: the focus preview when there is one, else the plain one. */
function previewOf(ctx) {
  const dir = path.join(ctx.config.paths.output, 'preview')
  const base = path.basename(ctx.file).replace(/\.json$/i, '')
  const found = [`${base}-focus.mp4`, `${base}.mp4`].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f))
  if (!found) throw new Error(`no preview of this Short yet (${path.join(dir, `${base}-focus.mp4`)}): run yt build first`)
  // a preview made from another cut list is never shown as this Short's
  const stale = stalePreview(found, cutStampOf({ raw: ctx.raw, file: ctx.file, root: ctx.root }), { allowUnstamped: true })
  if (stale) throw new Error(stale.reason)
  return found
}

/** The Short's beats on its timeline: [{ n, start, end, line }]; line is the voice line, or the label in brackets. */
export function shortBeats(raw, fps) {
  const beats = raw.beats ?? []
  const starts = rawStarts([...beats, {}], fps)
  return beats.map((b, i) => ({ n: i + 1, start: starts[i].start, end: starts[i + 1].start, line: String(b.voice ?? '').trim() || `[${b.label ?? ''}]` })).filter((b) => b.end > b.start)
}

const background = (args) => heavyCmd('ffmpeg', args)

/** Writes <output>/strip.png and strip.txt for a Short. Returns { png, txt, tiles }. */
export function strip(ctx, { run = spawnSync } = {}) {
  needShort(ctx, 'yt cut strip')
  const preview = previewOf(ctx)
  const fps = ctx.raw.fps ?? ctx.config.timeline?.fps ?? 30
  const tiles = stripTimes(shortBeats(ctx.raw, fps))
  if (!tiles.length) throw new Error('this Short has no beats with a length')
  const out = ctx.config.paths.output
  fs.mkdirSync(out, { recursive: true })
  const png = path.join(out, 'strip.png')
  const txt = path.join(out, 'strip.txt')
  const [cmd, args] = background(stripArgs(preview, tiles, png))
  const r = run(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`the strip failed: ${String(r.stderr || r.error?.message || 'no output').trim().split('\n').slice(0, 3).join(' ')}`)
  fs.writeFileSync(txt, stripText(tiles))
  return { png, txt, tiles: tiles.length, preview }
}

/** Writes <output>/review.mp4, the phone look copy of a Short's preview. Returns { src, out }. */
export function reviewCopy(ctx, { encode = reviewEncode } = {}) {
  needShort(ctx, 'yt cut review --copy')
  const src = previewOf(ctx)
  const out = path.join(ctx.config.paths.output, 'review.mp4')
  encode(src, out)
  return { src, out }
}
