// The candidates check: packaging/candidates.json holds 3 thumbnail ideas and 10 title candidates, written and checked
// before recording, and the owner's pick. The thumbnail comes first, right after the idea, and the titles after its pick
// (owner, 2026-12-09), so an empty title list is not written yet, not a problem. Pure: the caller reads the files
// (candidates-run.mjs).
// Fact refs are checked by the hook's own code (tools/hook/lib/score.mjs), so a ref means the same thing in both.
import { factProblems } from '../../hook/lib/score.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { flat, lineProblems, shownRules, thumbnailRepeat, titleStyleWarnings } from './check.mjs'
import { foldTerms } from './fold.mjs'

/** Shared terms over the smaller set's size; 0 when either has fewer than 2 terms (one word is never compared). */
export function sameShare(a, b) {
  if (a.length < 2 || b.length < 2) return 0
  const inB = new Set(b)
  const shared = a.filter(t => inB.has(t)).length
  return shared / Math.min(a.length, b.length)
}

const wordCount = text => String(text ?? '').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length
const sameSet = (a, b) => a.length === b.length && a.every(t => b.includes(t))
const lettersOnly = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const isRealDate = d => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d // utc-date: calendar math or an API day, not an owner stamp
}
const planned = ref => String(ref).startsWith('planned:')

/**
 * doc: the parsed candidates.json. refs: { evidenceRefs, outlierIds, momentIds } as the hook builds them. mode: 'before'
 * (planned refs are fine) or 'after' (recording is done: a planned ref marks its candidate stale; momentIds must be a Set).
 * Returns { problems: string[], stale: { titles: Set, thumbnails: Set }, warnings: string[] }; indexes are 1-based and problems name them. Warnings are creator advice (R10) and never fail a folder.
 */
export function checkCandidates(doc, { config, privacy = [], refs, mode = 'before' }) {
  const stale = { titles: new Set(), thumbnails: new Set() }
  const schema = validate('packaging-candidates', doc)
  if (schema.length) return { problems: schema, stale, warnings: [] }
  const cfg = config.packaging.candidates
  const titleMax = config.packaging.titleMax ?? 60
  const rules = shownRules(config, privacy)
  const problems = []
  const warnings = []
  const add = (where, message) => problems.push(`${where}: ${message}`)

  // no titles yet: the title stage comes after the thumbnail pick (the rec preflight still wants both)
  if (doc.titles.length && doc.titles.length < cfg.titles) problems.push(`needs ${cfg.titles} titles, has ${doc.titles.length}`)
  if (!doc.titles.length && doc.pick?.title) problems.push('pick: a title is picked but there are no titles')
  if (doc.thumbnails.length !== cfg.thumbnails) problems.push(`needs ${cfg.thumbnails} thumbnail ideas, has ${doc.thumbnails.length}`)

  doc.titles.forEach((t, k) => {
    const where = `title ${k + 1}`
    if (!t.text.trim()) add(where, 'empty')
    else if (t.text.length > titleMax) add(where, `${t.text.length} characters; the limit is ${titleMax}`)
    for (const p of lineProblems(where, t.text, rules)) add(p.where, p.message)
    warnings.push(...titleStyleWarnings(where, t.text, cfg))
    problems.push(...factProblems({ id: where, facts: t.facts.map(ref => ({ text: t.text, ref })) }, { ...refs, mode: 'score' }))
    if (mode === 'after' && t.facts.some(planned)) stale.titles.add(k + 1)
  })

  const terms = doc.titles.map(t => foldTerms(t.text, cfg.genericWords))
  for (let i = 0; i < doc.titles.length; i++) {
    for (let j = i + 1; j < doc.titles.length; j++) {
      const flatSame = lettersOnly(doc.titles[i].text) !== '' && lettersOnly(doc.titles[i].text) === lettersOnly(doc.titles[j].text)
      const share = sameShare(terms[i], terms[j])
      if (flatSame) problems.push(`titles ${i + 1} and ${j + 1} are the same title (they differ only by case or punctuation); change one`)
      else if (share >= cfg.sameShare) problems.push(`titles ${i + 1} and ${j + 1} share ${Math.round(share * 100)}% of their words: one title said twice; change one`)
    }
  }

  doc.thumbnails.forEach((t, k) => {
    const where = `thumbnail ${k + 1}`
    if (!/^(planned|moment):/.test(t.moment)) add(where, `the moment "${t.moment}" must be planned: or moment: (a thumbnail shows a real frame)`)
    else problems.push(...factProblems({ id: where, facts: [{ text: t.idea, ref: t.moment }] }, { ...refs, mode: 'score' }))
    const n = wordCount(t.words)
    if (n > cfg.thumbnailWordsMax) add(where, `${n} words of text; the limit is ${cfg.thumbnailWordsMax}`)
    if (t.words.trim()) for (const p of lineProblems(where, t.words, rules)) add(p.where, p.message)
    if (mode === 'after' && planned(t.moment)) stale.thumbnails.add(k + 1)
  })
  for (let i = 0; i < doc.thumbnails.length; i++) {
    for (let j = i + 1; j < doc.thumbnails.length; j++) {
      const a = doc.thumbnails[i]
      const b = doc.thumbnails[j]
      if (sameSet(foldTerms(a.idea, cfg.genericWords), foldTerms(b.idea, cfg.genericWords)) && sameSet(foldTerms(a.moment, cfg.genericWords), foldTerms(b.moment, cfg.genericWords))) {
        problems.push(`thumbnails ${i + 1} and ${j + 1} are the same idea twice (same picture, same moment); change one`)
      }
    }
  }

  const pick = doc.pick
  if (pick) {
    if (pick.title === undefined) { /* the title is picked after the thumbnail */ }
    else if (pick.title > doc.titles.length) add('pick', `title ${pick.title} is not a title (1 to ${doc.titles.length})`)
    else if (stale.titles.has(pick.title)) add('pick', `title ${pick.title} is stale (its planned fact never became a moment); ask the owner again`)
    if (pick.thumbnail === undefined) { /* an older pick may name the title first */ }
    else if (pick.thumbnail > doc.thumbnails.length) add('pick', `thumbnail ${pick.thumbnail} is not a thumbnail idea (1 to ${doc.thumbnails.length})`)
    else if (stale.thumbnails.has(pick.thumbnail)) add('pick', `thumbnail ${pick.thumbnail} is stale (its planned moment never became a moment); ask the owner again`)
    if (!pick.words.trim()) add('pick', "words must hold the owner's words")
    if (!isRealDate(pick.date)) add('pick', `date ${pick.date} is not a real day (YYYY-MM-DD)`)
  }
  // R10: a warning on the picked pair, never a problem
  if (pick && pick.title !== undefined && pick.thumbnail !== undefined && pick.title <= doc.titles.length && pick.thumbnail <= doc.thumbnails.length) {
    const words = doc.thumbnails[pick.thumbnail - 1].words
    const title = doc.titles[pick.title - 1].text
    const share = thumbnailRepeat(words, title, cfg.genericWords)
    if (share >= cfg.thumbnailRepeatShare) {
      const inTitle = new Set(foldTerms(title, cfg.genericWords))
      const hit = foldTerms(words, cfg.genericWords).filter(t => inTitle.has(t))
      warnings.push(`thumbnail ${pick.thumbnail} has ${Math.round(share * 100)}% of its words in title ${pick.title} (${hit.join(', ')}); let the picture say what the title does not (R10)`)
    }
  }
  return { problems, stale, warnings }
}

