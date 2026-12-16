// yt brief lint <file>   warn when an agent brief has more than 2 jobs (one job per helper)
// Counts the items under a heading that names tasks, jobs or steps, else the numbered items. Always exits 0 unless the file is
// missing: it is a warning. docs/how-to/lock-the-writers.md
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import { MAX_JOBS, lintBrief } from '../core/lib/brief-lint.mjs'

export const USAGE = 'usage: yt brief lint <file>'

export function main(argv, { out = console.log } = {}) {
  const [verb, file] = argv
  if (verb !== 'lint' || !file) throw new Error(USAGE)
  const r = lintBrief(fs.readFileSync(file, 'utf8'))
  if (r.warn) {
    out(`warning: ${file} has ${r.count} jobs, the limit is ${MAX_JOBS} (owner, 2026-12-14: one job per helper). Split it into one brief per job:`)
    r.jobs.forEach((j, i) => out(`  ${i + 1}. ${j.slice(0, 100)}`))
  } else out(`${file}: ${r.count} job${r.count === 1 ? '' : 's'}, fine`)
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exit(main(process.argv.slice(2)) ? 0 : 1) } catch (e) { console.error(e.message); process.exit(2) }
}
