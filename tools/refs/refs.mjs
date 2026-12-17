#!/usr/bin/env node
// yt refs find [--query "<q>"]... [--lane] [--format long|shorts] [--out <dir>] [--refresh]
// yt refs fetch [--out <dir>] [--refresh]
// yt refs code [--calibrate] [--out <dir>]
// yt refs deep [--n 5] [--ids a,b] [--out <dir>] [--wait] [--collect] [--ask]
// yt refs report [--out <dir>]
// yt refs status [--out <dir>]
//
// A reference library of outlier videos, used from idea to cut.
//
// yt refs find     collect candidates, write the concept brief, then (run again) check scores and pick the sets
// yt refs fetch    wave 1 for every picked video the library lacks
// yt refs code     write coder briefs; run again to check and store answers
// yt refs deep     wave 2: yt rea on the chosen videos, in the background, heavy slot (two videos at once when a second
//                  slot is free); --wait reads in the foreground and exits at the end; both end with a reader brief per
//                  video; --collect writes deep.json per video and lists the ones still to read; --ask prints the ask only
// yt refs report   bars, ranges, groups; writes refs/report.md and refs/report.json
// yt refs status   what is fetched, coded, deep; stale rubric versions; which lane
//
// A CLI never starts an agent. Where a step needs one it writes a brief and stops; the lead starts the agent; the same
// command run again checks and stores the answer. The study (ids, titles, numbers, field values) is refs/ in the video
// folder, or --out <dir> outside one (not in git). The library of heavy per-video files is <output base>/_study/<id>/refs/.
// --refresh fetches again what the library already holds.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { findProjectRoot, loadConfigOrExit } from '../core/lib/project.mjs'
import { helpText } from '../yt/lib/dispatch.mjs'
import { codeRun } from './lib/coder.mjs'
import { deepAsk, deepCollect, deepRun, deepRunOne, deepStart, deepWait } from './lib/deep.mjs'
import { fetchAll } from './lib/fetch.mjs'
import { findRun } from './lib/finder.mjs'
import { IMAGE_FIELDS, imageMeasures } from './lib/image.mjs'
import { measureText, staleFields, writeMeasures } from './lib/measures.mjs'
import { refsConfig, studyDir } from './lib/paths.mjs'
import { readRecord } from './lib/records.mjs'
import { reportRun } from './lib/report.mjs'
import { statusLines, statusOf } from './lib/status.mjs'
import { transcribe } from './lib/transcript.mjs'

export const SUBCOMMANDS = ['find', 'fetch', 'code', 'deep', 'report', 'status']

/** Flags of find: --query (repeatable), --lane, --format long|shorts, --out, --refresh. */
export function parseFind(argv) {
  const args = { query: [], lane: false, refresh: false, format: 'long', out: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--query') args.query.push(value())
    else if (a === '--format') args.format = value()
    else if (a === '--out') args.out = value()
    else if (a === '--lane') args.lane = true
    else if (a === '--refresh') args.refresh = true
    else throw new Error(`yt refs find: unknown flag "${a}"`)
  }
  if (!['long', 'shorts'].includes(args.format)) throw new Error(`--format must be long or shorts, not "${args.format}"`)
  return args
}

/** Flags of fetch: --out, --refresh. */
export function parseFetch(argv) {
  const args = { out: null, refresh: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--out needs a value')
      args.out = argv[++i]
    } else if (a === '--refresh') args.refresh = true
    else throw new Error(`yt refs fetch: unknown flag "${a}"`)
  }
  return args
}

/** Flags of code: --calibrate, --out. */
export function parseCode(argv) {
  const args = { out: null, calibrate: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--out needs a value')
      args.out = argv[++i]
    } else if (a === '--calibrate') args.calibrate = true
    else throw new Error(`yt refs code: unknown flag "${a}"`)
  }
  return args
}

/** Flags of deep: --n, --ids a,b, --out, --wait, --collect, --ask; internal: --run a,b (the detached child), --run-one id. */
export function parseDeep(argv) {
  const args = { n: null, ids: null, out: null, run: null, runOne: null, wait: false, collect: false, ask: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--n') {
      const n = Number(value())
      if (!Number.isInteger(n) || n < 1) throw new Error('--n must be a whole number')
      args.n = n
    } else if (a === '--ids') args.ids = value().split(',').filter(Boolean)
    else if (a === '--run') args.run = value().split(',').filter(Boolean)
    else if (a === '--run-one') args.runOne = value()
    else if (a === '--wait') args.wait = true
    else if (a === '--out') args.out = value()
    else if (a === '--collect') args.collect = true
    else if (a === '--ask') args.ask = true
    else throw new Error(`yt refs deep: unknown flag "${a}"`)
  }
  return args
}

/** Flags of report: --out. */
export function parseReport(argv) {
  const args = { out: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--out needs a value')
      args.out = argv[++i]
    } else throw new Error(`yt refs report: unknown flag "${argv[i]}"`)
  }
  return args
}

