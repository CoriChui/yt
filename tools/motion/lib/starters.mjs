// The starter scenes: working HyperFrames scenes in the kit (tools/motion/hf/Starter*/) a designer copies and changes
// instead of starting from rules alone. Each has a starter.json: what it teaches, where it was seeded from, and its status.
// A starter is `unjudged` until the owner says it counts as a judged starter, with their words in `judgedBy`. An agent never
// sets `judged`.
import fs from 'node:fs'
import path from 'node:path'

export const STATUSES = ['unjudged', 'judged']

/** The starters under `hfDir`: [{ scene, status, teaches, seededFrom, judgedBy, note }], by name. */
export function listStarters(hfDir) {
  return fs.readdirSync(hfDir)
    .filter((d) => d.startsWith('Starter') && fs.existsSync(path.join(hfDir, d, 'starter.json')))
    .sort()
    .map((d) => JSON.parse(fs.readFileSync(path.join(hfDir, d, 'starter.json'), 'utf8')))
}

/** What is wrong with a starter's metadata, as sentences. */
export function starterProblems(s) {
  const bad = []
  if (!s.scene) bad.push('no scene name')
  if (!STATUSES.includes(s.status)) bad.push(`${s.scene}: status is ${STATUSES.join(' or ')}`)
  if (s.status === 'judged' && !(typeof s.judgedBy === 'string' && s.judgedBy.trim())) bad.push(`${s.scene}: judged needs judgedBy, the owner's words with the date`)
  if (s.status === 'unjudged' && s.judgedBy) bad.push(`${s.scene}: unjudged but judgedBy is set`)
  for (const k of ['teaches', 'seededFrom']) if (!(typeof s[k] === 'string' && s[k].trim())) bad.push(`${s.scene}: ${k} is missing`)
  return bad
}

/** The listing `yt motion starters` prints, one line a starter. */
export function startersText(list) {
  if (!list.length) return 'no starter scenes'
  return list.map((s) => `${s.scene.padEnd(14)} ${s.status.padEnd(9)} ${s.teaches}`).join('\n')
}
