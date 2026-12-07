// What is in a video's output folder. Links are listed and never followed. This tool's own two files in archive/ are left out.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const OWN = 'archive'
export const OURS = /^archive\/(plan|manifest)\.json(\.\d+\.tmp)?$/i

/** The files under `dir` with the macOS locked flag (uchg or schg), as a Set of rels. unlink fails on them. */
export function lockedIn(dir, run = spawnSync) {
  if (process.platform !== 'darwin') return new Set()
  const r = run('find', [dir, '(', '-flags', '+uchg', '-o', '-flags', '+schg', ')', '-print0'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error || r.status !== 0) throw new Error('find did not run, so locked files are not known')
  return new Set(r.stdout.split('\0').filter(Boolean).map((p) => path.relative(dir, p)))
}

/** The files under `output`: [{ rel, size, mtimeMs, link, locked? }], sorted by rel. A folder it can't read throws. */
export function scan(output, locked = lockedIn(output)) {
  const out = []
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (OURS.test(r)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p, r)
      else {
        const st = fs.lstatSync(p)
        out.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs, link: !e.isFile(), ...(locked.has(r) ? { locked: true } : {}) })
      }
    }
  }
  walk(output, '')
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1))
}

/** One form of a path for comparing: the disk ignores case and the accent form, so a list's spelling may differ from the disk's. */
export const same = (p) => p.normalize('NFC').toLowerCase()

export const within = (p, dir) => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`)
