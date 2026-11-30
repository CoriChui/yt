// What is in a video's output folder. Links are listed and never followed. The top folder archive/ is this tool's own.
import fs from 'node:fs'
import path from 'node:path'

export const OWN = 'archive'

/** The files under `output`: [{ rel, size, mtimeMs, link }], sorted by rel. A folder it can't read throws. */
export function scan(output) {
  const out = []
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (r === OWN) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p, r)
      else {
        const st = fs.lstatSync(p)
        out.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs, link: !e.isFile() })
      }
    }
  }
  walk(output, '')
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1))
}

/** One form of a path for comparing: the disk ignores case and the accent form, so a list's spelling may differ from the disk's. */
export const same = (p) => p.normalize('NFC').toLowerCase()

export const within = (p, dir) => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`)
