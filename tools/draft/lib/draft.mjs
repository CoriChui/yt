// yt draft: a shots list in, a 360p30 silent draft built from proxies, a contact sheet and a plan by timeline time out.
// Nothing here is for judging blur, fine type or 60 fps feel: it judges cut rhythm, order and timing. A 720p60 check stays
// before the owner sees a cut. Never used for finals.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { heavyCmd } from '../../core/lib/ffthreads.mjs'
import { withHeavy } from '../../core/lib/heavy-lock.mjs'
import { expandHome } from '../../core/lib/project.mjs'
import { ensureProxy, isImage } from '../../motion/lib/proxy.mjs'

export const DRAFT_W = 640
export const DRAFT_H = 360
export const DRAFT_FPS = 30
const CELL_W = 320
const CELL_H = 180
const SHEET_COLS = 4
const SHEET_MAX = 24
const FONT_DEFAULT = '/System/Library/Fonts/Helvetica.ttc'

const isNum = (n) => typeof n === 'number' && Number.isFinite(n)
const round = (n) => Math.round(n * 1000) / 1000
const clip = (s) => String(s ?? '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24)

/**
 * The shots from a parsed list: an array, or { shots: [...] }. A shot is { src, in?, dur | out, label? }: `in` is the second
 * of the source it starts at (a video), `dur` how long it plays, or `out` the second it stops at. A picture needs `dur`.
 * Paths are made absolute against `baseDir`, with ~ opened. Throws one error naming every problem.
 */
export function parseShots(list, { baseDir = process.cwd(), home = os.homedir() } = {}) {
  const raw = Array.isArray(list) ? list : list?.shots
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('the shots list needs at least one shot ({ "shots": [ { "src": "...", "in": 0, "dur": 2 } ] })')
  const problems = []
  const shots = raw.map((s, i) => {
    const n = i + 1
    const bad = (m) => problems.push(`shot ${n}: ${m}`)
    if (!s || typeof s.src !== 'string' || !s.src.trim()) { bad('"src" is missing'); return null }
    const src = path.resolve(baseDir, expandHome(s.src, home))
    const start = s.in === undefined ? 0 : s.in
    if (!isNum(start) || start < 0) bad('"in" must be a number of seconds, 0 or more')
    let dur = s.dur
    if (dur === undefined && s.out !== undefined) dur = isNum(s.out) ? round(s.out - start) : NaN
    if (!isNum(dur) || dur <= 0) bad('needs "dur" (or an "out" after "in") greater than 0')
    if (isImage(src) && start !== 0) bad('a picture has no "in"')
    return { n, src, in: start, dur, label: clip(s.label ?? path.basename(src, path.extname(src))) }
  })
  if (problems.length) throw new Error(problems.join('\n'))
  let t = 0
  return shots.map((s) => { const out = { ...s, start: round(t), end: round(t + s.dur) }; t += s.dur; return out })
}

const vfNorm = `scale=${DRAFT_W}:${DRAFT_H}:force_original_aspect_ratio=decrease,pad=${DRAFT_W}:${DRAFT_H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${DRAFT_FPS},format=yuv420p`

/** The ffmpeg arguments that join the shots (each { file, in, dur, image }) into one silent 360p30 draft. */
export function draftArgs(items, out) {
  const inputs = items.flatMap((s) => (s.image ? ['-loop', '1', '-framerate', String(DRAFT_FPS), '-t', String(s.dur), '-i', s.file] : ['-ss', String(s.in), '-t', String(s.dur), '-i', s.file]))
  const parts = items.map((s, i) => `[${i}:v]${vfNorm},trim=duration=${s.dur},setpts=PTS-STARTPTS[v${i}]`)
  const join = `${items.map((_, i) => `[v${i}]`).join('')}concat=n=${items.length}:v=1:a=0[v]`
  return ['-v', 'error', '-y', '-threads', '4', ...inputs, '-filter_complex', [...parts, join].join(';'), '-map', '[v]',
    '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-g', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]
}

/** The ffmpeg arguments for one contact sheet of `cells` ({ at, text }) taken from the draft. font null means no labels. */
export function sheetArgs(draft, cells, out, font) {
  const inputs = cells.flatMap((c) => ['-ss', String(c.at), '-i', draft])
  const label = (c) => (font ? `,drawtext=fontfile=${font}:text='${c.text}':x=6:y=6:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=3` : '')
  const parts = cells.map((c, i) => `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${CELL_W}:${CELL_H}${label(c)}[c${i}]`)
  const cols = Math.min(cells.length, SHEET_COLS)
  const rows = Math.ceil(cells.length / cols)
  const join = `${cells.map((_, i) => `[c${i}]`).join('')}concat=n=${cells.length}:v=1:a=0,tile=${cols}x${rows}:padding=4:color=black[s]`
  return ['-v', 'error', '-y', '-threads', '2', ...inputs, '-filter_complex', [...parts, join].join(';'), '-map', '[s]', '-frames:v', '1', '-q:v', '3', out]
}

/** The plan by timeline time, one line a shot. */
export function planText(shots, { took = null } = {}) {
  const f = (t) => t.toFixed(2).padStart(6)
  const total = shots.at(-1).end
  const lines = shots.map((s) => `${String(s.n).padStart(2)}  ${f(s.start)} to ${f(s.end)}  ${s.dur.toFixed(2).padStart(5)} s  ${s.label}  (${isImage(s.src) ? 'picture' : `source ${s.in.toFixed(2)} to ${(s.in + s.dur).toFixed(2)}`}: ${path.basename(s.src)})`)
  return [`draft: ${shots.length} shots, ${total.toFixed(2)} s, ${DRAFT_W}x${DRAFT_H} ${DRAFT_FPS} fps, no sound${took === null ? '' : `, built in ${took.toFixed(1)} s`}`, ...lines].join('\n')
}

const durationOf = (file, run) => {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' })
  const d = Number(String(r.stdout).trim())
  return Number.isFinite(d) ? d : null
}

function ff(args, run, what) {
  const [cmd, a] = heavyCmd('ffmpeg', args)
  const r = run(cmd, a, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`${what} failed:\n${String(r.stderr || r.error?.message || 'no output').trim().split('\n').slice(0, 6).join('\n')}`)
}

/**
 * Builds the draft, the contact sheet(s) and the plan into `outDir` (draft.mp4, contact.jpg, plan.txt). Proxies are built
 * for sources that have none yet. The whole job is one heavy slot. Returns { draft, sheets, plan, shots, seconds, proxiesBuilt }.
 */
export function buildDraft(shots, outDir, { run = spawnSync, env = process.env, home = os.homedir(), heavy = {}, log = () => {}, now = () => Date.now() } = {}) {
  const t0 = now()
  fs.mkdirSync(outDir, { recursive: true })
  return withHeavy('a draft', () => {
    let proxiesBuilt = 0
    const proxies = new Map()
    const items = shots.map((s) => {
      if (!proxies.has(s.src)) {
        const p = ensureProxy(s.src, { env, home, run, log, heavy })
        if (p.built) proxiesBuilt++
        proxies.set(s.src, p.file)
      }
      const file = proxies.get(s.src)
      const image = isImage(s.src)
      if (!image) {
        const len = durationOf(file, run)
        if (len !== null && s.in + s.dur > len + 0.05) throw new Error(`shot ${s.n}: asks for ${s.in.toFixed(2)} to ${(s.in + s.dur).toFixed(2)} s but ${path.basename(s.src)} is ${len.toFixed(2)} s long`)
      }
      return { file, in: s.in, dur: s.dur, image }
    })
    const draft = path.join(outDir, 'draft.mp4')
    const part = path.join(outDir, `.draft.${process.pid}.part.mp4`)
    try {
      ff(draftArgs(items, part), run, 'the draft')
      fs.renameSync(part, draft)
    } finally {
      fs.rmSync(part, { force: true })
    }
    const font = env.YT_DRAFT_FONT || FONT_DEFAULT
    const useFont = fs.existsSync(font) ? font : null
    const sheets = []
    for (let i = 0; i < shots.length; i += SHEET_MAX) {
      const chunk = shots.slice(i, i + SHEET_MAX)
      const cells = chunk.map((s) => ({ at: round(s.start + s.dur / 2), text: `${s.n}  ${s.start.toFixed(1)}s  ${s.label}`.replace(/'/g, '') }))
      const file = path.join(outDir, i === 0 ? 'contact.jpg' : `contact-${i / SHEET_MAX + 1}.jpg`)
      ff(sheetArgs(draft, cells, file, useFont), run, 'the contact sheet')
      sheets.push(file)
    }
    const seconds = (now() - t0) / 1000
    const plan = planText(shots, { took: seconds })
    fs.writeFileSync(path.join(outDir, 'plan.txt'), `${plan}\n`)
    return { draft, sheets, plan, shots, seconds, proxiesBuilt }
  }, { env, ...heavy })
}
