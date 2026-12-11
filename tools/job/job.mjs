#!/usr/bin/env node
// yt job run [--heavy] [--capture <name>] --owner <tag> [--name <n>] [--log <file>] [--wait-capture <min>] [--no-load-check] -- <cmd...>
// yt job list [--json]
// yt job stop <id|name> --owner <tag>
// One guard for any long job, hand scripts included. `run` takes a heavy slot (--heavy: at most two heavy jobs on the
// machine, one render) and, with --capture <name>, an exclusive lock on that capture so two helpers never film or restart
// the same one (it fails at once when busy, or waits with --wait-capture). It runs the command at utility priority and
// always writes a start line and an end line (exit code, signal, duration) to jobs.log in the current folder (or --log),
// also when the command fails or is killed. `list` shows running jobs with owner and age, and stale locks from dead pids.
// `stop` stops one job and only with the owner tag it was started with.
import { listJobs, runJob, stopJob } from './lib/job.mjs'

const die = (m, c = 2) => { console.error(`yt job: ${m}`); process.exit(c) }
const [sub, ...rest] = process.argv.slice(2)

function parse(args, valued, bool) {
  const o = { _: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') { o.cmd = args.slice(i + 1); break }
    if (valued.includes(a)) { if (args[i + 1] === undefined) die(`${a} needs a value`); o[a.slice(2)] = args[++i] } else if (bool.includes(a)) o[a.slice(2)] = true
    else if (a.startsWith('--')) die(`unknown flag ${a}`)
    else o._.push(a)
  }
  return o
}

if (sub === 'run') {
  const o = parse(rest, ['--owner', '--name', '--capture', '--log', '--wait-capture'], ['--heavy', '--no-load-check'])
  if (!o.owner) die('--owner <tag> is required (who starts it; stopping needs the same tag)')
  if (!o.cmd?.length) die('give the command after --, for example: yt job run --heavy --owner editor-c134 -- ./render.sh')
  const code = await runJob({ name: o.name, owner: o.owner, cmd: o.cmd, capture: o.capture || null, heavy: !!o.heavy, waitCapture: Number(o['wait-capture'] || 0) * 60000, logFile: o.log, loadCheck: !o['no-load-check'] })
  process.exit(code)
} else if (sub === 'list') {
  const o = parse(rest, [], ['--json'])
  const r = listJobs()
  if (o.json) console.log(JSON.stringify(r, null, 2))
  else {
    if (!r.jobs.length) console.log('no jobs running')
    for (const j of r.jobs) console.log(`${j.alive ? 'running' : 'STALE  '}  ${j.id}  owner ${j.owner}  ${j.kind}${j.capture ? ` ${j.capture}` : ''}  age ${j.ageSec}s  pid ${j.pid}  ${j.cmd.join(' ').slice(0, 80)}${j.alive ? '' : `  (runner pid ${j.pid} is gone; yt job stop ${j.id} --owner ${j.owner})`}`)
    for (const s of r.staleLocks) console.log(`stale ${s.kind}: ${s.lock} (pid ${s.pid} gone, ${s.what}); the next job takes it over`)
  }
} else if (sub === 'stop') {
  const o = parse(rest, ['--owner'], [])
  if (!o._[0]) die('usage: yt job stop <id|name> --owner <tag>')
  const r = stopJob(o._[0], o.owner)
  console.log(r.message)
  process.exit(r.ok ? 0 : 1)
} else {
  die('usage: yt job run|list|stop (see yt job run --help)')
}
