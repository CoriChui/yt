import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkShotRequirements } from '../../doctor/lib/checks.mjs'
import { shotReqGate } from '../lib/gate.mjs'
import { requirementLines } from '../lib/lines.mjs'
import { mapMessage, mapStatus, writeMap } from '../lib/map.mjs'
import { verdictFile, verdictStatus, waiverFile } from '../lib/verdict.mjs'

const MD = `# Owner requirements

Collected from notes.

## 1. Framing
- Every game shot fills the full width.
- No camera push on footage. Wrapped
  onto a second line.
- Marks are not repeated.

## Clashes and stale ones
- A clash that is not a requirement.

## Owner decision (C139)
Dropped:
- Old per-round count.
Added:
1. Credits on every round HUD.
`

const video = (md = MD) => {
  const root = mkdtempSync(join(tmpdir(), 'shotreq-'))
  writeFileSync(join(root, 'shot-requirements.md'), md)
  mkdirSync(join(root, 'judge'))
  return root
}
const mapAll = (root, lines, over = {}) => writeMap(root, lines.map((l, i) => ({ id: l.id, text: l.text, check: i === 0 ? 'machine' : 'judge', ...(i === 0 ? { rules: ['footage-full-width'] } : {}), why: 'x', ...over })))

test('only requirement lines are read: bullets and added items, not clashes or dropped ones', () => {
  const lines = requirementLines(MD)
  assert.equal(lines.length, 4)
  assert.match(lines[1].text, /second line/)
  assert.ok(lines.every((l) => /^sr-[0-9a-f]{8}$/.test(l.id)))
  assert.ok(!lines.some((l) => /clash|Old per-round/.test(l.text)))
})

test('a new owner line with no mapped check is an error, in the map status, the gate and doctor', () => {
  const root = video()
  const lines = requirementLines(MD)
  mapAll(root, lines.slice(0, 3))
  const s = mapStatus(root)
  assert.equal(s.ok, false)
  assert.equal(s.unmapped.length, 1)
  assert.match(mapMessage(s), /no mapped check/)
  assert.equal(shotReqGate({ root, cutHash: 'h' }).ok, false)
  assert.equal(checkShotRequirements(s, mapMessage(s)).level, 'fail')
})

test('a machine check must name a QA rule that exists, and every entry says why', () => {
  const root = video()
  const lines = requirementLines(MD)
  mapAll(root, lines)
  assert.equal(mapStatus(root).ok, true)
  writeMap(root, lines.map((l) => ({ id: l.id, text: l.text, check: 'machine', rules: ['no-such-rule'], why: '' })))
  const s = mapStatus(root)
  assert.equal(s.ok, false)
  assert.ok(s.invalid.some((m) => /no QA rule "no-such-rule"/.test(m)) && s.invalid.some((m) => /say why/.test(m)))
})

test('a video with no shot-requirements.md has no gate', () => {
  const root = mkdtempSync(join(tmpdir(), 'shotreq-'))
  assert.deepEqual(shotReqGate({ root, cutHash: 'h' }), { ok: true, message: null })
})

test('the gate stays closed until a fresh verdict answers every judged line with no unwaived fail', () => {
  const root = video()
  const lines = requirementLines(MD)
  mapAll(root, lines)
  const judged = mapStatus(root).judged
  assert.equal(judged.length, 3)
  assert.match(shotReqGate({ root, cutHash: 'h1' }).message, /no shot-requirements verdict/)
  const verdicts = judged.map((l) => ({ id: l.id, verdict: 'pass', evidence: 'beat 3 frame 12' }))
  writeFileSync(verdictFile(root), JSON.stringify({ cutHash: 'h1', verdicts: verdicts.slice(1) }))
  assert.match(shotReqGate({ root, cutHash: 'h1' }).message, /skips 1 line/)
  writeFileSync(verdictFile(root), JSON.stringify({ cutHash: 'h1', verdicts }))
  assert.equal(shotReqGate({ root, cutHash: 'h1' }).ok, true)
  assert.match(shotReqGate({ root, cutHash: 'h2' }).message, /earlier cut/)
  const failed = [{ ...verdicts[0], verdict: 'fail', evidence: 'beat 5: a push' }, ...verdicts.slice(1)]
  writeFileSync(verdictFile(root), JSON.stringify({ cutHash: 'h1', verdicts: failed }))
  assert.match(shotReqGate({ root, cutHash: 'h1' }).message, /1 shot requirement failed/)
  writeFileSync(waiverFile(root), JSON.stringify([{ id: judged[0].id, why: 'keep it' }]))
  assert.equal(verdictStatus(root, { judged, cutHash: 'h1' }).ok, false)
  writeFileSync(waiverFile(root), JSON.stringify([{ id: judged[0].id, why: 'owner: "keep that push"' }]))
  assert.equal(verdictStatus(root, { judged, cutHash: 'h1' }).ok, true)
})

test('a verdict with no evidence does not count', () => {
  const root = video()
  const lines = requirementLines(MD)
  mapAll(root, lines)
  const judged = mapStatus(root).judged
  writeFileSync(verdictFile(root), JSON.stringify({ cutHash: 'h', verdicts: judged.map((l) => ({ id: l.id, verdict: 'pass' })) }))
  assert.match(shotReqGate({ root, cutHash: 'h' }).message, /no evidence/)
})
