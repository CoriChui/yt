// The anti-goal of run-on voice lines: a cut list without voiceSpan and voiceContinues gets exactly the outputs it got
// before they existed (script, estimate, retime, voice pieces, captions, tighten, booth and fingerprint).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { CUT, FIXTURE, outputs } from './run-on-golden-outputs.mjs'

const golden = JSON.parse(readFileSync(FIXTURE, 'utf8'))
const json = (x) => JSON.parse(JSON.stringify(x))

test('a cut with no run-on lines gives the outputs it gave before run-on lines existed', () => {
  const now = json(outputs())
  for (const k of Object.keys(golden)) assert.deepEqual(now[k], golden[k], k)
})

test('voiceContinues: false is the same as no field: same outputs, same fingerprints', () => {
  const cut = structuredClone(CUT)
  cut.beats[3].voiceContinues = false
  const now = json(outputs(cut))
  for (const k of Object.keys(golden)) {
    if (k === 'retime' || k === 'tighten') continue // their cut copies keep the field as written
    assert.deepEqual(now[k], golden[k], k)
  }
  assert.deepEqual(now.retime.beats, golden.retime.beats)
  assert.equal(now.retime.report, golden.retime.report)
  assert.deepEqual(now.tighten.changes, golden.tighten.changes)
})
