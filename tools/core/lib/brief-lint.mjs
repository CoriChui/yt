// yt brief lint: an agent brief carries one job (owner, 2026-12-14: five helpers were each given four to six items and
// stopped at the 150k handoff with nothing built). More than two jobs warns.
// Jobs are counted from the brief's own list: numbered or bulleted items under a heading that names tasks or jobs, else
// all top-level numbered items, plus a count of "and then" / "also" / "plus" joins in a plain paragraph is NOT used
// (it guessed wrong). Counting is deliberately simple and says what it counted, so the lead can overrule it.
export const MAX_JOBS = 2

const ITEM = /^(\d+[.)]|[-*])\s+(.*\S)/
const HEAD = /^#{1,6}\s*(.*)$/
const JOB_HEAD = /\b(tasks?|jobs?|todo|to do|steps?|do|changes?|asks?|items?)\b/i

/** { jobs: string[], count, warn } for a brief's text. */
export function lintBrief(text) {
  const lines = String(text).split('\n')
  let inJobs = false
  let sawJobHead = false
  const underHead = []
  const numbered = []
  for (const line of lines) {
    const h = line.match(HEAD)
    if (h) { inJobs = JOB_HEAD.test(h[1]); sawJobHead ||= inJobs; continue }
    const it = line.match(ITEM)
    if (!it) continue
    if (inJobs) underHead.push(it[2])
    if (/^\d+[.)]/.test(line)) numbered.push(it[2])
  }
  const jobs = sawJobHead && underHead.length ? underHead : numbered
  return { jobs, count: jobs.length, warn: jobs.length > MAX_JOBS }
}
