import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { jobDirs, listJobs, takeCapture } from '../lib/job.mjs'

const JOB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'job.mjs')
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-job-')))
const mk = () => {
  const root = tmp()
  const env = { ...process.env, YT_HEAVY_LOCK: path.join(root, '.heavy-slots') }
  delete env.YT_HEAVY_LOCK_HELD
  return { root, env, log: path.join(root, 'jobs.log') }
}
const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const run = (env, args, opts = {}) => spawnSync(process.execPath, [JOB, ...args], { env, encoding: 'utf8', ...opts })
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)) } return false }

test('a finished job writes a start line and an end line with code and duration', () => {
  const { env, log } = mk()
  const r = run(env, ['run', '--heavy', '--no-load-check', '--owner', 'me', '--name', 'ok', '--log', log, '--', 'sh', '-c', 'exit 0'])
  assert.equal(r.status, 0)
  const l = lines(log)
  assert.deepEqual(l.map((x) => x.event), ['start', 'end'])
  assert.equal(l[1].code, 0)
  assert.equal(l[1].status, 'ok')
  assert.equal(l[1].owner, 'me')
  assert.ok(l[1].durationMs >= 0)
})

test('a failing command under set -e still gets its end line, with the exit code', () => {
  const { env, log } = mk()
  const r = run(env, ['run', '--owner', 'me', '--log', log, '--', 'sh', '-ec', 'false; echo not reached'])
  assert.equal(r.status, 1)
  const end = lines(log).at(-1)
  assert.equal(end.event, 'end')
  assert.equal(end.code, 1)
  assert.equal(end.status, 'failed')
})

test('a missing command gets an end line too', () => {
  const { env, log } = mk()
  const r = run(env, ['run', '--owner', 'me', '--log', log, '--', '/no/such/program'])
  assert.equal(r.status, 127)
  assert.equal(lines(log).at(-1).status, 'failed')
})

test('killing the runner with SIGTERM stops the command and still writes the end line with the signal', async () => {
  const { env, log } = mk()
  const p = spawn(process.execPath, [JOB, 'run', '--heavy', '--no-load-check', '--owner', 'me', '--log', log, '--', 'sleep', '30'], { env, stdio: 'ignore' })
  assert.ok(await until(() => fs.existsSync(log) && listJobs({ env }).jobs.some((j) => j.childPid)))
  const child = listJobs({ env }).jobs[0].childPid
  p.kill('SIGTERM')
  await new Promise((r) => p.on('close', r))
  const end = lines(log).at(-1)
  assert.equal(end.event, 'end')
  assert.equal(end.status, 'killed')
  assert.equal(end.signal, 'SIGTERM')
  assert.equal(listJobs({ env }).jobs.length, 0)
  assert.throws(() => process.kill(child, 0))
})

test('the capture lock is exclusive: a second job on the same capture is refused and says who holds it', async () => {
  const { env, log } = mk()
  const p = spawn(process.execPath, [JOB, 'run', '--capture', 'refilm-r8', '--no-load-check', '--owner', 'helper-a', '--log', log, '--', 'sleep', '30'], { env, stdio: 'ignore' })
  assert.ok(await until(() => listJobs({ env }).jobs.some((j) => j.childPid)))
  const r = run(env, ['run', '--capture', 'refilm-r8', '--no-load-check', '--owner', 'helper-b', '--log', log, '--', 'true'])
  assert.equal(r.status, 75)
  assert.match(r.stderr, /capture refilm-r8, owner helper-a/)
  assert.equal(lines(log).at(-1).event, 'refused')
  // a different capture is not blocked
  assert.equal(run(env, ['run', '--capture', 'other', '--no-load-check', '--owner', 'helper-b', '--log', log, '--', 'true']).status, 0)
  p.kill('SIGTERM')
  await new Promise((r2) => p.on('close', r2))
  // free again after the first ends
  assert.equal(run(env, ['run', '--capture', 'refilm-r8', '--no-load-check', '--owner', 'helper-b', '--log', log, '--', 'true']).status, 0)
})

