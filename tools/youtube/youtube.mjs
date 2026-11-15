#!/usr/bin/env node
// yt youtube login                          browser login for the channel; the refresh token goes to the Keychain
// yt youtube whoami                         the channel this login belongs to
// yt youtube stats [<videoId>]              views, likes, comments and privacy of one video or of every upload
// yt youtube retention <videoId>            views, watch time and the retention curve (YouTube Analytics)
// yt youtube reach <videoId>                traffic sources, and impressions with click rate from the reach reports
// yt youtube reports list | fetch <reportType|jobId> | create <reportType>
//                                           the daily report files (Reporting API); create lists the jobs first and
//                                           refuses a duplicate
// yt youtube set-title <videoId> [title]    in a video folder the default is packaging/upload.json's title
// yt youtube set-description <videoId> [file]   default: upload.json's description file
// yt youtube set-thumbnail <videoId> [file]     default: upload.json's thumbnail (png or jpeg, 2 MB at most)
// yt youtube set-captions <videoId> <file> [--language en] [--name <track name>]
// yt youtube set-privacy <videoId> private|unlisted|public
//
// Reads run freely; in a video folder each also writes <output>/build/youtube/<read>.json. A set-* command shows the
// exact change, then asks y/N on a terminal: no flag or env var answers for the owner, and with no terminal it refuses.
// Privacy changes only a private or unlisted video. Nothing here uploads; the owner uploads in YouTube Studio.
// Secrets stay in the Keychain (account agentdevlog) and go out only as headers. Data API units are counted in
// ~/Library/Caches/yt/youtube/quota.json, with a warning above 80% of the 10,000 a day.
// See docs/how-to/use-the-youtube-api.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { youtubeClient } from './lib/client.mjs'
import { confirm, NO_TTY } from './lib/confirm.mjs'
import { runLogin } from './lib/login.mjs'
import { ledgerFile } from './lib/quota.mjs'
import { reach, reportsCreatePlan, reportsFetch, reportsList, retention, stats, whoami } from './lib/reads.mjs'
import { planCaptions, planDescription, planPrivacy, planThumbnail, planTitle } from './lib/writes.mjs'

const USAGE = 'usage: yt youtube login | whoami | stats [<videoId>] | retention <videoId> | reach <videoId> | reports list|fetch|create ... | set-title|set-description|set-thumbnail|set-captions|set-privacy <videoId> ...; yt youtube --help for more'

const fail = (msg) => {
  console.error(`yt youtube: ${String(msg).replace(/\s*\n\s*/g, ' ')}`)
  process.exit(1)
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
function videoId(v) {
  if (!v) fail(`a video id is needed; ${USAGE}`)
  if (!VIDEO_ID.test(v)) fail(`"${v}" is not a video id (11 letters, digits, - or _, from the video's link)`)
  return v
}

/** The video folder, when run in one: { root, config } or null. */
function project() {
  let root = null
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  } catch {
    return null
  }
  if (!root) return null
  return { root, config: loadConfigOrExit(root, 'yt youtube').config }
}

const reportsDir = () => path.join(os.homedir(), 'Library', 'Caches', 'yt', 'youtube', 'reports')
const buildDir = (p) => path.join(p.config.paths.output, 'build', 'youtube')

