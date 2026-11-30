// Uploads what the plan lists, checks every file by md5 in the bucket, and writes the manifest.
import fs from 'node:fs'
import path from 'node:path'

import { md5File } from './hash.mjs'
import { drift, headOf, manifestFile, parseManifest, readManifest, readPlan, sizeText, survey, uploadsOf, writeWhole } from './plan.mjs'

/** md5 of each upload on the disk now; a file that isn't as the plan says throws. */
export function hashUploads(list, home, md5 = md5File) {
  const out = new Map()
  for (const u of list) {
    const file = path.join(home, u.path)
    const asPlanned = () => { const st = fs.lstatSync(file, { throwIfNoEntry: false }); return st?.isFile() && st.size === u.size && st.mtimeMs === u.mtimeMs }
    if (!asPlanned()) throw new Error(`${u.path} changed since the plan: run yt archive plan again`)
    out.set(u.path, md5(file))
    if (!asPlanned()) throw new Error(`${u.path} changed while it was read: run yt archive plan again`)
  }
  return out
}

/** The uploads the bucket does not hold with the same size and md5: [{ path, why }]. */
export function notHeld(list, sums, held) {
  return list.flatMap((u) => {
    const o = held.get(u.path)
    if (!o) return [{ path: u.path, why: 'not in the bucket' }]
    if (!o.md5) return [{ path: u.path, why: 'in the bucket with no md5, so it can\'t be checked' }]
    return o.size === u.size && o.md5 === sums.get(u.path) ? [] : [{ path: u.path, why: 'different in the bucket' }]
  })
}

export const some = (list, n = 10) => list.slice(0, n).map((x) => `\n  ${x.path}: ${x.why}`).join('') + (list.length > n ? `\n  and ${list.length - n} more` : '')

/** The manifest of the disk and the bucket's, the newer entry of each path. */
export async function mergedManifest(bucket, output, key) {
  const name = path.join(key, 'archive', 'manifest.json')
  const there = await bucket.read(name)
  const far = there === null ? null : parseManifest(there, 'in the bucket')
  const near = readManifest(output)
  const files = { ...(far?.files ?? {}) }
  for (const [p, f] of Object.entries(near?.files ?? {})) if (!files[p] || f.pushedAt >= files[p].pushedAt) files[p] = f
  const pushes = [...(far?.pushes ?? []), ...(near?.pushes ?? [])].filter((x, i, all) => all.findIndex((y) => y.at === x.at) === i).sort((a, b) => (a.at < b.at ? -1 : 1))
  return { version: 1, output: key, files, pushes }
}

export async function push({ root, config, home, bucket, replace = false, film, log = () => {}, now = Date.now, recording = () => false }) {
  if (recording()) throw new Error('a recording is running; push after it stops')
  const fresh = survey({ root, config, home, film })
  const plan = readPlan(fresh.output)
  const off = drift(plan, fresh)
  if (off) throw new Error(`${off}: run yt archive plan again`)
  const list = uploadsOf(plan)
  log(`reading ${list.length} files, ${sizeText(plan.counts.upload.bytes)}`)
  const sums = hashUploads(list, fresh.home)
  const before = notHeld(list, sums, await bucket.list(list.map((u) => u.path)))
  const other = before.filter((x) => x.why !== 'not in the bucket')
  if (other.length && !replace) throw new Error(`${other.length} files are in the bucket as something else, nothing was uploaded. Look first; --replace uploads over them.${some(other)}`)
  if (recording()) throw new Error('a recording is running; push after it stops')
  log(`uploading ${before.length} files, ${list.length - before.length} are there already`)
  await bucket.push(before.map((x) => x.path))
  hashUploads(list, fresh.home, () => '') // the sizes and times again: a file that changed during the upload stops here
  const bad = notHeld(list, sums, await bucket.list(list.map((u) => u.path)))
  if (bad.length) throw new Error(`${bad.length} files did not check out after the upload. Run yt archive push again.${some(bad)}`)

  const at = new Date(now()).toISOString()
  const m = await mergedManifest(bucket, fresh.output, fresh.key)
  for (const u of list) m.files[u.path] = { size: u.size, md5: sums.get(u.path), pushedAt: at, ...(u.shorts ? { shorts: u.shorts } : {}) }
  m.pushes.push({ at, commit: headOf(fresh.root), files: list.length, bytes: plan.counts.upload.bytes, plan: plan.hash })
  writeWhole(manifestFile(fresh.output), JSON.stringify(m))
  await bucket.push([path.join(fresh.key, 'archive', 'manifest.json')])
  return { files: list.length, uploaded: before.length, bytes: plan.counts.upload.bytes }
}
