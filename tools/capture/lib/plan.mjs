// Camera plans from a game track: where to aim, game second by game second. A track is
// { starts: { <side>: { x, y } }, deaths: [{ t, rx, ry, side?, name? }], seconds: [{ t, pos: { <side>: [[rx, ry], ...] } }] }
// in map tiles. A plan is [{ t, rx, ry, why }]: aim at (rx, ry) from game second t on. Ports of aim-side.py (one side's
// camera) and aim.py (both sides), down to Python's rounding, so the plans match the ones the first videos were filmed with.

const MOVE = 10 // re-aim only when the point moved more tiles than this
const WIN = 8 // deaths this many game seconds either side of now are the fight
const NEAR = 14 // a death this close to one of the side's units is that side's fight
const FRONT = 30 // two armies closer than this are the front

/** Python's round(): halves go to the even whole number. */
export function pyRound(v) {
  const f = Math.floor(v)
  const d = v - f
  if (d > 0.5) return f + 1
  if (d < 0.5) return f
  return f % 2 === 0 ? f : f + 1
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const centroid = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]

/** Problems of a track as plain lines. */
export function trackProblems(t) {
  const out = []
  if (!t?.starts || !Object.keys(t.starts).length) out.push('the track needs "starts": each side\'s start tile')
  if (!Array.isArray(t?.seconds) || !t.seconds.length) out.push('the track needs "seconds": where each side\'s objects are, each game second')
  if (t?.deaths != null && !Array.isArray(t.deaths)) out.push('"deaths" must be a list')
  return out
}

/** One aim per hold: re-aim after `hold` game s when the point moved, or at once when a fight starts. */
function holdAims(secs, point, hold) {
  const aims = []
  for (const s of secs) {
    const [p, why] = point(s)
    const aim = { t: s.t, rx: pyRound(p[0]), ry: pyRound(p[1]), why }
    if (!aims.length) { aims.push(aim); continue }
    const last = aims.at(-1)
    const held = s.t - last.t
    const moved = dist(p, [last.rx, last.ry])
    const urgent = why === 'fight' && last.why !== 'fight' && held >= 3
    if ((held >= hold && moved > MOVE) || urgent) aims.push(aim)
  }
  return aims
}

/** Each override replaces the plan from its game second on (a hold on a sell-off, say). */
export function applyOverrides(aims, overrides = []) {
  let out = aims
  for (const o of [...overrides].sort((a, b) => a.t - b.t)) out = [...out.filter((a) => a.t < o.t), o]
  return out
}

/** One side's camera: its fights, else its army on the march (3 or more units away from home), else its base. */
export function planSide(track, side, { hold = 12, overrides = [] } = {}) {
  const st0 = track.starts[side]
  if (!st0) throw new Error(`the track has no side "${side}" (sides: ${Object.keys(track.starts).join(', ')})`)
  const st = [st0.x, st0.y]
  const deaths = track.deaths ?? []
  const point = (s) => {
    const mine = s.pos[side] ?? []
    const near = deaths.filter((x) => Math.abs(x.t - s.t) <= WIN && x.t > 5 && mine.some((m) => dist([x.rx, x.ry], m) < NEAR)).map((x) => [x.rx, x.ry])
    if (near.length) return [centroid(near), 'fight']
    const away = mine.filter((m) => dist(m, st) > 20)
    if (away.length >= 3) {
      const far = Math.max(...away.map((m) => dist(m, st)))
      return [centroid(away.filter((m) => dist(m, st) > far * 0.6)), 'march']
    }
    return [st, 'base']
  }
  return applyOverrides(holdAims(track.seconds, point, hold), overrides)
}

/** One camera for the whole match: the fight, else the front, else the army furthest from home, else the bases in turn. */
export function planBoth(track, { hold = 12, overrides = [] } = {}) {
  const sides = Object.keys(track.starts)
  const deaths = track.deaths ?? []
  const home = (side) => [track.starts[side].x, track.starts[side].y]
  const point = (s) => {
    const near = deaths.filter((x) => Math.abs(x.t - s.t) <= WIN && x.t > 5).map((x) => [x.rx, x.ry])
    if (near.length) return [centroid(near), 'fight']
    let best = null
    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        for (const a of s.pos[sides[i]] ?? []) {
          for (const b of s.pos[sides[j]] ?? []) {
            const d = dist(a, b)
            if (!best || d < best.d) best = { d, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
          }
        }
      }
    }
    if (best && best.d < FRONT) return [best.p, 'front']
    let far = null
    for (const side of sides) {
      for (const p of s.pos[side] ?? []) {
        const d = dist(p, home(side))
        if (!far || d > far.d) far = { d, side }
      }
    }
    if (far && far.d > 20) {
      const pts = (s.pos[far.side] ?? []).filter((p) => dist(p, home(far.side)) > far.d * 0.6)
      return [centroid(pts), `march-${far.side}`]
    }
    const side = sides[Math.floor(s.t / 30) % sides.length]
    return [home(side), `base-${side}`]
  }
  return applyOverrides(holdAims(track.seconds, point, hold), overrides)
}

/** An override from the command line: "t:rx,ry" or "t:rx,ry:why", or a JSON object { t, rx, ry, why }. */
export function parseOverride(s) {
  const text = String(s).trim()
  if (text.startsWith('{')) {
    let o
    try { o = JSON.parse(text) } catch { o = null }
    if (o && [o.t, o.rx, o.ry].every(Number.isFinite)) return { t: o.t, rx: o.rx, ry: o.ry, why: o.why ?? 'override' }
  }
  const m = text.match(/^(\d+(?:\.\d+)?):(-?\d+),(-?\d+)(?::([\w-]+))?$/)
  if (!m) throw new Error(`override "${s}": write it as t:rx,ry or t:rx,ry:why (game second, map tile), e.g. 816:76,133:selloff`)
  return { t: Number(m[1]), rx: Number(m[2]), ry: Number(m[3]), why: m[4] ?? 'override' }
}
