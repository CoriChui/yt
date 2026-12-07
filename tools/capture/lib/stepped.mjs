// A page that animates (a game, a chart, a demo) filmed on its own clock: nothing moves between two frames unless the capture
// steps it, so a slow screenshot can't change the speed and the same seed gives the same clip. Pure parts and the page script.
import path from 'node:path'

const problem = (at, msg) => `${at}: ${msg}`
const ACTIONS = ['down', 'up', 'press', 'eval']

/** Problems of a shots file as plain lines: { base?, width?, height?, fps?, tick?, seed?, style?, before?, shots: [...] }. */
export function shotsProblems(spec) {
  if (!spec || typeof spec !== 'object' || !Array.isArray(spec.shots) || !spec.shots.length) return ['the shots file needs "shots", a list']
  const out = []
  const ids = new Set()
  for (const [i, s] of spec.shots.entries()) {
    const at = `shot ${i + 1}${s?.id ? ` "${s.id}"` : ''}`
    if (!/^[a-z0-9][a-z0-9-]*$/.test(s?.id ?? '')) out.push(problem(at, 'needs an id of small letters, digits and dashes'))
    if (ids.has(s?.id)) out.push(problem(at, 'is there twice'))
    ids.add(s?.id)
    if (typeof s?.url !== 'string') out.push(problem(at, 'needs a url'))
    else if (!localUrl(spec.base, s.url)) out.push(problem(at, 'the page must be on this Mac (a file, 127.0.0.1 or localhost)'))
    if (!(s?.seconds > 0 && s.seconds <= 600)) out.push(problem(at, 'needs seconds, over 0 and at most 600'))
    for (const a of s?.actions ?? []) if (!(a?.t >= 0) || !ACTIONS.some((k) => typeof a[k] === 'string')) out.push(problem(at, `an action needs t and one of ${ACTIONS.join(', ')}`))
  }
  return out
}

/** The full address of a shot's page, or null when it is not a page on this Mac. */
export function localUrl(base, url) {
  try {
    const u = new URL(url, base ?? undefined)
    return u.protocol === 'file:' || ['127.0.0.1', 'localhost'].includes(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

/** How many ticks to step before each output frame: `speed` times real speed, whole ticks, none lost over the clip. */
export function ticksPerFrame(frames, { fps, tick = 60, speed = 1 }) {
  return Array.from({ length: frames }, (_, i) => Math.round(((i + 1) * tick * speed) / fps) - Math.round((i * tick * speed) / fps))
}

/** Why the frames can't be a real clip, as one line, or null. hashes: one per frame. */
export function frameProblem(hashes, minDifferent = 0.1) {
  const n = new Set(hashes).size
  const need = Math.max(2, Math.ceil(hashes.length * minDifferent))
  return hashes.length > 1 && n < need ? `only ${n} of ${hashes.length} frames differ (at least ${need} expected): the page is frozen or black` : null
}

/** Put into the page before anything of its own runs: a seeded Math.random, and a clock that only __step moves. */
export function clockScript(seed, tick) {
  let r = seed | 0
  Math.random = () => {
    r = (r + 0x6d2b79f5) | 0
    let t = Math.imul(r ^ (r >>> 15), 1 | r)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  let now = 0
  let queue = []
  let id = 0
  const day = 1.7e12
  performance.now = () => now
  Date.now = () => day + now
  window.requestAnimationFrame = (f) => (queue.push([++id, f]), id)
  window.cancelAnimationFrame = (k) => { queue = queue.filter((x) => x[0] !== k) }
  // timers and loading stay real, so the page can still fetch what it needs
  window.__step = (n) => {
    for (let i = 0; i < n; i++) {
      now += 1000 / tick
      const run = queue
      queue = []
      for (const [, f] of run) f(now)
    }
  }
}

/** The cues of a shot's log: [{ t, name, gainDb }]. log: one entry per frame, each null, a name, or a list of names or { name, gainDb }. */
export function cuesOf(log, fps) {
  return log.flatMap((e, i) => [e].flat().filter(Boolean).map((c) => (typeof c === 'string' ? { name: c } : c)).filter((c) => typeof c.name === 'string')
    .map((c) => ({ t: i / fps, name: c.name, gainDb: Number(c.gainDb ?? 0) })))
}

/** The cues mixed into one track: Float32Array, never over peakDb. sounds: Map name -> Float32Array. A cue with no sound is in `missing`. */
export function mixCues(cues, sounds, { seconds, rate, peakDb = -1 }) {
  const out = new Float32Array(Math.round(seconds * rate))
  const missing = new Set()
  for (const c of cues) {
    const s = sounds.get(c.name)
    if (!s) {
      missing.add(c.name)
      continue
    }
    const g = 10 ** (c.gainDb / 20)
    const at = Math.round(c.t * rate)
    for (let i = 0; i < s.length && at + i < out.length; i++) out[at + i] += s[i] * g
  }
  let peak = 0
  for (const x of out) peak = Math.max(peak, Math.abs(x))
  const cap = 10 ** (peakDb / 20)
  if (peak > cap) for (let i = 0; i < out.length; i++) out[i] *= cap / peak
  return { samples: out, missing: [...missing] }
}

export const steppedDir = (config) => path.join(config.paths.output, 'stepped')
