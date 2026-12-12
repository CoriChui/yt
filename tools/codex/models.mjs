#!/usr/bin/env node
// yt models
//   Each model step's order of backends (config models.<step>), the backend it used last in this video, and any backend
//   that is out of its usage limit until its reset time.
// yt models use codex|default|auto
//   Writes the order for every step into this video's video.json. codex: Codex first, default second. default: the other
//   way. auto: Codex first for the judge-type steps (judge, spokenJudge, critic, beatChecker, agePanel), default first for the rest.
// yt models out <codex|default> [--until <time>]
//   Marks a backend out by hand (say, the lead session hit its limit), until that time or for 30 minutes.
// yt models back <codex|default>
//   Clears an out mark, so the next call tries that backend again.
// See docs/how-to/use-codex.md.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { STEPS, clearOut, clock, lastUsed, markOut, orderForMode, outNow, routeOf } from './lib/route.mjs'

const USAGE = 'usage: yt models\n       yt models use codex|default|auto\n       yt models out <codex|default> [--until <time>]\n       yt models back <codex|default>'
const BACKENDS = ['codex', 'default']

class Usage extends Error {}

function project(cwd = process.cwd()) {
  const root = resolveProjectRoot({ cwd, env: process.env })
  try {
    return { root, config: loadConfig(root ?? null, { lenient: true }).config }
  } catch {
    return { root, config: loadConfig(null).config }
  }
}

const name = (s) => (s.backend === 'codex' && s.model ? `codex (${s.model})` : s.backend)

/** The lines yt models prints. */
export function show({ root, config, out = console.log }) {
  const steps = [...Object.keys(STEPS), ...Object.keys(config.models ?? {}).filter((s) => !STEPS[s])]
  for (const s of steps) {
    const order = routeOf(config, s)
    const last = lastUsed(root, s)
    const lastText = last ? `, last ${last.backend}${last.model ? ` (${last.model})` : ''} at ${clock(last.at)}` : ''
    out(`${s}: ${order.map((x) => `${name(x)}${x.out ? ' [out]' : ''}`).join(' > ')}${lastText}`)
  }
  for (const b of BACKENDS) {
    const o = outNow(b)
    if (o) out(`${b} is out of its limit until ${clock(o.until)}${o.known ? '' : ' (no reset time given, a guess)'}`)
  }
}

/** Writes the models block for a mode into video.json. Returns the new block. */
export function use(root, mode) {
  if (!root) throw new Usage('yt models use runs in a video folder (no video.json here or above)')
  const file = join(root, 'video.json')
  const local = JSON.parse(readFileSync(file, 'utf8'))
  let models
  try {
    models = { ...(local.models ?? {}), ...orderForMode(mode) }
  } catch (e) {
    throw new Usage(e.message)
  }
  const next = { ...local, models }
  const bad = validate('video', next)
  if (bad.length) throw new Error(bad.join('\n'))
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
  return models
}

function untilOf(text) {
  if (!text) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (m) {
    const now = new Date()
    const d = new Date(now)
    d.setHours(Number(m[1]), Number(m[2]), 0, 0)
    if (d <= now) d.setDate(d.getDate() + 1)
    return d.toISOString()
  }
  const d = new Date(text)
  if (Number.isNaN(d.getTime())) throw new Usage(`--until ${text}: give HH:MM or a date and time`)
  return d.toISOString()
}

export function main(argv, { cwd = process.cwd(), out = console.log } = {}) {
  const [sub, ...rest] = argv
  const { root, config } = project(cwd)
  if (!sub) return show({ root, config, out })
  if (sub === 'use') {
    if (rest.length !== 1) throw new Usage(USAGE)
    use(root, rest[0])
    out(`wrote models for every step in video.json (${rest[0]})`)
    return show({ root, config: project(cwd).config, out })
  }
  if (sub === 'out' || sub === 'back') {
    const b = rest[0]
    if (!BACKENDS.includes(b)) throw new Usage(USAGE)
    if (sub === 'back') {
      clearOut(b)
      return out(`${b} is back: the next call tries it`)
    }
    const i = rest.indexOf('--until')
    const until = markOut(b, { resetAt: i > 0 ? untilOf(rest[i + 1]) : null, message: 'marked out by hand' })
    return out(`${b} is out until ${clock(until)}`)
  }
  throw new Usage(USAGE)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(e instanceof Usage ? (e.message === USAGE ? USAGE : `yt models: ${e.message}\n${USAGE}`) : `yt models: ${e.message}`)
    process.exit(e instanceof Usage ? 2 : 1)
  }
}
