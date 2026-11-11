#!/usr/bin/env node
// yt voice approve [--base cut.json] [--changes voice-changes.json] [--out voice-approved.json]
// Builds the approved voice list { beat label: line }: the voice lines of a frozen base cut with every
// owner-approved change applied in order. The QA rule voice-approved compares every beat's voice with it.
// Edit the changes file (never the list) to approve a new line; each change carries the owner's words.
// Defaults come from config.voice (base, changes, approved), relative to the video folder.
// yt voice claims [--cut cut.json]
// Checks the claim manifest (voice-claims.json) against its sources: moments, files, timestamps.
// See docs/how-to/source-the-voice-lines.md and docs/reference/voice-claims.md.
// See docs/how-to/approve-voice-lines.md and schema/voice-changes.schema.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expandHome, loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { validate } from '../core/lib/validate.mjs'
import { runClaims } from '../roughcut/lib/claims-run.mjs'
import { applyChanges, baseLines, changeProblems } from '../roughcut/lib/voice-approve.mjs'

const fail = (msg) => {
  console.error(`yt voice: ${msg}`)
  process.exit(1)
}

function readJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

function approve(args) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfig(root)
  const opt = (name, fallback) => {
    const i = args.indexOf(name)
    return resolve(root, expandHome(i >= 0 && args[i + 1] ? args[i + 1] : fallback))
  }
  const baseFile = opt('--base', config.voice.base)
  const changesFile = opt('--changes', config.voice.changes)
  const outFile = opt('--out', config.voice.approved)
  if (!existsSync(baseFile)) fail(`no base cut at ${baseFile}: copy the cut as it was before the first approved change, or pass --base`)
  const base = readJson(baseFile, 'the base cut')
  let changes = []
  if (existsSync(changesFile)) {
    changes = readJson(changesFile, 'the change list')
    const problems = [...validate('voice-changes', changes), ...(Array.isArray(changes) ? changeProblems(changes) : [])]
    if (problems.length) fail(`${problems.slice(0, 8).join('\n')}${problems.length > 8 ? `\n...and ${problems.length - 8} more` : ''}`)
  }
  let approved
  try {
    approved = applyChanges(baseLines(base.beats), changes).approved
  } catch (e) {
    return fail(`${e.message} (${changesFile})`)
  }
  writeFileSync(outFile, `${JSON.stringify(approved, null, 1)}\n`)
  const n = Object.keys(approved).length
  console.log(`approved voice: ${n} line${n === 1 ? '' : 's'}, ${changes.length} change${changes.length === 1 ? '' : 's'}, written to ${outFile}`)
}

function claims(args) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfig(root)
  const i = args.indexOf('--cut')
  const cutFile = resolve(root, expandHome(i >= 0 && args[i + 1] ? args[i + 1] : 'cut.json'))
  if (!existsSync(cutFile)) fail(`no cut list at ${cutFile}`)
  const { errors, warnings, claims: list, lines } = runClaims(root, config, readJson(cutFile, 'the cut list'))
  for (const w of warnings) console.log(`warning: ${w}`)
  if (errors.length) {
    console.log(errors.join('\n'))
    fail(`${errors.length} claim problem${errors.length === 1 ? '' : 's'}`)
  }
  const n = Object.values(list).reduce((a, l) => a + l.length, 0)
  const withClaims = Object.keys(list).length
  console.log(`claims: ${n} claim${n === 1 ? '' : 's'} on ${withClaims} line${withClaims === 1 ? '' : 's'} of ${Object.keys(lines).length}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`)
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'approve') approve(rest)
else if (sub === 'claims') claims(rest)
else fail('usage: yt voice approve [--base cut.json] [--changes file.json] [--out file.json] | yt voice claims [--cut cut.json]')
