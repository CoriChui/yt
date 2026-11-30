// Removes what the plan lists, one path at a time, after every check. Never a pattern, never a pipe.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { heavyDir } from '../../core/lib/heavy-lock.mjs'
import { lockDir, pidAlive } from '../../core/lib/render-lock.mjs'
import { md5File } from './hash.mjs'
import { hashUploads, identity, notHeld, some } from './push.mjs'
import { countsOf, drift, manifestFile, parseManifest, readPlan, real, sizeText, survey, uploadsOf } from './plan.mjs'
import { same, within } from './scan.mjs'

const owner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')) } catch { return null } }
const there = (p) => fs.existsSync(p)

// the tools that write in an output folder while they run, whether they hold a lock at that moment or not
const WORKING = /(?:^|\/)tools\/(?:roughcut|motion|draft|export|audio|voice|capture|storyboard|meme|moments)\/(?:[\w.-]+\/)*[\w.-]+\.mjs\b/
const commands = () => {
  const r = spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error || !r.stdout) throw new Error('ps did not run, so running jobs are not known')
  return r.stdout.split('\n')
}

/** The render, build or heavy job that runs now, as words, or null. A lock nobody signed counts as running. */
export function busy({ env = process.env, home, alive = pidAlive, ps = commands } = {}) {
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
  for (const l of ps()) {
    const [, pid, command] = /^\s*(\d+)\s+(\S*node\b.*)$/.exec(l) ?? []
    const tool = command && !/\s--test\b/.test(command) && Number(pid) !== process.pid ? WORKING.exec(command) : null
    if (tool) return `${tool[0].replace(/^\//, '')}, pid ${pid}`
  }
  return null
}

// lsof writes a byte it can't show as \xNN
const shown = (s) => (/\\x[0-9a-f]{2}/i.test(s) ? Buffer.from(s.replace(/\\x([0-9a-f]{2})|[^\x00-\x7f]/gi, (c, h) => (h ? String.fromCharCode(parseInt(h, 16)) : String.fromCharCode(...Buffer.from(c)))), 'latin1').toString('utf8') : s)

/** The first file in `dir` some program has open, as words, or null. It throws when it can't find out. */
export function openIn(dir, run = (...a) => spawnSync(...a)) {
  const r = run('lsof', ['-nP', '-w', '-Fcfn'], { encoding: 'utf8', maxBuffer: 1 << 29, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } })
  if (r.error || !r.stdout) throw new Error('lsof did not run, so open files are not known')
  let who = '', fd = ''
  const at = same(real(dir) ?? dir)
  for (const l of r.stdout.split('\n')) {
    if (l[0] === 'c') who = l.slice(1)
    else if (l[0] === 'f') fd = l.slice(1)
    else if (l[0] === 'n' && !['cwd', 'rtd'].includes(fd)) {
      const name = same(shown(l.slice(1)))
      if (name !== at && within(name, at)) return `${who} has ${shown(l.slice(1))} open`
    }
  }
  return null
}

export async function clean({ root, config, home, bucket, words, unshipped = null, env = process.env, log = () => {}, now = Date.now, recording = () => false, isBusy = () => busy({ env, home }), opened = openIn, unlink = fs.unlinkSync, checked = () => {} }) {
  if (!words?.trim()) throw new Error('clean needs the owner\'s words: yt archive clean --yes "<their words>"')
  const fresh = survey({ root, config, home })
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
  const ids = new Map()
  const sums = hashUploads(list, fresh.home, md5File, ids)
  const held = await bucket.list(list.map((u) => u.path))
  const bad = notHeld(list, sums, held)
  if (bad.length) throw new Error(`${bad.length} files are not in the bucket as they are here, nothing was removed. Run yt archive push.${some(bad)}`)
  const manifest = path.join(fresh.key, 'archive', 'manifest.json')
  const m = await bucket.read(manifest)
  if (m === null || !there(manifestFile(output)) || m !== fs.readFileSync(manifestFile(output), 'utf8')) throw new Error('the manifest in the bucket is not the one here: run yt archive push')
  const known = parseManifest(m, 'in the bucket').files
  const unlisted = list.filter((u) => !Object.hasOwn(known, u.path) || known[u.path].size !== u.size || known[u.path].md5 !== sums.get(u.path))
  if (unlisted.length) throw new Error(`the manifest does not hold ${unlisted.length} files as they are here, nothing was removed. Run yt archive push.${some(unlisted.map((u) => ({ path: u.path, why: 'not in the manifest like this' })))}`)
  checked()
  quiet()

  const removed = { files: 0, bytes: 0 }
  const dirs = new Set()
  let stopped = null
  // the timelines last: a clean that stops halfway still shows what they use
  const going = plan.entries.filter((e) => e.remove)
  for (const e of [...going.filter((e) => e.why !== 'timeline file'), ...going.filter((e) => e.why === 'timeline file')]) {
    const file = path.join(output, e.rel)
    try {
      const st = fs.lstatSync(file)
      if (st.size !== e.size || st.mtimeMs !== e.mtimeMs || st.isFile() === e.link || st.isDirectory()) throw new Error('it changed since the plan')
      const parent = real(path.dirname(file))
      if (parent !== path.dirname(file)) throw new Error('its folder is a link now')
      if (!within(parent, output)) throw new Error('it is outside the output folder')
      if (e.upload && !sums.has(path.join(plan.output, e.rel))) throw new Error('it was not checked against the bucket')
      const key = path.join(plan.output, e.rel)
      if (e.upload && identity(file) !== ids.get(key) && md5File(file) !== sums.get(key)) throw new Error('it changed since it was checked against the bucket')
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
