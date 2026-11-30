// Uploads what the plan lists, checks every file by md5 in the bucket, and writes the manifest.
import fs from 'node:fs'
import path from 'node:path'

import { md5File } from './hash.mjs'
import { drift, headOf, manifestFile, parseManifest, readManifest, readPlan, sizeText, survey, uploadsOf, writeWhole } from './plan.mjs'

/** What tells a file from another one put in its place: inode, size and both times to the nanosecond. */
export function identity(file) {
  const st = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false })
  return st?.isFile() ? `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}` : null
}

/** md5 of each upload on the disk now, and its identity in `ids`; a file that isn't as the plan says throws. */
export function hashUploads(list, home, md5 = md5File, ids = new Map()) {
  const out = new Map()
  for (const u of list) {
    const file = path.join(home, u.path)
    const asPlanned = () => { const st = fs.lstatSync(file, { throwIfNoEntry: false }); return st?.isFile() && st.size === u.size && st.mtimeMs === u.mtimeMs }
    if (!asPlanned()) throw new Error(`${u.path} changed since the plan: run yt archive plan again`)
    const id = identity(file)
    out.set(u.path, md5(file))
    ids.set(u.path, id)
    if (!asPlanned() || identity(file) !== id) throw new Error(`${u.path} changed while it was read: run yt archive plan again`)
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

/**
 * Moves what the bucket has under these paths out of the way, inside the archive, so nothing that was uploaded is ever lost.
 * Returns [{ path, to, size, md5 }].
 */
async function setAside(bucket, key, paths, at) {
  const old = await bucket.list(paths)
  const moves = paths.map((p) => ({ path: p, to: path.join(key, 'archive', 'replaced', at.replace(/[:.]/g, '-'), p), ...old.get(p) }))
  for (const x of moves) await bucket.copy(x.path, x.to)
  const now = await bucket.list(moves.map((x) => x.to))
  for (const x of moves) {
    const o = now.get(x.to)
    if (!o || o.size !== x.size || !o.md5 || (x.md5 && o.md5 !== x.md5)) throw new Error(`the older ${x.path} could not be set aside in the bucket, nothing was uploaded`)
    x.md5 = o.md5
  }
  return moves
}

/** replace: the object paths that may take the place of a different object, which is set aside first. */
export async function push({ root, config, home, bucket, replace = [], log = () => {}, now = Date.now, recording = () => false }) {
  if (recording()) throw new Error('a recording is running; push after it stops')
  const fresh = survey({ root, config, home })
  const plan = readPlan(fresh.output)
  const off = drift(plan, fresh)
  if (off) throw new Error(`${off}: run yt archive plan again`)
  const list = uploadsOf(plan)
  log(`reading ${list.length} files, ${sizeText(plan.counts.upload.bytes)}`)
  const ids = new Map()
  const sums = hashUploads(list, fresh.home, md5File, ids)
  const before = notHeld(list, sums, await bucket.list(list.map((u) => u.path)))
  const other = before.filter((x) => x.why !== 'not in the bucket')
  const named = new Set(replace)
  const unnamed = other.filter((x) => !named.has(x.path))
  if (unnamed.length) throw new Error(`${unnamed.length} files are in the bucket as something else, nothing was uploaded. Look first; --replace <path> for each one uploads it and sets the older one aside in the bucket.${some(unnamed, 1000)}`)
  for (const p of named) if (!other.some((x) => x.path === p)) throw new Error(`--replace ${p}: the bucket has nothing different there`)
  if (recording()) throw new Error('a recording is running; push after it stops')
  const at = new Date(now()).toISOString()
  const replaced = other.length ? await setAside(bucket, fresh.key, other.map((x) => x.path), at) : []
  log(`uploading ${before.length} files, ${list.length - before.length} are there already`)
  await bucket.push(before.map((x) => x.path))
  for (const u of list) { // a file that changed during the upload stops here
    const file = path.join(fresh.home, u.path)
    if (identity(file) !== ids.get(u.path) && md5File(file) !== sums.get(u.path)) throw new Error(`${u.path} changed during the upload: run yt archive plan again`)
  }
  const bad = notHeld(list, sums, await bucket.list(list.map((u) => u.path)))
  if (bad.length) throw new Error(`${bad.length} files did not check out after the upload. Run yt archive push again.${some(bad)}`)

  const m = await mergedManifest(bucket, fresh.output, fresh.key)
  for (const u of list) m.files[u.path] = { size: u.size, md5: sums.get(u.path), pushedAt: at, ...(u.shorts ? { shorts: u.shorts } : {}) }
  m.pushes.push({ at, commit: headOf(fresh.root), files: list.length, bytes: plan.counts.upload.bytes, plan: plan.hash, ...(replaced.length ? { replaced } : {}) })
  writeWhole(manifestFile(fresh.output), JSON.stringify(m))
  await bucket.push([path.join(fresh.key, 'archive', 'manifest.json')])
  return { files: list.length, uploaded: before.length, bytes: plan.counts.upload.bytes }
}
