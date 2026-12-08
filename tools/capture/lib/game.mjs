// A game's capture config and the pure parts of filming one of its replays: the checks on the config, the minimap
// point a map tile is aimed by, which clock reads to trust, and the speed math. Everything about one game lives in its
// config file (config/capture/<game>/game.json); see docs/how-to/capture-a-game-replay.md.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const num = (v) => typeof v === 'number' && Number.isFinite(v)
const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(num)
const STEP_KINDS = ['clickText', 'upload', 'click', 'press']

/** Problems of a game config as plain lines; an empty list means it is fine. */
export function gameProblems(g) {
  if (!g || typeof g !== 'object') return ['the game config must be a JSON object']
  const out = []
  if (!/^https?:\/\//.test(g.url ?? '')) out.push('url: needs an http or https address')
  if (!(g.viewport?.width > 0 && g.viewport?.height > 0)) out.push('viewport: needs width and height in CSS pixels')
  if (g.fps != null && !(g.fps > 0)) out.push('fps: must be over 0')
  const steps = g.load?.steps
  if (!Array.isArray(steps) || !steps.length) out.push('load.steps: needs the list of clicks that load a replay')
  else steps.forEach((s, i) => {
    const kinds = STEP_KINDS.filter((k) => s?.[k] != null)
    if (kinds.length !== 1) out.push(`load step ${i + 1}: needs exactly one of ${STEP_KINDS.join(', ')}`)
    else if (kinds[0] === 'click' && !pair(s.click)) out.push(`load step ${i + 1}: click needs [x, y] in CSS pixels`)
    if (s?.waitMs != null && !(s.waitMs >= 0)) out.push(`load step ${i + 1}: waitMs must be 0 or more`)
  })
  const c = g.clock ?? {}
  if (!['x', 'y', 'width', 'height'].every((k) => num(c.crop?.[k]))) out.push('clock.crop: needs x, y, width and height in CSS pixels')
  if (typeof c.templates !== 'string') out.push('clock.templates: needs the digit templates file, next to the config')
  if (!(c.scaleTo?.width > 0 && c.scaleTo?.height > 0)) out.push('clock.scaleTo: needs the width and height the templates were cut at')
  for (const k of ['rows', 'text']) if (!pair(c[k])) out.push(`clock.${k}: needs [from, to] in template pixels`)
  if (!num(c.ink?.blueMin) || !num(c.ink?.redMin)) out.push('clock.ink: needs blueMin and redMin')
  for (const k of ['sx', 'sy', 'ax', 'ay']) if (!num(g.minimap?.[k])) out.push(`minimap.${k}: needs a number`)
  for (const k of ['ox', 'oy']) if (g.minimap?.[k] != null && !num(g.minimap[k])) out.push(`minimap.${k}: must be a number`)
  if (g.mousePark != null && !pair(g.mousePark)) out.push('mousePark: needs [x, y] in CSS pixels')
  if (g.replayBar != null && !Object.values(g.replayBar).every(num)) out.push('replayBar: every position must be a number')
  if (!(g.speed?.default > 0)) out.push('speed.default: needs game seconds per video second')
  return out
}

/** A game config file: { cfg, dir, templates (an absolute path), problems }. */
export function loadGame(file) {
  let cfg
  try {
    cfg = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { cfg: null, dir: dirname(file), templates: null, problems: [`could not read ${file}: ${e.message}`] }
  }
  const dir = dirname(resolve(file))
  const problems = gameProblems(cfg)
  const templates = typeof cfg?.clock?.templates === 'string' ? resolve(dir, cfg.clock.templates) : null
  if (templates && !existsSync(templates)) problems.push(`clock.templates: no file at ${templates}`)
  return { cfg, dir, templates, problems }
}

/** The minimap point (CSS pixels) that aims the camera at map tile (rx, ry): the isometric map drawn as a diamond. */
export function minimapPoint(mm, rx, ry) {
  return [mm.ax + mm.sx * (rx - ry) + (mm.ox ?? 0), mm.ay + mm.sy * (rx + ry) + (mm.oy ?? 0)]
}

/** A clock read is trusted when it is not before the last one and not more than maxJump game seconds after it. */
export function acceptRead(last, v, maxJump) {
  return num(v) && v >= last && v <= last + maxJump
}

/** Game seconds per frame from clock reads [{ frame, s }] (a least-squares line), or null with too few reads. */
export function gamePerFrame(reads) {
  if (reads.length < 3) return null
  const n = reads.length
  const mf = reads.reduce((a, r) => a + r.frame, 0) / n
  const ms = reads.reduce((a, r) => a + r.s, 0) / n
  let num_ = 0
  let den = 0
  for (const r of reads) {
    num_ += (r.frame - mf) * (r.s - ms)
    den += (r.frame - mf) ** 2
  }
  return den > 0 && num_ > 0 ? num_ / den : null
}

/**
 * The page clock scale that gives `speed` game seconds per video second. The game moves a fixed share of the page
 * clock, and each frame takes the same wall time to film, so game time per frame is in proportion to the scale.
 */
export function calibratedTs({ ts, gamePerFrame: gpf, speed, fps }) {
  return ts * (speed / fps) / gpf
}

/** The page clock scale for slow motion at `slowSpeed`, from the scale that gives `speed`. */
export const slowTs = (ts, speed, slowSpeed) => ts * slowSpeed / speed

/** A warning line when the measured speed is more than `tolerance` (a share) off the asked one, else null. */
export function speedOff(asked, measured, tolerance = 0.05) {
  const off = measured / asked - 1
  if (Math.abs(off) <= tolerance) return null
  return `played ${measured.toFixed(2)} game s per video s, asked ${asked}: ${Math.round(Math.abs(off) * 100)}% ${off > 0 ? 'fast' : 'slow'}`
}

/** The page clock scale to start a calibration from: the config's first guess for this DPR, else the nearest one. */
export function firstTs(cfg, dpr) {
  const guesses = Object.entries(cfg.speed?.firstTs ?? {}).map(([k, v]) => [Number(k), v]).filter(([k, v]) => k > 0 && v > 0)
  if (!guesses.length) return 0.5
  guesses.sort((a, b) => Math.abs(a[0] - dpr) - Math.abs(b[0] - dpr))
  return guesses[0][1]
}

/**
 * The game time as the clock reads give it, from `start`. A read is taken when acceptRead says so. When the Mac is busy
 * one frame can take long and the game jumps ahead more than maxJump; then three reads in a row that agree (not going
 * back, within maxJump of each other) are taken as the new time. A single stray read never is. `bad` counts the reads
 * not taken.
 */
export function clockTracker(start, maxJump) {
  let last = start
  let pending = []
  const t = {
    bad: 0,
    now: () => last,
    take(v) {
      if (acceptRead(last, v, maxJump)) { last = v; pending = []; return true }
      t.bad++
      if (!num(v) || v < last) return false
      pending = [...pending, v].slice(-3)
      const agree = pending.length === 3 && pending[1] >= pending[0] && pending[2] >= pending[1] && pending[2] - pending[0] <= maxJump
      if (!agree) return false
      t.bad--
      last = pending[2]
      pending = []
      return true
    },
  }
  return t
}
