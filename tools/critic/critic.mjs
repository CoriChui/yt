#!/usr/bin/env node
// yt critic add <round.json>      check a critic's round, store it, print how it compares with the last one
// yt critic check <round.json>    the same checks, stores nothing
// yt critic compare [<n>]         compare round n (default the last) with the one before it
// yt critic list                  one line per stored round
// The store is critic/rounds.jsonl in the video folder, one round per line, appended and never rewritten.
// The critic agent writes the round JSON (schema/critic-round.schema.json); this tool never calls a model.
// See docs/how-to/compare-critic-rounds.md and docs/reference/critic-round.md.
import { existsSync, mkdirSync, appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { resolveProjectRoot } from '../core/lib/project.mjs'
import { cutHash } from '../roughcut/lib/cut-hash.mjs'
import { motionListFor } from '../roughcut/lib/shot-beats.mjs'
import { checkRound, compareRounds, formatComparison, parseStore, storedRound } from './lib/rounds.mjs'
import { localDate } from '../core/lib/local-date.mjs'

const fail = (msg) => {
  console.error(`yt critic: ${msg}`)
  process.exit(1)
}

const TEMPLATE = join(FOUNDATION_ROOT, 'skills', 'story-principles', 'cold-viewer.md')
const templateVersion = () => {
  try { return Number(/^Template version: (\d+)/m.exec(readFileSync(TEMPLATE, 'utf8'))?.[1]) || null } catch { return null }
}

function readJson(file, what) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return fail(`could not read ${what} ${file}: ${e.message}`) }
}

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
if (!root) fail('run it in a video folder (no video.json found)')
const store = join(root, 'critic', 'rounds.jsonl')
const rounds = () => (existsSync(store) ? parseStore(readFileSync(store, 'utf8')) : [])

function cutInfo() {
  const file = join(root, 'cut.json')
  if (!existsSync(file)) return { labels: null, hash: null }
  const cut = readJson(file, 'the cut list')
  const labels = (cut.beats ?? []).map((b) => String(b.label ?? ''))
  return { labels, hash: cutHash(cut, { motion: motionListFor(file, root)?.list ?? null }).slice(0, 8) }
}

function checked(args) {
  if (!args[0]) fail('usage: yt critic add|check <round.json>')
  const round = readJson(resolve(process.cwd(), args[0]), 'the round')
  const { labels, hash } = cutInfo()
  const { problems, warnings } = checkRound(round, { cutLabels: labels, templateVersion: templateVersion() })
  if (problems.length) fail(`the round is not stored:\n${problems.slice(0, 10).map((p) => `  ${p}`).join('\n')}${problems.length > 10 ? `\n  ...and ${problems.length - 10} more` : ''}`)
  for (const w of warnings) console.log(`warning: ${w}`)
  return { round, hash }
}

function show(all, i) {
  if (i <= 0) return console.log(`round ${all[i].round}: total ${all[i].total}. No earlier round to compare with.`)
  console.log(formatComparison(compareRounds(all[i - 1], all[i])))
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'check') {
  const { round } = checked(rest)
  console.log(`round ok: ${round.beats.length} beats, ${round.leaves.length} leave points. Nothing stored.`)
} else if (sub === 'add') {
  const { round, hash } = checked(rest)
  const all = rounds()
  const row = storedRound(round, { n: (all.at(-1)?.round ?? 0) + 1, date: localDate(), cut: hash })
  mkdirSync(join(root, 'critic'), { recursive: true })
  appendFileSync(store, `${JSON.stringify(row)}\n`)
  console.log(`stored round ${row.round} in ${store}`)
  show([...all, row], all.length)
} else if (sub === 'compare') {
  const all = rounds()
  if (!all.length) fail('no rounds stored yet')
  const want = rest[0] ? Number(rest[0]) : all.at(-1).round
  const i = all.findIndex((r) => r.round === want)
  if (i < 0) fail(`no round ${rest[0]}`)
  show(all, i)
} else if (sub === 'list') {
  const all = rounds()
  if (!all.length) console.log('no rounds stored yet')
  for (const r of all) console.log(`round ${r.round}  ${r.date}  cut ${r.cut ?? 'none'}  total ${r.total}  ${r.beats.length} beats  ${r.leaves.length} leave points${r.note ? `  (${r.note})` : ''}`)
} else fail('usage: yt critic add|check <round.json> | compare [n] | list')