/** The measure step of fetch: the text measures, then the image measures. tools: seams for ocr, face, magick (tests). */
export function makeMeasure(set, { config, refresh = false, tools = {} }) {
  const multiples = new Map(['proven', 'trending'].flatMap((k) => (set[k] ?? []).map((r) => [r.id, r.multiple ?? r.ratio ?? null])))
  const aiNames = refsConfig(config).aiNames
  const controls = new Set((set.controls ?? []).map((r) => r.id))
  const laneOf = new Map(['proven', 'trending'].flatMap((k) => (set[k] ?? []).map((r) => [r.id, k])))
  return async (id, vdir, snap, { refetched = false } = {}) => {
    const t = readRecord(path.join(vdir, 'transcript.json'), { kind: 'transcript' })
    measureText(vdir, snap, t, { multiple: multiples.get(id) ?? null, aiNames, refresh: refresh || refetched })
    // A control has no sprites: it gets the thumb fields only.
    const lane = controls.has(id) ? 'control' : (laneOf.get(id) ?? snap?.lane)
    const ids = lane === 'control' ? IMAGE_FIELDS.filter((f) => f.startsWith('thumb_')) : IMAGE_FIELDS
    const only = staleFields(vdir, ids, { refresh: refresh || refetched })
    if (only.length) writeMeasures(vdir, await imageMeasures(vdir, snap, { ...tools, only, lane, config }))
  }
}

export async function main(args) {
  const sub = args[0]
  if (!sub) {
    console.error(helpText('refs/refs.mjs'))
    process.exit(2)
  }
  if (!SUBCOMMANDS.includes(sub)) {
    console.error(`yt refs: unknown subcommand "${sub}". Subcommands: ${SUBCOMMANDS.join(', ')}`)
    process.exit(2)
  }
  if (sub === 'find') {
    const flags = parseFind(args.slice(1))
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    const { lines } = await findRun({ root, out: flags.out, config, args: flags })
    for (const l of lines) console.log(l)
    return
  }
  if (sub === 'fetch') {
    const flags = parseFetch(args.slice(1))
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    const dir = studyDir({ root, out: flags.out })
    const set = readRecord(path.join(dir, 'set.json'), { kind: 'set' })
    if (!set) throw new Error(`yt refs fetch: no set.json in ${dir}; run yt refs find until it picks the set`)
    const measure = makeMeasure(set, { config, refresh: flags.refresh })
    const r = await fetchAll(set, { config, root, refresh: flags.refresh, deps: { transcribe: (id, vdir, o) => transcribe(id, vdir, { ...o, config }), measure } })
    if (r.failed) process.exitCode = 1
    return
  }
  if (sub === 'code') {
    const flags = parseCode(args.slice(1))
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    const { state, lines } = await codeRun({ root, out: flags.out, config, calibrate: flags.calibrate })
    for (const l of lines) console.log(l)
    if (state === 'briefs') console.log('Start the yt:refs-coder agent with each brief above, then run this command again.')
    return
  }
  if (sub === 'report') {
    const flags = parseReport(args.slice(1))
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    for (const l of reportRun({ root, out: flags.out, config }).lines) console.log(l)
    return
  }
  if (sub === 'deep') {
    const flags = parseDeep(args.slice(1))
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    if (flags.runOne) {
      if (!deepRunOne({ id: flags.runOne, root, config })) process.exitCode = 1
      return
    }
    if (flags.run) {
      const r = await deepRun({ ids: flags.run, root, config })
      if (r.failed.length) process.exitCode = 1
      return
    }
    if (flags.wait) {
      const r = await deepWait({ root, out: flags.out, config, flags })
      if (r.failed.length) process.exitCode = 1
      return
    }
    if (flags.collect) {
      for (const l of (await deepCollect({ root, out: flags.out, config, flags })).lines) console.log(l)
      return
    }
    if (flags.ask) {
      const set = readRecord(path.join(studyDir({ root, out: flags.out }), 'set.json'), { kind: 'set' })
      if (!set) throw new Error('yt refs deep: no set.json; run yt refs find until it picks the set')
      console.log(deepAsk(set, refsConfig(config)))
      return
    }
    for (const l of deepStart({ root, out: flags.out, config, flags }).lines) console.log(l)
    return
  }
  if (sub === 'status') {
    const flags = parseReport(args.slice(1)) // only --out
    const root = findProjectRoot(process.cwd()) ?? null
    const { config } = loadConfigOrExit(root, 'yt refs')
    for (const l of statusLines(statusOf({ root, out: flags.out, config }))) console.log(l)
    return
  }
  console.error(`yt refs ${sub}: not built yet`)
  process.exit(2)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(/^yt refs/.test(e.message) ? e.message : `yt refs: ${e.message}`)
    process.exit(1)
  })
}