/**
 * The final check's view of the candidates: the upload title must be one of the candidate titles (the same `flat` folding the
 * packaging check uses, so curly quotes, spacing and case do not matter), and not a stale one. A thumbnail text that is none of
 * the candidates' words is a warning. doc null with no problems: no candidates.json; that is a problem in a folder that requires it
 * (video.json candidatesRequired) and a warning in one made before candidates. `problems`: what the set check found; they
 * fail a folder that requires candidates and only warn in an old one. Returns { problems: [{ where, message }], warnings }.
 */
export function finalCandidateCheck({ upload, doc, stale = { titles: new Set(), thumbnails: new Set() }, required, problems = [] }) {
  const out = []
  const warnings = []
  if (!doc && !problems.length) {
    if (required) out.push({ where: 'candidates', message: 'no packaging/candidates.json; the title must come from it (/yt:candidates)' })
    else warnings.push('no packaging/candidates.json (a folder from before candidates), so the title is not checked against a candidate list; /yt:candidates writes one')
    return { problems: out, warnings }
  }
  for (const m of problems) {
    if (required) out.push({ where: 'candidates', message: m })
    else warnings.push(`candidates: ${m}`)
  }
  // an unreadable file or one of the wrong shape: its problems are the report, the title cannot be matched against it
  const listOf = (v) => Array.isArray(v) && v.every(x => x && typeof x === 'object')
  if (!doc || !listOf(doc.titles) || !listOf(doc.thumbnails)) return { problems: out, warnings }
  const want = flat(upload.title)
  const at = doc.titles.findIndex(t => flat(t.text) === want)
  if (at < 0) out.push({ where: 'title', message: `"${upload.title}" is not one of the candidate titles in packaging/candidates.json; use one, or add it to the list first (it must pass the same checks)` })
  else if (stale.titles.has(at + 1)) out.push({ where: 'title', message: `candidate title ${at + 1} is stale (its planned fact never became a moment); pick another or fix the list with the owner` })
  const text = flat(upload.thumbnailText)
  if (typeof upload.thumbnailText === 'string' && !doc.thumbnails.some(t => flat(t.words) === text)) {
    warnings.push(`thumbnail text "${upload.thumbnailText}" is none of the candidates' words; add the thumbnail idea to packaging/candidates.json`)
  }
  return { problems: out, warnings }
}