function writeRead(p, name, data) {
  if (!p) return
  const file = path.join(buildDir(p), `${name}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...data }, null, 2) + '\n')
  console.log(`wrote ${file}`)
}

function flags(args, valued) {
  const opt = {}
  const pos = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (valued.includes(a)) {
      if (args[i + 1] === undefined) fail(`${a} needs a value`)
      opt[a] = args[++i]
    } else if (a.startsWith('--')) fail(`unknown option ${a}; ${USAGE}`)
    else pos.push(a)
  }
  return { opt, pos }
}

function uploadAnswers(p, what) {
  if (!p) fail(`give the ${what}, or run it in a video folder with packaging/upload.json`)
  const file = path.join(p.root, 'packaging', 'upload.json')
  if (!fs.existsSync(file)) fail(`give the ${what}; there is no packaging/upload.json in ${p.root}`)
  try {
    return { upload: JSON.parse(fs.readFileSync(file, 'utf8')), dir: path.dirname(file) }
  } catch (e) {
    return fail(`could not read ${file}: ${e.message}`)
  }
}

const client = () => youtubeClient({ ledger: ledgerFile(), warn: (m) => console.error(`warning: ${m}`) })
const print = (r) => r.lines.forEach((l) => console.log(l))

const READS = {
  async whoami(args, p) {
    if (args.length) fail('whoami takes no arguments')
    const r = await whoami(client())
    print(r)
    writeRead(p, 'whoami', r.data)
  },
  async stats(args, p) {
    if (args.length > 1) fail('stats takes at most one video id')
    const id = args[0] ? videoId(args[0]) : null
    const r = await stats(client(), id)
    print(r)
    writeRead(p, id ? `stats-${id}` : 'stats', r.data)
  },
  async retention(args, p) {
    const id = videoId(args[0])
    const r = await retention(client(), id)
    print(r)
    writeRead(p, `retention-${id}`, r.data)
  },
  async reach(args, p) {
    const id = videoId(args[0])
    const r = await reach(client(), id, { cacheDir: reportsDir() })
    print(r)
    writeRead(p, `reach-${id}`, r.data)
  },
}

async function reports([sub, which, ...rest], p) {
  if (rest.length) fail(USAGE)
  const c = client()
  if (sub === 'list') {
    const r = await reportsList(c)
    print(r)
    return writeRead(p, 'reports', r.data)
  }
  if (sub === 'fetch') {
    if (!which) fail('reports fetch needs a report type or a job id; yt youtube reports list shows them')
    return print(await reportsFetch(c, which, { outDir: reportsDir() }))
  }
  if (sub === 'create') {
    if (!which) fail('reports create needs a report type, such as channel_reach_basic_a1')
    if (!process.stdin.isTTY) fail(NO_TTY)
    return change(await reportsCreatePlan(c, which), p, { command: 'reports create', video: null })
  }
  fail('reports takes list, fetch <reportType|jobId> or create <reportType>')
}

/** Shows the change, asks, applies on a yes, and logs it in the video folder. */
async function change(plan, p, what) {
  print(plan)
  if (!(await confirm())) {
    console.log('not changed')
    return
  }
  await plan.apply()
  console.log('done')
  if (p) {
    const file = path.join(buildDir(p), 'writes.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...what, change: plan.lines }) + '\n')
  }
}

const WRITES = {
  async 'set-title'([id, ...words], p) {
    const title = words.length ? words.join(' ') : uploadAnswers(p, 'title').upload.title
    return [planTitle, title]
  },
  async 'set-description'([id, file, ...rest], p) {
    if (rest.length) fail(USAGE)
    let f = file
    if (!f) {
      const { upload, dir } = uploadAnswers(p, 'description file')
      f = path.resolve(dir, upload.description ?? 'description.md')
    }
    if (!fs.existsSync(f)) fail(`no description file ${path.resolve(f)}`)
    return [planDescription, fs.readFileSync(f, 'utf8')]
  },
  async 'set-thumbnail'([id, file, ...rest], p) {
    if (rest.length) fail(USAGE)
    let f = file
    if (!f) {
      const { upload, dir } = uploadAnswers(p, 'thumbnail file')
      f = path.resolve(dir, upload.thumbnail ?? 'thumbnail.png')
    }
    return [planThumbnail, f]
  },
  async 'set-captions'(args) {
    const { opt, pos } = flags(args, ['--language', '--name'])
    if (pos.length !== 2) fail('set-captions needs a video id and a caption file')
    return [(c, id, f) => planCaptions(c, id, f, { language: opt['--language'] ?? 'en', name: opt['--name'] ?? '' }), pos[1]]
  },
  async 'set-privacy'([id, target, ...rest]) {
    if (!target || rest.length) fail('set-privacy needs a video id and private, unlisted or public')
    return [planPrivacy, target]
  },
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (!cmd) {
    console.error(USAGE)
    process.exit(0)
  }
  if (cmd === 'login') {
    if (args.length) fail('login takes no arguments')
    return runLogin()
  }
  const p = project()
  if (Object.hasOwn(READS, cmd)) return READS[cmd](args, p)
  if (cmd === 'reports') return reports(args, p)
  if (Object.hasOwn(WRITES, cmd)) {
    const id = videoId(args[0])
    // the owner's yes is typed on a terminal; with none, stop before reading anything
    if (!process.stdin.isTTY) fail(`${NO_TTY}. Nothing was changed.`)
    const [plan, value] = await WRITES[cmd](args, p)
    return change(await plan(client(), id, value), p, { command: cmd, video: id })
  }
  if (/^(upload|insert|publish)/.test(cmd)) fail('yt never uploads or publishes; the owner uploads in YouTube Studio')
  fail(`unknown command ${cmd}; ${USAGE}`)
}

main().catch((e) => fail(e?.message ?? e))
