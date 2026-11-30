// Removes what the plan lists, one path at a time, after every check. Never a pattern, never a pipe.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { heavyDir } from '../../core/lib/heavy-lock.mjs'
import { lockDir, pidAlive } from '../../core/lib/render-lock.mjs'
import { hashUploads, notHeld, some } from './push.mjs'
import { countsOf, drift, manifestFile, readPlan, sizeText, survey, uploadsOf } from './plan.mjs'
import { within } from './scan.mjs'

const owner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')) } catch { return null } }
const there = (p) => fs.existsSync(p)

/** The render or heavy job that runs now, as words, or null. A lock nobody signed counts as running. */
export function busy({ env = process.env, home, alive = pidAlive } = {}) {
  const held = []
  const lock = lockDir(env, home)
  if (there(lock)) held.push(lock)
  const slots = heavyDir(env, home)
  if (there(slots)) for (const d of fs.readdirSync(slots)) if (d.startsWith('slot') || /^\d+$/.test(d)) held.push(path.join(slots, d))
  for (const dir of held) {
    const o = owner(dir)
    if (o && Number.isInteger(o.pid) && (o.pid === process.pid || !alive(o.pid))) continue
    return o ? `${o.what ?? 'a job'}, pid ${o.pid}` : `a job with no owner (${dir})`
  }
  return null
}

/** The first file in `dir` some program has open, as words, or null. It throws when it can't find out. */
export function openIn(dir, run = (...a) => spawnSync(...a)) {
  const r = run('lsof', ['-nP', '-w', '-Fcfn'], { encoding: 'utf8', maxBuffer: 1 << 29 })
  if (r.error || !r.stdout) throw new Error('lsof did not run, so open files are not known')
  let who = '', fd = ''
  for (const l of r.stdout.split('\n')) {
    if (l[0] === 'c') who = l.slice(1)
    else if (l[0] === 'f') fd = l.slice(1)
    else if (l[0] === 'n' && !['cwd', 'rtd'].includes(fd) && within(l.slice(1), dir) && l.slice(1) !== dir) return `${who} has ${l.slice(1)} open`
  }
  return null
}

export async function clean({ root, config, home, bucket, words, unshipped = null, film, env = process.env, log = () => {}, now = Date.now, recording = () => false, isBusy = () => busy({ env, home }), opened = openIn, unlink = fs.unlinkSync, checked = () => {} }) {
  if (!words?.trim()) throw new Error('clean needs the owner\'s words: yt archive clean --yes "<their words>"')
  const fresh = survey({ root, config, home, film })
  const { output } = fresh
  if (!there(path.join(fresh.root, 'measure', 'shipped.json')) && !unshipped?.trim()) throw new Error('this video has no ship record (yt shipped). If the owner wants it cleaned anyway: --unshipped "<their words>"')
  const plan = readPlan(output)
  const off = drift(plan, fresh)
  if (off) throw new Error(`${off}: run yt archive plan again, and push`)
  if (fresh.missingKeep.length) throw new Error(`a keep path is not there: ${fresh.missingKeep.join(', ')}`)
  const c = countsOf(plan)
  if (JSON.stringify(c) !== JSON.stringify(plan.counts) || JSON.stringify(c) !== JSON.stringify(countsOf(fresh))) throw new Error('the counts are not what the plan says')
  if (c.keep.files + c.remove.files + c.stay.files !== c.all.files) throw new Error('the counts do not add up')
  if (plan.entries.some((e) => e.remove && e.keep)) throw new Error('a file is both kept and removed')

  const quiet = () => {
    if (recording()) throw new Error('a recording is running')
    const job = isBusy()
    if (job) throw new Error(`a render or another heavy job is running: ${job}`)
    const open = opened(output)
    if (open) throw new Error(`a program works in the folder: ${open}`)
  }
  quiet()

  const list = uploadsOf(plan)
  log(`checking ${list.length} files, ${sizeText(c.upload.bytes)}, against the bucket`)
  const sums = hashUploads(list, fresh.home)
  const held = await bucket.list(list.map((u) => u.path))
  const bad = notHeld(list, sums, held)
  if (bad.length) throw new Error(`${bad.length} files are not in the bucket as they are here, nothing was removed. Run yt archive push.${some(bad)}`)
  const manifest = path.join(fresh.key, 'archive', 'manifest.json')
  const m = await bucket.read(manifest)
  if (m === null || !there(manifestFile(output)) || m !== fs.readFileSync(manifestFile(output), 'utf8')) throw new Error('the manifest in the bucket is not the one here: run yt archive push')
  checked()
  quiet()

  const removed = { files: 0, bytes: 0 }
  const dirs = new Set()
  let stopped = null
  for (const e of plan.entries) {
    if (!e.remove) continue
    const file = path.join(output, e.rel)
    try {
      const st = fs.lstatSync(file)
      if (st.size !== e.size || st.mtimeMs !== e.mtimeMs || st.isFile() === e.link || st.isDirectory()) throw new Error('it changed since the plan')
      const parent = fs.realpathSync(path.dirname(file))
      if (parent !== path.dirname(file)) throw new Error('its folder is a link now')
      if (!within(parent, output)) throw new Error('it is outside the output folder')
      if (e.upload && !sums.has(path.join(plan.output, e.rel))) throw new Error('it was not checked against the bucket')
      unlink(file)
      removed.files++
      removed.bytes += e.size
      for (let d = path.dirname(file); d !== output; d = path.dirname(d)) dirs.add(d)
    } catch (err) {
      stopped = `${e.rel}: ${err.message}`
      break
    }
  }
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    try { fs.rmdirSync(d) } catch { /* something is still in it */ }
  }
  const lost = plan.entries.filter((e) => e.keep && fs.lstatSync(path.join(output, e.rel), { throwIfNoEntry: false })?.size !== e.size)
  const at = new Date(now()).toISOString()
  const said = [`\n- ${at}: yt archive clean removed ${removed.files} files, ${sizeText(removed.bytes)}, from ${plan.output}. ${c.upload.files} files are in the bucket (${sizeText(c.upload.bytes)}), ${c.keep.files} kept here.`, ` Owner: "${words.trim()}"`, unshipped?.trim() ? ` Not shipped, owner: "${unshipped.trim()}"` : '', stopped ? ` Stopped at ${stopped}` : '', lost.length ? ` KEEP FILES MISSING: ${lost.map((e) => e.rel).join(', ')}` : ''].join('')
  fs.appendFileSync(path.join(fresh.root, 'scratchpad.md'), `${said}\n`)
  if (lost.length) throw new Error(`keep files are missing: ${lost.map((e) => e.rel).join(', ')}`)
  if (stopped) throw new Error(`stopped after ${removed.files} files at ${stopped}. The rest is untouched.`)
  return removed
}
