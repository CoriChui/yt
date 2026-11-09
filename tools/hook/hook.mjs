#!/usr/bin/env node
// yt hook score [--fixture pitch.json] [--candidates file]   check, rank and report hook/candidates.json
// yt hook pick <id> --words "<owner's words>" | --clear       record the owner's pick
// The agent writes the candidates; this checks and records. See skills/hook/SKILL.md.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { findPitch } from '../init/lib/pitch.mjs'
import { scoreCandidates } from './lib/score.mjs'
import { renderBrief, renderCandidates } from './lib/report.mjs'

const USAGE = 'usage: yt hook score [--fixture pitch.json] | yt hook pick <id> --words "<owner\'s words>" | yt hook pick --clear'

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
  return doc.value
}

function score(args) {
  const fixture = option(args, '--fixture')
  const candidatesFile = option(args, '--candidates')
  const { root, config } = project()
  const doc = loadCandidates(root, candidatesFile)
  let pitch
  try {
    pitch = findPitch(config.pitch.id, { dbPath: join(config.scout.root, config.scout.db), fixturePath: fixture ? resolve(fixture) : config.scout.fixture })
  } catch (e) {
    fail(`could not read pitch ${config.pitch?.id}, so its evidence can't be checked: ${e.message}`)
  }
  const outliers = readJson(join(root, 'hook', 'outliers', 'outliers.json'), 'the outlier results').value ?? []
  const tags = readJson(join(root, 'hook', 'outlier-tags.json'), 'the outlier tags').value ?? []
  const { rows, skipped, problems } = scoreCandidates(doc, { table: config.hook, outliers, tags, pitch })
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
  if (args.includes('--clear')) {
    rmSync(file, { force: true })
    console.log('yt hook: pick cleared')
    return
  }
  const words = option(args, '--words')
  const id = args[0]
  if (!id || !words) fail(`the owner's pick needs an id and their words. ${USAGE}`, 2)
  const doc = loadCandidates(root)
  const c = doc.candidates.find(x => x.id === id)
  if (!c) fail(`no candidate ${id} in hook/candidates.json`)
  if (c.skipped) fail(`${id} is a skipped family (${c.family}), not a candidate`)
  writeFileSync(file, JSON.stringify({ id, family: c.family, sentence: c.sentence, words, at: new Date().toISOString() }, null, 2) + '\n')
  console.log(`yt hook: picked ${id} (${c.family}): "${c.sentence}"`)
  console.log('undo: yt hook pick --clear')
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'score') score(rest)
else if (sub === 'pick') pick(rest)
else fail(USAGE, 2)
