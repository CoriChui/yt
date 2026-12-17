import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { obsSkillDecision, touchesObs } from '../lib/obs-skill.mjs'

const dir = mkdtempSync(join(tmpdir(), 'obs-skill-'))
const without = join(dir, 'without.jsonl')
const withSkill = join(dir, 'with.jsonl')
writeFileSync(without, '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"yt:record-prep"}}]}}\n')
writeFileSync(withSkill, '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"yt:record"}}]}}\n')
const bash = (command, transcript_path, extra = {}) => ({ tool_input: { command }, transcript_path, ...extra })

test('OBS commands are recognised; searches and other commands are not', () => {
  for (const c of ['yt rec test "yt Display"', 'yt obs setup --apply', '~/x/bin/yt obs window "yt Terminal"', 'cd v && $Y rec start',
    'node -e "obsRequests([[\'StopRecord\']])"', 'node q.mjs \'[["SetInputSettings",{}]]\'', 'websocat ws://localhost:4455']) assert.ok(touchesObs(c), c)
  for (const c of ['yt flow', 'yt record-prep', 'grep -rn "yt rec" docs', 'git log --oneline', 'yt recipes', 'ls ~/Movies']) assert.ok(!touchesObs(c), c)
})

test('an OBS command is denied until the session loaded yt:record', () => {
  assert.equal(obsSkillDecision(bash('yt rec test "yt Display"', without))?.decision, 'deny')
  assert.equal(obsSkillDecision(bash('yt rec test "yt Display"', withSkill)), null)
})

test('helper agents, non-OBS commands and a missing transcript pass', () => {
  assert.equal(obsSkillDecision(bash('yt rec status', without, { agent_id: 'a1' })), null)
  assert.equal(obsSkillDecision(bash('yt flow', without)), null)
  assert.equal(obsSkillDecision(bash('yt rec status', join(dir, 'missing.jsonl'))), null)
})
