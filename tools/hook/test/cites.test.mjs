// yt hook score and yt packaging candidates are raw commands that used to skip /yt:hook and /yt:candidates, so the
// Hook and Packaging sections of creator-rules.md never loaded. Each now refuses a file that cites no rule ids and prints the section.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { citeProblem, ruleSection } from '../../core/lib/creator-rules.mjs'
import { candidates, hook, sampleCopy, saveCandidates } from './helpers.mjs'

test('ruleSection reads the ids and the text of a stage from creator-rules.md', () => {
  const s = ruleSection('Hook')
  assert.ok(s.ids.includes('R6') && s.ids.includes('R15'))
  assert.match(s.text, /throat-clearing/)
  assert.throws(() => ruleSection('Nope'), /no "Nope" section/)
})

test('citeProblem needs ids from the section and names the slash command', () => {
  const s = ruleSection('Hook')
  const o = { command: 'yt hook score', slash: '/yt:hook' }
  assert.match(citeProblem(undefined, s, o), /needs "rulesApplied".*run \/yt:hook/s)
  assert.match(citeProblem([], s, o), /needs "rulesApplied"/)
  assert.match(citeProblem(['R35'], s, o), /"R35", which is not a rule in the Hook section/)
  assert.equal(citeProblem(['R6'], s, o), null)
})

test('yt hook score on candidates that cite nothing exits 1, names /yt:hook and prints the Hook section', () => {
  const dir = sampleCopy({ cited: false })
  const r = hook(dir, 'score', '--fixture', 'fixtures/pitch.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /needs "rulesApplied"/)
  assert.match(r.stderr, /run \/yt:hook/)
  assert.match(r.stderr, /throat-clearing/)
})

test('yt hook score refuses an id that is not a Hook rule', () => {
  const dir = sampleCopy()
  saveCandidates(dir, { ...candidates(dir), rulesApplied: ['R35'] })
  const r = hook(dir, 'score', '--fixture', 'fixtures/pitch.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /"R35", which is not a rule in the Hook section/)
})

test('yt hook score with cited rules puts the Hook section and the cited ids in the bakeoff brief', () => {
  const dir = sampleCopy()
  const r = hook(dir, 'score', '--fixture', 'fixtures/pitch.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Hook rules applied: R6, R15/)
  const brief = readFileSync(join(dir, 'hook', 'bakeoff-brief.md'), 'utf8')
  assert.match(brief, /Hook rules \(creator-rules\.md, the Hook section/)
  assert.match(brief, /throat-clearing/)
  assert.match(brief, /written against: R6, R15/)
})
