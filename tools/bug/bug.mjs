#!/usr/bin/env node
// yt bug report "<what happened>" [--cmd "<the yt command>"] [--log <file>]
// yt bug list [--all]
// yt bug show <id>
// yt bug close <id> --commit <sha> [--note "<text>"]
// yt bug reopen <id>
// Foundation bugs found in a video folder. A video session records the bug here and carries on; it never edits the
// foundation. The reports sit in ~/.local/share/yt/bugs (YT_BUG_QUEUE changes it), outside every repo, so they
// survive with no foundation session open. The foundation lead lists them, fixes them and closes each one with the
// commit that fixed it. Secrets and private words are scrubbed before anything is written.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { videoMatchers } from '../cast/lib/redact.mjs'
import { privacyWords } from '../packaging/lib/check.mjs'
import { newId, queueDir, writeReport, readReport, listReports, closeReport, reopenReport } from './lib/queue.mjs'
import { scrubText } from './lib/scrub.mjs'

const LOG_LINES = 200
const LOG_BYTES = 20000

const die = (msg, code = 2) => { console.error(`yt bug: ${msg}`); process.exit(code) }

function flags(args, names) {
  const out = { _: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (names.includes(a)) {
      const v = args[++i]
      if (v === undefined) die(`${a} needs a value`)
      out[a.slice(2)] = v
    } else if (a === '--all') out.all = true
    else out._.push(a)
  }
  return out
}

const git = (...a) => { try { return execFileSync('git', ['-C', FOUNDATION_ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null } }
const tilde = (p) => (p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p)
const age = (id) => {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id)
  const mins = Math.max(0, Math.round((Date.now() - Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) / 60000))
  return mins < 60 ? `${mins}m` : mins < 2880 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`
}

function report(args) {
  const f = flags(args, ['--cmd', '--log'])
  const what = f._.join(' ').trim()
  if (!what) die('say what happened: yt bug report "<what happened>" [--cmd "<command>"] [--log <file>]')
  const dir = queueDir()
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch {}
  const config = loadConfig(root, { lenient: true }).config
  const pw = privacyWords(config, { root: root ?? process.cwd() })
  if (pw.problem) console.error(`yt bug: private words not checked (${pw.problem})`)
  const scrub = (t) => scrubText(t, { privacy: pw.words, config, matchers: videoMatchers({ root }).matchers })
  let log
  if (f.log) {
    try {
      const lines = fs.readFileSync(f.log, 'utf8').split('\n')
      log = scrub(lines.slice(-LOG_LINES).join('\n').slice(-LOG_BYTES))
    } catch (e) {
      console.error(`yt bug: could not read the log ${f.log} (${e.code ?? e.message}); the report is written without it`)
    }
  }
  const folder = root ?? process.cwd()
  const rep = writeReport(dir, {
    id: newId(),
    at: new Date().toISOString(),
    video: scrub(path.basename(folder)),
    videoDir: scrub(tilde(folder)),
    inVideoFolder: Boolean(root),
    what: scrub(what),
    ...(f.cmd ? { cmd: scrub(f.cmd) } : {}),
    ...(log !== undefined ? { log } : {}),
    foundation: { commit: git('rev-parse', '--short=10', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD') },
    node: process.versions.node,
  })
  console.log(`bug report saved: ${rep.id}`)
}

function list(args) {
  const f = flags(args, [])
  const rows = listReports(queueDir()).filter(r => f.all || r.status === 'open')
  if (!rows.length) return console.log(f.all ? 'no bug reports' : 'no open bug reports')
  for (const r of rows) console.log(`${r.id}  ${age(r.id).padStart(4)}  ${r.status === 'open' ? 'open  ' : 'closed'}  ${String(r.video ?? '').slice(0, 24).padEnd(24)}  ${r.what.split('\n')[0].slice(0, 80)}`)
  if (!f.all) console.log(`${rows.length} open. yt bug show <id> for the whole report.`)
}

function show(args) {
  const id = args[0]
  if (!id) die('yt bug show <id>')
  const r = readReport(queueDir(), id)
  const lines = [
    `id        ${r.id} (${r.status})`,
    `time      ${r.at}`,
    `video     ${r.videoDir ?? r.video}`,
    `foundation ${r.foundation?.commit ?? '?'} on ${r.foundation?.branch ?? '?'}`,
    ...(r.cmd ? [`command   ${r.cmd}`] : []),
    '',
    r.what,
    ...(r.log ? ['', '--- log ---', r.log] : []),
    ...(r.status === 'closed' ? ['', `fixed by ${r.fixedBy}${r.note ? `: ${r.note}` : ''}`] : []),
    ...(r.history?.length ? ['', `reopened ${r.history.length} time${r.history.length > 1 ? 's' : ''}; earlier fixes: ${r.history.map(h => h.fixedBy).join(', ')}`] : []),
  ]
  console.log(lines.join('\n'))
}

function close(args) {
  const f = flags(args, ['--commit', '--note'])
  const id = f._[0]
  if (!id || !f.commit) die('yt bug close <id> --commit <sha> [--note "<text>"]')
  const r = closeReport(queueDir(), id, { commit: f.commit, note: f.note })
  console.log(`closed ${r.id} with ${r.fixedBy.slice(0, 10)}`)
}

function reopen(args) {
  if (!args[0]) die('yt bug reopen <id>')
  const r = reopenReport(queueDir(), args[0])
  console.log(`reopened ${r.id}`)
}

const COMMANDS = { report, list, show, close, reopen }

export function main(argv) {
  const [cmd, ...rest] = argv
  if (!cmd || !Object.hasOwn(COMMANDS, cmd)) die(`usage: yt bug ${Object.keys(COMMANDS).join('|')} (yt bug --help for the details)`)
  try { COMMANDS[cmd](rest) } catch (e) { die(e.message, 1) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