test('takeCapture takes over a lock whose pid is dead', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'cap'))
  fs.writeFileSync(path.join(dir, 'cap', 'owner.json'), JSON.stringify({ pid: 999999, since: 'x', what: 'capture cap, owner old' }))
  const c = takeCapture('cap', 'new', { dir, alive: () => false })
  assert.ok(c.release)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cap', 'owner.json'), 'utf8')).what, 'capture cap, owner new')
  c.release()
})

test('list shows a stale job record and stale locks from dead pids; stop cleans the record only with the owner tag', () => {
  const { env, log } = mk()
  const d = jobDirs(env)
  fs.mkdirSync(d.jobs, { recursive: true })
  fs.writeFileSync(path.join(d.jobs, 'dead-1.json'), JSON.stringify({ id: 'dead-1', name: 'dead', owner: 'old-helper', kind: 'heavy', cmd: ['x'], pid: 999999, since: new Date().toISOString(), log }))
  fs.mkdirSync(path.join(d.heavy, 'slot-0'), { recursive: true })
  fs.writeFileSync(path.join(d.heavy, 'slot-0', 'owner.json'), JSON.stringify({ pid: 999999, since: 'x', what: 'job dead' }))
  const out = run(env, ['list']).stdout
  assert.match(out, /STALE\s+dead-1\s+owner old-helper/)
  assert.match(out, /stale heavy slot/)
  const no = run(env, ['stop', 'dead-1'])
  assert.equal(no.status, 1)
  assert.match(no.stdout, /owned by old-helper/)
  const wrong = run(env, ['stop', 'dead-1', '--owner', 'someone'])
  assert.equal(wrong.status, 1)
  assert.equal(fs.existsSync(path.join(d.jobs, 'dead-1.json')), true)
  const yes = run(env, ['stop', 'dead-1', '--owner', 'old-helper'])
  assert.equal(yes.status, 0)
  assert.equal(fs.existsSync(path.join(d.jobs, 'dead-1.json')), false)
  assert.equal(lines(log).at(-1).status, 'lost')
})

test('stop on a live job needs the owner tag, then ends it with an end line', async () => {
  const { env, log } = mk()
  const p = spawn(process.execPath, [JOB, 'run', '--owner', 'helper-a', '--name', 'long', '--log', log, '--', 'sleep', '30'], { env, stdio: 'ignore' })
  const closed = new Promise((r) => p.on('close', r))
  assert.ok(await until(() => listJobs({ env }).jobs.some((j) => j.childPid)))
  const id = listJobs({ env }).jobs[0].id
  assert.equal(run(env, ['stop', id, '--owner', 'helper-b']).status, 1)
  assert.equal(listJobs({ env }).jobs.length, 1)
  const r = await new Promise((res) => { const s = spawn(process.execPath, [JOB, 'stop', id, '--owner', 'helper-a'], { env }); let o = ''; s.stdout.on('data', (b) => { o += b }); s.on('close', (c) => res({ c, o })) })
  assert.equal(r.c, 0)
  await closed
  assert.equal(lines(log).at(-1).status, 'killed')
})

test('heavy jobs share the two slots: a third waits until one ends', async () => {
  const { env, log } = mk()
  const a = spawn(process.execPath, [JOB, 'run', '--heavy', '--no-load-check', '--owner', 'a', '--name', 'a', '--log', log, '--', 'sleep', '30'], { env, stdio: 'ignore' })
  const b = spawn(process.execPath, [JOB, 'run', '--heavy', '--no-load-check', '--owner', 'b', '--name', 'b', '--log', log, '--', 'sleep', '30'], { env, stdio: 'ignore' })
  assert.ok(await until(() => listJobs({ env }).jobs.filter((j) => j.childPid).length === 2))
  const c = spawn(process.execPath, [JOB, 'run', '--heavy', '--no-load-check', '--owner', 'c', '--name', 'c', '--log', log, '--', 'true'], { env, stdio: 'ignore' })
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(listJobs({ env }).jobs.some((j) => j.name === 'c'), false)
  assert.equal(c.exitCode, null)
  a.kill('SIGTERM')
  await new Promise((r) => a.on('close', r))
  assert.ok(await until(() => c.exitCode === 0, 15000))
  b.kill('SIGTERM')
  await new Promise((r) => b.on('close', r))
})
