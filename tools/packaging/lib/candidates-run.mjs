// Reads the files the candidates check needs and runs it. Used by yt packaging candidates, the final yt packaging check
// and yt rec preflight, so all three see the same result. Never throws on a bad file: the reason comes back as a problem.
import fs from 'node:fs'
import path from 'node:path'

import { factRefs } from '../../hook/lib/refs.mjs'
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
  let refs
  try {
    refs = factRefs({ root, config, fixture, momentsRequired: false })
  } catch (e) {
    return { ...base, missing: false, doc, problems: [e.message] }
  }
  if (mode === 'after' && !refs.momentIds) return { ...base, missing: false, doc, problems: ['no moments/moments.json yet; run /yt:moments first'] }
  let local = {}
  try { local = JSON.parse(fs.readFileSync(path.join(root, 'video.json'), 'utf8')) } catch { /* the config loader already refused a bad video.json */ }
  const priv = privacyWords(config, { root })
  const r = checkCandidates(doc, { config, local, privacy: priv.words, refs, mode })
  return { ...base, missing: false, doc, problems: r.problems, stale: r.stale, warnings: r.warnings }
}

/**
 * The rec preflight line for a runCandidates result: { ok, warn, detail }. A folder that requires candidates fails when the
 * file is missing, fails its check, or has no pick; an older folder gets the same reasons as a warning that does not fail.
 */
export function candidatesPreflight(run) {
  let reason = ''
  if (run.missing) reason = 'no packaging/candidates.json; /yt:candidates drafts it from the hook pick'
  else if (run.problems.length) reason = `the candidates have ${run.problems.length} problem${run.problems.length > 1 ? 's' : ''} (${run.problems[0]}); run yt packaging candidates`
  else if (!run.doc?.pick) reason = 'no pick: the owner picks a title and a thumbnail (/yt:candidates)'
  if (!reason) return { ok: true, warn: false, detail: '' }
  if (run.required) return { ok: false, warn: false, detail: reason }
  return { ok: true, warn: true, detail: `${reason} (a folder from before candidates, so only a warning)` }
}
