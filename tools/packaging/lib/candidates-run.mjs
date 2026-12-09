// Reads the files the candidates check needs and runs it. Used by yt packaging candidates, the final yt packaging check
// and yt rec preflight, so all three see the same result. Never throws on a bad file: the reason comes back as a problem.
import fs from 'node:fs'
import path from 'node:path'

import { factRefs } from '../../hook/lib/refs.mjs'
import { judgmentStatus, pickProblem } from '../../rules/lib/judgment.mjs'
import { checkCandidates } from './candidates.mjs'
import { privacyWords } from './check.mjs'

const NONE = () => ({ titles: new Set(), thumbnails: new Set() })

/**
 * { file, missing, required, doc, problems, stale }. required: video.json says candidatesRequired: true. mode 'after' needs
 * moments/moments.json (otherwise one problem says to run /yt:moments). A missing file is `missing: true` with no problems;
 * what that means is for the caller (a problem in a folder that requires candidates, a warning in an old one).
 */
export function runCandidates({ root, config, fixture = null, mode = 'before' }) {
  const file = path.join(root, 'packaging', 'candidates.json')
  const required = config.candidatesRequired === true
  const base = { file, required, stale: NONE(), warnings: [] }
  if (!fs.existsSync(file)) return { ...base, missing: true, doc: null, problems: [] }
  let doc
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return { ...base, missing: false, doc: null, problems: [`packaging/candidates.json is not valid JSON (${e.message})`] }
  }
  const judgment = judgmentStatus({ root, config, step: 'packaging' })
  const judged = { judgment, judged: judgedProblems(doc, judgment) }
  let refs
  try {
    refs = factRefs({ root, config, fixture, momentsRequired: false })
  } catch (e) {
    return { ...base, ...judged, missing: false, doc, problems: [e.message] }
  }
  if (mode === 'after' && !refs.momentIds) return { ...base, ...judged, missing: false, doc, problems: ['no moments/moments.json yet; run /yt:moments first'] }
  const priv = privacyWords(config, { root })
  const r = checkCandidates(doc, { config, privacy: priv.words, refs, mode })
  return { ...base, ...judged, missing: false, doc, problems: r.problems, stale: r.stale, warnings: r.warnings }
}

/**
 * What the judge's scores say about this set: the judgment's own problems (not judged, stale, a failing option kept) and a
 * pick on an unjudged, stale or dropped option. yt packaging candidates fails on them; the final check and the rec preflight
 * only warn, so a video picked before the judge existed is not blocked. A pick made the day before the judgment or earlier
 * was made without the scores: a warning that says to show them.
 */
export function judgedProblems(doc, judgment) {
  const problems = [...judgment.problems]
  const warnings = []
  const pick = doc?.pick
  if (pick && judgment.state !== 'none') {
    const ids = [pick.title !== undefined && `title-${pick.title}`, pick.thumbnail !== undefined && `thumbnail-${pick.thumbnail}`].filter(Boolean)
    const own = judgment.state === 'fresh' ? ids.map((id) => pickProblem(judgment, id)) : [pickProblem(judgment, ids[0])]
    problems.push(...own.filter(Boolean).map((m) => `pick: ${m}`))
    const at = String(judgment.doc?.judge?.at ?? '').slice(0, 10)
    if (judgment.state === 'fresh' && at && typeof pick.date === 'string' && pick.date < at) warnings.push(`the pick (${pick.date}) was made before the judge scored the set (${at}); show the owner the scores and ask whether it stands`)
  }
  return { problems, warnings }
}

/**
 * The rec preflight line for a runCandidates result: { ok, warn, detail }. A folder that requires candidates fails when the
 * file is missing, fails its check, or has no pick; an older folder gets the same reasons as a warning that does not fail.
 */
export function candidatesPreflight(run) {
  let reason = ''
  const pick = run.doc?.pick
  if (run.missing) reason = 'no packaging/candidates.json; /yt:candidates drafts the thumbnail ideas from the idea'
  else if (run.problems.length) reason = `the candidates have ${run.problems.length} problem${run.problems.length > 1 ? 's' : ''} (${run.problems[0]}); run yt packaging candidates`
  else if (!pick) reason = 'no pick: the owner picks a thumbnail, then a title (/yt:candidates)'
  else if (pick.thumbnail === undefined) reason = 'no thumbnail pick: the owner picks the thumbnail first (/yt:candidates)'
  else if (pick.title === undefined) reason = Array.isArray(run.doc.titles) && run.doc.titles.length ? 'no title pick: the owner picks the title (/yt:candidates)' : 'no titles yet: /yt:candidates writes them after the thumbnail pick'
  if (!reason && run.judged?.problems.length) return { ok: true, warn: true, detail: `${run.judged.problems[0]} (yt packaging candidates)` }
  if (!reason) return { ok: true, warn: false, detail: '' }
  if (run.required) return { ok: false, warn: false, detail: reason }
  return { ok: true, warn: true, detail: `${reason} (a folder from before candidates, so only a warning)` }
}
