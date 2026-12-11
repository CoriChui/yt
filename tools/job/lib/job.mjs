// The pieces of `yt job`: where the records live, the capture lock, the jobs log, and running one command under them.
// A job record is one JSON file per running job under the jobs folder, written when the job starts and removed when it
// ends. The runner is the process that holds the heavy slot and the capture lock, so a runner that dies for good frees
// both (a dead pid is taken over) and leaves a record that `yt job list` shows as stale.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { acquireHeavySlot, heavyDir } from '../../core/lib/heavy-lock.mjs'
import { pidAlive, sleepMs, tryTake } from '../../core/lib/render-lock.mjs'

const ORPHAN_MS = 2 * 3600 * 1000
const GRACE_MS = 10000
const SIGNUM = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15, SIGKILL: 9 }

/** Folders: jobs and capture locks sit beside the heavy slots, so one YT_HEAVY_LOCK moves all of them (tests do that). */
export function jobDirs(env = process.env, home = os.homedir()) {
  const base = path.dirname(heavyDir(env, home))
  return { heavy: heavyDir(env, home), jobs: env.YT_JOB_DIR || path.join(base, '.jobs'), captures: env.YT_CAPTURE_LOCK || path.join(base, '.capture-locks') }
}

const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'job'
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

/** Appends one JSON line to the jobs log. Never throws: a log that cannot be written must not hide the job's result. */
export function logLine(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, `${JSON.stringify(obj)}\n`)
  } catch (e) {
    process.stderr.write(`yt job: could not write ${file}: ${e.message}\n`)
  }
}

/** Takes the exclusive capture lock `name`, or returns { busy } naming who holds it. Waits only when `waitMs` > 0. */
export function takeCapture(name, owner, { dir, env = process.env, alive = pidAlive, wait = sleepMs, waitMs = 0, log = () => {} } = {}) {
  const base = dir ?? jobDirs(env).captures
  fs.mkdirSync(base, { recursive: true })
  const lock = path.join(base, safe(name))
  let waited = 0
  for (;;) {
    const said = { what: `capture ${name}, owner ${owner}`, who: '' }
    const release = tryTake(lock, { env: {}, alive, orphanMs: ORPHAN_MS, log, said, heldEnv: 'YT_NO_SUCH_HELD' })
    if (release) return { release }
    if (waited >= waitMs) return { busy: said.who }
    wait(2000)
    waited += 2000
  }
}

/** Running jobs (record plus alive flag) and stale locks (a slot or capture lock whose pid is gone). */
export function listJobs({ env = process.env, alive = pidAlive } = {}) {
  const d = jobDirs(env)
  const now = Date.now()
  const jobs = []
  for (const f of fs.existsSync(d.jobs) ? fs.readdirSync(d.jobs) : []) {
    if (!f.endsWith('.json')) continue
    const r = readJson(path.join(d.jobs, f))
    if (r) jobs.push({ ...r, alive: alive(r.pid), ageSec: Math.round((now - Date.parse(r.since)) / 1000) })
  }
  const staleLocks = []
  const scan = (dir, kind, pattern) => {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!pattern.test(f)) continue
      const o = readJson(path.join(dir, f, 'owner.json'))
      if (o && Number.isInteger(o.pid) && !alive(o.pid)) staleLocks.push({ kind, lock: path.join(dir, f), pid: o.pid, what: o.what, since: o.since })
    }
  }
  scan(d.heavy, 'heavy slot', /^slot-\d+$/)
  scan(d.captures, 'capture lock', /^[^.]/)
  return { jobs, staleLocks }
}

/** Finds one record by id, or by name when only one job has it. */
export function findJob(idOrName, opts) {
  const { jobs } = listJobs(opts)
  const exact = jobs.filter((j) => j.id === idOrName)
  if (exact.length) return { job: exact[0] }
  const named = jobs.filter((j) => j.name === idOrName)
  if (named.length === 1) return { job: named[0] }
  return { error: named.length ? `${named.length} jobs are named ${idOrName}; give the id` : `no job ${idOrName}` }
}

const killGroup = (pid, sig) => { try { process.kill(-pid, sig) } catch { try { process.kill(pid, sig) } catch { /* gone */ } } }

/**
 * Stops one job. Refuses unless `owner` is the tag it was started with. A live runner gets SIGTERM and passes it on to the
 * command (and kills it after a grace time); a stale record (runner dead) is cleaned: its command is killed, an end line
 * with status lost is written and the record is removed. Returns { ok, message }.
 */
export function stopJob(idOrName, owner, { env = process.env, alive = pidAlive, wait = sleepMs, waitMs = GRACE_MS + 5000 } = {}) {
  const f = findJob(idOrName, { env, alive })
  if (f.error) return { ok: false, message: f.error }
  const j = f.job
  if (!owner) return { ok: false, message: `${j.id} is owned by ${j.owner}; give --owner ${j.owner} to stop it` }
  if (owner !== j.owner) return { ok: false, message: `${j.id} is owned by ${j.owner}, not ${owner}; it was not stopped` }
  const d = jobDirs(env)
  const rec = path.join(d.jobs, `${j.id}.json`)
  if (!j.alive) {
    if (j.childPid && alive(j.childPid)) killGroup(j.childPid, 'SIGKILL')
    logLine(j.log, { event: 'end', id: j.id, name: j.name, owner: j.owner, status: 'lost', note: `runner pid ${j.pid} died; cleaned by ${owner}`, time: new Date().toISOString() })
    fs.rmSync(rec, { force: true })
    return { ok: true, message: `${j.id}: the runner was gone; cleaned the record and wrote an end line` }
  }
  process.kill(j.pid, 'SIGTERM')
  let waited = 0
  while (fs.existsSync(rec) && waited < waitMs) { wait(200); waited += 200 }
  return fs.existsSync(rec) ? { ok: false, message: `${j.id}: sent SIGTERM, still running after ${Math.round(waited / 1000)} s` } : { ok: true, message: `${j.id}: stopped` }
}

