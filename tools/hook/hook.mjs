#!/usr/bin/env node
// yt hook score [--fixture pitch.json] [--candidates file]   check, rank and report hook/candidates.json; the file must list the Hook rule ids it applied (rulesApplied), else the Hook section is printed and /yt:hook is named
// yt hook families                                          the angle families of this channel's table, one a line (none when the table is empty)
// yt hook pick <id> --words "<owner's words>" | --clear       record the owner's pick
// yt hook check [--fixture pitch.json]                       after recording: drop candidates whose planned facts never became moments
// The agent writes the candidates; this checks and records. See commands/hook.md.
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { citeProblem, ruleSection } from '../core/lib/creator-rules.mjs'
import { validate } from '../core/lib/validate.mjs'
import { judgmentStatus, pickProblem } from '../rules/lib/judgment.mjs'
import { freeOpening, isFree, readFreeMap } from '../core/lib/free-voice.mjs'
import { openingProblems } from '../core/lib/speech.mjs'
import { factProblems, pitchRefs, scoreCandidates } from './lib/score.mjs'
import { renderBrief, renderCandidates, renderCheck } from './lib/report.mjs'
import { readJson as readJsonThrowing, readMomentIds, readOutliers, readPitch, readRefsReport, readTags } from './lib/refs.mjs'

const USAGE = 'usage: yt hook families | yt hook score [--fixture pitch.json] | yt hook pick <id> --words "<owner\'s words>" | yt hook pick --clear | yt hook check [--fixture pitch.json]'

function fail(msg, code = 1) {
  console.error(`yt hook: ${msg}`)
  process.exit(code)
}

function option(args, name) {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  const v = args[i + 1]
  args.splice(i, 2)
  return v ?? null
}

// The loaders live in lib/refs.mjs (the packaging candidates check uses them too); here an error becomes a failure.
function guarded(fn) {
  return (...args) => {
    try { return fn(...args) } catch (e) { fail(e.message) }
  }
}
const readJson = guarded(readJsonThrowing)

function project() {
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  if (!root) fail(`run yt hook in a video folder (no video.json in ${process.cwd()} or above)`)
  const { config } = loadConfigOrExit(root, 'yt hook')
  return { root, config }
}

function loadCandidates(root, file) {
  const path = resolve(root, file ?? 'hook/candidates.json')
  const doc = readJson(path, 'the candidates file')
  if (doc.missing) fail(`${path} does not exist; the agent writes it first (see /yt:hook)`)
  const errors = validate('hook-candidates', doc.value)
  if (errors.length) fail(`${path} does not match the candidates schema:\n${errors.map(e => `  ${e}`).join('\n')}`)
  const seen = new Set()
  for (const c of doc.value.candidates) {
    if (seen.has(c.id)) fail(`${path}: candidate id ${c.id} is used more than once; every candidate needs its own id`)
    seen.add(c.id)
  }
  return doc.value
}

const loadMoments = guarded((root, required) => readMomentIds(root, { required }))
const loadPitch = guarded(readPitch)
const loadOutliers = guarded(readOutliers)
const loadTags = guarded(readTags)
const loadRefs = guarded(readRefsReport)

function score(args) {
  const fixture = option(args, '--fixture')
  const candidatesFile = option(args, '--candidates')
  const { root, config } = project()
  const doc = loadCandidates(root, candidatesFile)
  // yt hook score used to run without the Hook rules ever loading; the file must cite the ones applied (a raw run prints the section)
  const rules = guarded(ruleSection)('Hook')
  const uncited = citeProblem(doc.rulesApplied, rules, { command: 'yt hook score', slash: '/yt:hook' })
  if (uncited) fail(`hook/candidates.json ${uncited}`)
  const pitch = loadPitch(config, fixture)
  const outliers = loadOutliers(root)
  const tags = loadTags(root)
  const { rows, skipped, problems, warnings } = scoreCandidates(doc, { table: config.hook, outliers, tags, pitch, momentIds: loadMoments(root, false), speech: config.speech, refs: loadRefs(root) })
  if (problems.length) fail(`fix these in the candidates, never by inventing a ref (nothing written):\n${problems.map(p => `  ${p}`).join('\n')}`)
  for (const w of warnings) console.error(`yt hook: warning: ${w}`)
  // free take: the opening as it was really said (the trimmed transcript), against the same speech checks; warnings only
  const spoken = isFree(config) ? readFreeMap(config) : null
  if (spoken && config.speech?.opening) {
    const text = freeOpening(spoken, config.speech.opening.windowSec ?? 20)
    for (const p of openingProblems(text, config.speech.opening)) console.error(`yt hook: warning: the spoken opening (free take, trimmed): ${p.id}: ${p.detail}`)
  }
  const meta = { date: new Date().toLocaleDateString('sv'), title: config.title, slug: config.slug, table: config.hook, skipped, rules, cited: doc.rulesApplied }
  mkdirSync(join(root, 'hook'), { recursive: true })
  writeFileSync(join(root, 'hook', 'candidates.md'), renderCandidates(rows, meta))
  writeFileSync(join(root, 'hook', 'bakeoff-brief.md'), renderBrief(rows, meta))
  console.log(`yt hook: ${rows.length} candidates ranked in hook/candidates.md (${rows.map(r => `${r.id} ${r.verdict}`).join(', ')}); bakeoff brief in hook/bakeoff-brief.md\nHook rules applied: ${doc.rulesApplied.join(', ')} (creator-rules.md, Hook section)`)
}

