// Brings archived files back to where they were. A file already there is never written over.
import fs from 'node:fs'
import path from 'node:path'

import { md5File } from './hash.mjs'
import { hidden, keyLike } from './classify.mjs'
import { parseManifest, readManifest, readPlan, real, sizeText } from './plan.mjs'
import { OURS, within } from './scan.mjs'
import { some } from './push.mjs'

const ROUNDS = 3

/** The output folder may be gone, so only the config's own path is asked for. */
export function keyOf({ config, home }) {
  const h = real(home)
  let out = config.paths.output
  const there = real(out)
  if (there) out = there
  else {
    const base = path.dirname(out) === config.paths.outputBase ? real(config.paths.outputBase) : null
    if (base) out = path.join(base, path.basename(out))
  }
  if (!within(out, h) || out === h) throw new Error('the output folder is not inside the home folder')
  return { home: h, output: out, key: path.relative(h, out) }
}

// a link on the way to a file would put it somewhere else
function plain(home, rel) {
  let p = home
  for (const s of path.dirname(rel).split('/')) {
    if (s === '.') break
    p = path.join(p, s)
    const st = fs.lstatSync(p, { throwIfNoEntry: false })
    if (!st) return true
    if (!st.isDirectory()) return false
  }
  return true
}

export async function restore({ config, home, bucket, short = null, allow = [], log = () => {}, free = (dir) => { const s = fs.statfsSync(dir); return s.bavail * s.bsize }, recording = () => false }) {
  if (recording()) throw new Error('a recording is running; restore after it stops')
  const p = keyOf({ config, home })
  let m = readManifest(p.output)
  if (!m) {
    const text = await bucket.read(path.join(p.key, 'archive', 'manifest.json'))
    if (text === null) throw new Error('no archive of this video, here or in the bucket')
    m = parseManifest(text, 'in the bucket')
  }
  const list = Object.entries(m.files).filter(([, f]) => !short || f.shorts?.includes(short)).map(([rel, f]) => ({ path: rel, ...f }))
  if (!list.length) throw new Error(short ? `the archive has no file of shorts/${short}` : 'the archive is empty')
  // the manifest may come from the bucket, so a file outside the output folder is taken only when this disk knows it
  let mine = new Set()
  try { mine = new Set(readPlan(p.output).extras.map((x) => x.path)) } catch { /* no plan here */ }
  const refused = (f) => {
    const inside = within(f.path, p.key)
    const rel = inside ? path.relative(p.key, f.path) : f.path
    if (hidden(rel) || keyLike(rel) || (inside && OURS.test(rel))) return 'hidden, like a key, or the archive\'s own file: never written'
    return inside || mine.has(f.path) || allow.includes(f.path) ? null : 'outside the output folder; yt archive restore --outside <path> brings it back'
  }
  const have = new Set()
  const different = []
  let want = []
  const state = (f) => {
    const file = path.join(p.home, f.path)
    if (!plain(p.home, f.path)) return 'a link is in its path'
    const st = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!st) return null
    if (!st.isFile()) return 'not a file here'
    return st.size === f.size && md5File(file) === f.md5 ? 'same' : 'a different file is here, left as it is'
  }
  for (const f of list) {
    const s = state(f)
    const no = s === null ? refused(f) : null
    if (no) { different.push({ path: f.path, why: no }); continue }
    if (s === 'same') have.add(f)
    else if (s) different.push({ path: f.path, why: s })
    else want.push(f)
  }
  const bytes = want.reduce((n, f) => n + f.size, 0)
  const room = free(p.home)
  if (bytes > room * 0.95) throw new Error(`it needs ${sizeText(bytes)} and the disk has ${sizeText(room)} free. Restore one Short with --short, or make room.`)
  const total = want.length
  let problem = null
  for (let i = 0; i < ROUNDS && want.length; i++) {
    log(`bringing back ${want.length} files, ${sizeText(want.reduce((n, f) => n + f.size, 0))}`)
    try { await bucket.pull(want.map((f) => f.path)); problem = null } catch (e) { problem = e.message; log(problem) }
    want = want.filter((f) => state(f) === null)
  }
  const left = new Set([...different.map((d) => d.path), ...want.map((f) => f.path)])
  const wrong = list.filter((f) => !have.has(f) && !left.has(f.path) && state(f) !== 'same').map((f) => ({ path: f.path, why: 'came back different' }))
  const bad = [...want.map((f) => ({ path: f.path, why: problem ?? 'not in the bucket' })), ...wrong]
  return { back: total - bad.length, had: have.size, different, bad, bytes }
}

export const restoreText = (r) => [`brought back ${r.back} files, ${r.had} were here already`, ...(r.different.length ? [`${r.different.length} were left alone:${some(r.different)}`] : []), ...(r.bad.length ? [`${r.bad.length} did not come back:${some(r.bad)}`] : [])].join('\n')