/**
 * Runs `cmd` (an argv array) as one job and resolves to its exit code. Takes the capture lock (`capture`, fails fast when
 * busy unless `waitCapture`), then a heavy slot (`heavy`), runs the command at utility priority, and always writes a start
 * line and an end line (code, signal, duration) to `logFile`, whatever the command does: it fails, it is killed, it cannot
 * start. SIGTERM, SIGINT and SIGHUP to the runner go on to the command's group.
 */
export async function runJob({ name, owner, cmd, capture = null, heavy = false, waitCapture = 0, cwd = process.cwd(), logFile, env = process.env, loadCheck = true, alive = pidAlive, say = (m) => process.stderr.write(`${m}\n`) }) {
  const d = jobDirs(env)
  const t0 = Date.now()
  const id = `${safe(name || path.basename(cmd[0]))}-${new Date(t0).toISOString().slice(11, 19).replace(/:/g, '')}-${process.pid}`
  const base = { id, name: name || path.basename(cmd[0]), owner, kind: capture ? 'capture' : heavy ? 'heavy' : 'plain', capture, cmd, cwd, pid: process.pid }
  const log = logFile || path.join(cwd, 'jobs.log')
  const releases = []
  const releaseAll = () => { while (releases.length) { try { releases.pop()() } catch { /* already gone */ } } }
  let ended = false
  const end = (extra) => {
    if (ended) return
    ended = true
    logLine(log, { event: 'end', ...base, time: new Date().toISOString(), durationMs: Date.now() - t0, ...extra })
    fs.rmSync(path.join(d.jobs, `${id}.json`), { force: true })
    releaseAll()
  }
  try {
    if (capture) {
      const c = takeCapture(capture, owner, { env, alive, waitMs: waitCapture, log: say })
      if (c.busy) {
        logLine(log, { event: 'refused', ...base, time: new Date().toISOString(), reason: `capture ${capture} is held: ${c.busy}` })
        say(`yt job: capture ${capture} is held by ${c.busy}. Not started. It is one capture at a time; wait for it, or ask its owner to stop it (yt job stop <id> --owner <tag>).`)
        return 75
      }
      releases.push(c.release)
    }
    if (capture || heavy) releases.push(acquireHeavySlot(`job ${base.name} (${owner})`, { env, alive, log: say, load: loadCheck ? {} : false }))
  } catch (e) {
    releaseAll()
    logLine(log, { event: 'refused', ...base, time: new Date().toISOString(), reason: e.message })
    say(`yt job: ${e.message}`)
    return 1
  }
  const since = new Date().toISOString()
  fs.mkdirSync(d.jobs, { recursive: true })
  const recFile = path.join(d.jobs, `${id}.json`)
  const record = { ...base, since, log }
  const save = () => fs.writeFileSync(recFile, JSON.stringify(record))
  save()
  logLine(log, { event: 'start', ...base, time: since })
  say(`yt job: ${id} started (owner ${owner}); log ${log}`)

  const childEnv = { ...env, YT_JOB_ID: id }
  if (capture || heavy) childEnv.YT_HEAVY_LOCK_HELD = '1'
  const prefix = process.platform === 'darwin' && fs.existsSync('/usr/bin/taskpolicy') ? ['/usr/bin/taskpolicy', '-c', 'utility'] : []
  const argv = [...prefix, ...cmd]
  return new Promise((resolve) => {
    let got = null
    let child
    const onSig = (sig) => {
      got = got || sig
      if (child?.pid) {
        killGroup(child.pid, sig)
        setTimeout(() => killGroup(child.pid, 'SIGKILL'), GRACE_MS).unref()
      }
    }
    const sigs = ['SIGTERM', 'SIGINT', 'SIGHUP']
    const handlers = sigs.map((s) => { const h = () => onSig(s); process.on(s, h); return [s, h] })
    const done = (code, signal, extra = {}) => {
      for (const [s, h] of handlers) process.off(s, h)
      const sg = signal || got
      end({ code, signal: sg || null, status: sg ? 'killed' : code === 0 ? 'ok' : 'failed', ...extra })
      resolve(sg ? 128 + (SIGNUM[sg] || 1) : (code ?? 1))
    }
    process.once('exit', () => end({ code: null, signal: got, status: 'runner-exit' }))
    try {
      child = spawn(argv[0], argv.slice(1), { cwd, env: childEnv, stdio: 'inherit', detached: true })
    } catch (e) {
      return done(127, null, { error: e.message })
    }
    record.childPid = child.pid
    save()
    child.on('error', (e) => done(127, null, { error: e.message }))
    child.on('close', (code, signal) => done(code, signal))
  })
}