function pick(args) {
  const { root } = project()
  const file = join(root, 'hook', 'pick.json')
  // Every verdict stays on record: pick.json is the current pick, picks.jsonl the history.
  const history = entry => appendFileSync(join(root, 'hook', 'picks.jsonl'), JSON.stringify(entry) + '\n')
  const earlier = readJson(file, 'the pick').value ?? null
  if (args.includes('--clear')) {
    rmSync(file, { force: true })
    history({ cleared: earlier?.id ?? null, at: new Date().toISOString() })
    console.log(earlier ? `yt hook: pick ${earlier.id} cleared (the owner had said: "${earlier.words}"); it stays in hook/picks.jsonl` : 'yt hook: there was no pick')
    return
  }
  const words = option(args, '--words')
  const id = args[0]
  if (!id || !words) fail(`the owner's pick needs an id and their words. ${USAGE}`, 2)
  const doc = loadCandidates(root)
  const c = doc.candidates.find(x => x.id === id)
  if (!c) fail(`no candidate ${id} in hook/candidates.json`)
  if (c.skipped) fail(`${id} is a skipped family (${c.family}), not a candidate`)
  // the judge scores the candidates before the owner sees them: a dropped one is refused, an unjudged set is said
  const { config } = project()
  const judged = judgmentStatus({ root, config, step: 'hook' })
  if (judged.dropped.has(id)) fail(`${id} was dropped by the judge (${(judged.byId.get(id)?.fails ?? []).map((f) => f.id).join(', ')}); ask the owner again`)
  const unjudged = pickProblem(judged, id)
  if (unjudged) console.log(`yt hook: warning: ${unjudged}`)
  const entry = { id, family: c.family, sentence: c.sentence, words, at: new Date().toISOString() }
  mkdirSync(join(root, 'hook'), { recursive: true })
  writeFileSync(file, JSON.stringify(entry, null, 2) + '\n')
  history(entry)
  console.log(`yt hook: picked ${id} (${c.family}): "${c.sentence}"`)
  if (earlier) console.log(`yt hook: this replaces ${earlier.id} (the owner had said: "${earlier.words}"); both stay in hook/picks.jsonl`)
  console.log('undo: yt hook pick --clear')
}

function check(args) {
  const fixture = option(args, '--fixture')
  const { root, config } = project()
  const momentIds = loadMoments(root, true)
  const doc = loadCandidates(root)
  const picked = readJson(join(root, 'hook', 'pick.json'), 'the pick').value ?? null
  const pick = picked?.id ?? null
  if (picked) {
    const c = doc.candidates.find(x => x.id === picked.id)
    if (!c || c.skipped || c.sentence !== picked.sentence) fail(`the pick no longer matches hook/candidates.json: ${picked.id} "${picked.sentence}" ${!c || c.skipped ? 'is gone' : 'was rewritten after the owner picked it'}. Ask the owner and re-pick with yt hook pick (nothing written)`)
  }
  const { refsLines, refsVideos } = loadRefs(root)
  const refs = { ...pitchRefs(loadPitch(config, fixture)), refsLines, refsVideos }
  for (const o of loadOutliers(root)) if (o?.id) refs.outlierIds.add(o.id)
  const kept = []
  const dropped = []
  for (const c of doc.candidates) {
    if (c.skipped) continue
    const unmapped = c.facts.filter(f => factProblems({ id: c.id, facts: [f] }, { ...refs, momentIds, mode: 'check' }).length)
    if (unmapped.length) dropped.push({ id: c.id, unmapped: unmapped.map(({ text, ref }) => ({ text, ref })) })
    else kept.push(c.id)
  }
  const result = { kept, dropped, pick, pickKept: pick !== null && kept.includes(pick) }
  writeFileSync(join(root, 'hook', 'check.json'), JSON.stringify(result, null, 2) + '\n')
  writeFileSync(join(root, 'hook', 'check.md'), renderCheck(result, doc, { title: config.title, date: new Date().toLocaleDateString('sv') }))
  console.log(`yt hook: ${kept.length} kept (${kept.join(', ') || 'none'}), ${dropped.length} dropped (${dropped.map(d => d.id).join(', ') || 'none'}); see hook/check.md`)
  if (pick && !result.pickKept) {
    const facts = dropped.find(d => d.id === pick).unmapped.map(u => `  - ${u.text} (${u.ref})`).join('\n')
    fail(`the owner's pick, ${pick}, was dropped. These facts did not hold:\n${facts}`)
  }
}

const [sub, ...rest] = process.argv.slice(2)
function families() {
  const { config } = project()
  for (const f of Object.keys(config.hook?.families ?? {})) console.log(f)
}

if (sub === 'score') score(rest)
else if (sub === 'families') families()
else if (sub === 'pick') pick(rest)
else if (sub === 'check') check(rest)
else fail(USAGE, 2)
