#!/usr/bin/env node
// yt hook score [--fixture pitch.json] [--candidates file]   check, rank and report hook/candidates.json
// yt hook pick <id> --words "<owner's words>" | --clear       record the owner's pick
// yt hook check [--fixture pitch.json]                       after recording: drop candidates whose planned facts never became moments
// The agent writes the candidates; this checks and records. See skills/hook/SKILL.md.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { findPitch } from '../init/lib/pitch.mjs'
import { factProblems, pitchRefs, scoreCandidates } from './lib/score.mjs'
import { renderBrief, renderCandidates, renderCheck } from './lib/report.mjs'

const USAGE = 'usage: yt hook score [--fixture pitch.json] | yt hook pick <id> --words "<owner\'s words>" | yt hook pick --clear | yt hook check [--fixture pitch.json]'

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

function readJson(file, what) {
  if (!existsSync(file)) return { missing: true }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (e) {
    fail(`${file}: ${what} is not valid JSON (${e.message})`)
  }
}

function project() {
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  if (!root) fail(`run yt hook in a video folder (no video.json in ${process.cwd()} or above)`)
  const { config, errors } = loadConfig(root)
  for (const e of errors) console.error(`yt hook: config problem, defaults used: ${e}`)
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

// The ids in moments/moments.json, or null when there is no such file yet.
function loadMoments(root, required) {
  const file = join(root, 'moments', 'moments.json')
  const doc = readJson(file, 'the moments file')
  if (doc.missing) {
    if (required) fail(`${file} does not exist; run /yt:moments first, then check the hook`)
    return null
  }
  if (!Array.isArray(doc.value) || !doc.value.every(m => typeof m?.id === 'string' && m.id)) fail(`${file} must be an array of moments, each with a string id`)
  return new Set(doc.value.map(m => m.id))
}

function loadPitch(config, fixture) {
  try {
    return findPitch(config.pitch.id, { dbPath: join(config.scout.root, config.scout.db), fixturePath: fixture ? resolve(fixture) : config.scout.fixture })
  } catch (e) {
    fail(`could not read pitch ${config.pitch?.id}, so its evidence can't be checked: ${e.message}`)
  }
}

// A list of rows, each an object with an id, or an empty list when the file isn't there yet.
function loadRows(file, what, fix) {
  const doc = readJson(file, what)
  if (doc.missing) return []
  if (!Array.isArray(doc.value)) fail(`${file}: ${what} must be a list (a JSON array); ${fix}`)
  const i = doc.value.findIndex(r => !r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id)
  if (i >= 0) fail(`${file}: ${what} must hold rows that are each an object with an id; entry ${i + 1} is not. ${fix}`)
  return doc.value
}

const loadOutliers = root => loadRows(join(root, 'hook', 'outliers', 'outliers.json'), 'the outlier results', 'run yt outliers search again to rewrite it')
const loadTags = root => loadRows(join(root, 'hook', 'outlier-tags.json'), 'the outlier tags', 'the agent writes it from outliers.json (see /yt:hook)')

function score(args) {
  const fixture = option(args, '--fixture')
  const candidatesFile = option(args, '--candidates')
  const { root, config } = project()
  const doc = loadCandidates(root, candidatesFile)
  const pitch = loadPitch(config, fixture)
  const outliers = loadOutliers(root)
  const tags = loadTags(root)
  const { rows, skipped, problems } = scoreCandidates(doc, { table: config.hook, outliers, tags, pitch, momentIds: loadMoments(root, false) })
  if (problems.length) fail(`fix these in the candidates, never by inventing a ref (nothing written):\n${problems.map(p => `  ${p}`).join('\n')}`)
  const meta = { date: new Date().toLocaleDateString('sv'), title: config.title, slug: config.slug, table: config.hook, skipped }
  mkdirSync(join(root, 'hook'), { recursive: true })
  writeFileSync(join(root, 'hook', 'candidates.md'), renderCandidates(rows, meta))
  writeFileSync(join(root, 'hook', 'bakeoff-brief.md'), renderBrief(rows, meta))
  console.log(`yt hook: ${rows.length} candidates ranked in hook/candidates.md (${rows.map(r => `${r.id} ${r.verdict}`).join(', ')}); bakeoff brief in hook/bakeoff-brief.md`)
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
  const refs = pitchRefs(loadPitch(config, fixture))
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
if (sub === 'score') score(rest)
else if (sub === 'pick') pick(rest)
else if (sub === 'check') check(rest)
else fail(USAGE, 2)
