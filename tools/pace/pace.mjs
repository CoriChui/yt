#!/usr/bin/env node
// yt pace                                          the three paces with what each means, the video's pick and the lead's
// yt pace --pick <fast|medium|slow> --because "<one reason>"   the same, with the lead's recommendation shown
// yt pace set <fast|medium|slow> --words "<the owner's words>" the owner's pick: pace and paceWhy in video.json
// yt pace clear                                    forget the pick (the story check warns and uses medium again)
// Asked at the storyboard stop, beside the story brief (docs/how-to/pick-the-pace.md). The pick is the owner's.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { PACE_LEVELS, resolvePace } from '../core/lib/pace.mjs'
import { validate } from '../core/lib/validate.mjs'
import { localDate } from '../core/lib/local-date.mjs'

const USAGE = 'usage: yt pace [--pick <fast|medium|slow> --because "<why>"] | set <fast|medium|slow> --words "<the owner\'s words>" | clear'

const opt = (args, name) => {
  const i = args.indexOf(name)
  return i >= 0 ? String(args[i + 1] ?? '') : null
}

/** The text the lead shows the owner: every level in full, the lead's pick marked, the current state. */
export function paceMenu(config, { pick = null, because = null } = {}) {
  const levels = config.story?.paces?.levels ?? {}
  const cur = resolvePace(config)
  const lines = ['Pick how fast this video cuts:']
  for (const id of PACE_LEVELS) {
    const t = levels[id]?.thresholds ?? {}
    lines.push(`  ${id.padEnd(6)} ${levels[id]?.meaning ?? ''}${pick === id ? '   <- the lead\'s pick' : ''}`)
    if (t.shotMedianMaxSec) lines.push(`         check: median shot over ${t.shotMedianMaxSec} s warns${t.shortShotMinPct ? `; under ${t.shortShotMinPct}% of shots below 2 s warns` : ''}`)
  }
  if (pick) lines.push(`The lead's pick: ${pick}${because ? `, because ${because}` : ''}.`)
  lines.push(cur.set ? `Picked now: ${cur.level}${cur.why ? ` (${cur.why})` : ''}.` : `Not picked yet: the story check warns and uses ${cur.level}.`)
  return lines
}

export function main(argv, { cwd = process.cwd(), env = process.env, log = console.log, now = Date.now() } = {}) {
  const fail = (msg, code = 1) => Object.assign(new Error(msg), { exit: code })
  const root = resolveProjectRoot({ cwd, env })
  if (!root) throw fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt pace')
  const sub = argv[0]
  if (!sub || sub.startsWith('--')) {
    const pick = opt(argv, '--pick')
    if (pick !== null && !PACE_LEVELS.includes(pick)) throw fail(USAGE, 2)
    for (const l of paceMenu(config, { pick, because: opt(argv, '--because')?.trim() || null })) log(l)
    return
  }
  const file = join(root, 'video.json')
  if (!existsSync(file)) throw fail('no video.json here')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  if (sub === 'clear') {
    delete raw.pace
    delete raw.paceWhy
    writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`)
    log('pace: cleared; the story check warns and uses medium until the owner picks')
    return
  }
  if (sub !== 'set') throw fail(USAGE, 2)
  const level = argv[1]
  const words = opt(argv, '--words')?.trim()
  if (!PACE_LEVELS.includes(level)) throw fail(USAGE, 2)
  if (!words) throw fail('the pick is the owner\'s: yt pace set <fast|medium|slow> --words "<their words>"')
  raw.pace = level
  raw.paceWhy = `owner, ${localDate(now)}: "${words}"`
  const bad = validate('video', raw)
  if (bad.length) throw fail(bad.slice(0, 4).join('\n'))
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`)
  log(`pace is ${level} (${raw.paceWhy})`)
  log('check it with: yt cut story')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(`yt pace: ${e.message}`)
    process.exit(e.exit ?? 1)
  }
}
