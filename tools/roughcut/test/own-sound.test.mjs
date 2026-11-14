// ownSound and speedBy: the two optional beat fields of voice shaping. ownSound changes what the viewer hears, so it is in
// the fingerprint and lint warns about a voice over it; speedBy only explains `speed`, so it is not, and QA notes the beats
// that tighten or retime pushed past 0.9 or 1.1.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { beatHashes, cutHash } from '../lib/cut-hash.mjs'
import { readCut } from '../lib/cut.mjs'
import { lint } from '../lib/lint.mjs'
import { checkSpeedNotes } from '../lib/qa-speed.mjs'
import { RULES } from '../lib/qa-waivers.mjs'

const { config } = loadConfig(null)
const sample = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const edit = (fn) => {
  const c = structuredClone(sample)
  fn(c)
  return c
}

test('cut-hash: a beat whose speed changed through tighten or retime makes the approval stale', () => {
  const h = cutHash(sample)
  // retime and a sped-up tail: speed and speedBy
  assert.notEqual(cutHash(edit((c) => { c.beats[1].speed = 1.2; c.beats[1].speedBy = { by: 'tighten', speed: 1.2 } })), h)
  assert.notEqual(cutHash(edit((c) => { c.beats[1].speed = 0.8; c.beats[1].speedBy = { by: 'retime', speed: 0.8 } })), h)
  // a trimmed tail: the span changed
  assert.notEqual(cutHash(edit((c) => { c.beats[1].dur = 3 })), h)
})

test('cut-hash: adding only speedBy to an unchanged beat does not make it stale', () => {
  const h = cutHash(sample)
  assert.equal(cutHash(edit((c) => { c.beats[1].speedBy = { by: 'tighten', speed: 1 } })), h)
  const before = beatHashes(sample)
  const after = beatHashes(edit((c) => { c.beats[1].speedBy = { by: 'retime', speed: 1 } }))
  assert.deepEqual(after, before)
})

test('cut-hash: ownSound changes the fingerprint of its beat only, and false is the same as absent', () => {
  const before = beatHashes(sample)
  const after = beatHashes(edit((c) => { c.beats[1].ownSound = true }))
  assert.deepEqual(after.map((x, i) => x === before[i]), before.map((_, i) => i !== 1))
  assert.equal(cutHash(edit((c) => { c.beats[1].ownSound = false })), cutHash(sample))
})

test('the reader takes ownSound and speedBy, and says what is wrong with them', () => {
  const read = readCut(edit((c) => { c.beats[1].ownSound = true; c.beats[1].speedBy = { by: 'tighten', speed: 1.1 } }), { config })
  assert.equal(read.beats[1].ownSound, true)
  assert.deepEqual(read.beats[1].speedBy, { by: 'tighten', speed: 1.1 })
  assert.equal(readCut(sample, { config }).beats[1].ownSound, undefined)
  assert.throws(() => readCut(edit((c) => { c.beats[1].ownSound = 'yes' }), { config }), /ownSound must be true or false/)
  assert.throws(() => readCut(edit((c) => { c.beats[1].speedBy = 'tighten' }), { config }), /speedBy must be/)
  const l = lint(edit((c) => { c.beats[1].speedBy = { by: 'tighten' } }), { config })
  assert.ok(l.problems.some((p) => /speedBy/.test(p)), 'the schema refuses a speedBy with no speed')
})

test('lint warns about a voiced beat marked ownSound, and only that', () => {
  const quiet = lint(edit((c) => { c.beats[1].ownSound = true; delete c.beats[1].voice }), { config })
  assert.deepEqual(quiet.problems, [])
  assert.deepEqual(quiet.warnings.filter((w) => /ownSound/.test(w)), [])
  const voiced = lint(edit((c) => { c.beats[1].ownSound = true; c.beats[1].voice = 'It counts down.' }), { config })
  assert.deepEqual(voiced.problems, [])
  const w = voiced.warnings.filter((x) => /ownSound/.test(x))
  assert.equal(w.length, 1)
  assert.match(w[0], /^beat 2 ".*" at \d+:\d+\.\d.*has a voice line and is marked ownSound/)
  assert.deepEqual(lint(edit((c) => { c.beats[1].voice = 'It counts down.' }), { config }).warnings.filter((x) => /ownSound/.test(x)), [])
})

test('qa speed-note: beats a tool sped past 1.1 or slowed under 0.9 get a note; a speed the owner set does not', () => {
  const beats = [
    { n: 1, speed: 1.25, speedBy: { by: 'tighten', speed: 1.25 } },
    { n: 2, speed: 0.77, speedBy: { by: 'retime', speed: 0.77 } },
    { n: 3, speed: 1.05, speedBy: { by: 'tighten', speed: 1.05 } },
    { n: 4, speed: 0.95, speedBy: { by: 'retime', speed: 0.95 } },
    { n: 5, speed: 2 },
    { n: 6, speed: 1.1, speedBy: { by: 'tighten', speed: 1.1 } },
  ]
  const flags = checkSpeedNotes(beats, config.qa.speedNote)
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[1, 'speed-note', 'info'], [2, 'speed-note', 'info']])
  assert.match(flags[0].evidence, /beat 1 plays at speed 1\.25 \(tighten set it\), faster than the recording/)
  assert.match(flags[1].evidence, /slower than the recording/)
  assert.ok(RULES.includes('speed-note'))
  assert.deepEqual(config.qa.speedNote, { below: 0.9, above: 1.1 })
})
