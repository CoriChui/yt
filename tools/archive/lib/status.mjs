// How much each video takes on the disk and in the bucket. Reads only.
import fs from 'node:fs'
import path from 'node:path'

import { countsOf, costText, readManifest, readPlan, sizeText, survey } from './plan.mjs'
import { scan } from './scan.mjs'

const sum = (list) => list.reduce((n, f) => n + f.size, 0)

function bucketText(output) {
  try {
    const m = readManifest(output)
    if (!m) return 'nothing in the bucket'
    const n = sum(Object.values(m.files))
    return `${sizeText(n)} in the bucket (${costText(n)})`
  } catch (e) { return e.message }
}

export function statusOne({ root, config, home, film }) {
  const s = survey({ root, config, home, film })
  const c = countsOf(s)
  const known = readManifest(s.output)?.files ?? {}
  const ready = s.entries.filter((e) => e.remove && (!e.upload || known[path.join(s.key, e.rel)]?.size === e.size))
  return [`${config.slug}: ${sizeText(c.all.bytes)} on disk, ${bucketText(s.output)}`, `  can be freed: ${sizeText(c.remove.bytes)}, of it ${sizeText(sum(ready))} needs no more upload`].join('\n')
}

export function statusAll({ config }) {
  const base = config.paths.outputBase
  const rows = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^[._]/.test(e.name)).map((e) => {
    const dir = path.join(base, e.name)
    let size
    try { size = sum(scan(dir)) } catch { return { size: 0, text: `${e.name}: can't be read` } }
    let can = 'no plan yet'
    try { const p = readPlan(dir); can = `${sizeText(p.counts.remove.bytes)} can be freed by the plan of ${p.at.slice(0, 10)}` } catch (err) { if (!/no plan yet/.test(err.message)) can = err.message }
    return { size, text: `${e.name}: ${sizeText(size)} on disk, ${bucketText(dir)}, ${can}` }
  })
  const total = sum(rows)
  const s = fs.statfsSync(base)
  return [...rows.sort((a, b) => b.size - a.size).map((r) => r.text), `all: ${sizeText(total)}, the disk has ${sizeText(s.bavail * s.bsize)} free`].join('\n')
}
