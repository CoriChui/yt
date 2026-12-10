import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decideAgentScope } from '../lib/agent-scope.mjs'

const GUARD = fileURLToPath(new URL('../guard.mjs', import.meta.url))

test('a helper may not start another helper; the lead may', () => {
  assert.equal(decideAgentScope('pre-agent', { agent_id: 'a1', agent_type: 'yt:editor' }).decision, 'deny')
  assert.equal(decideAgentScope('pre-agent', { session_id: 's' }), null)
})

test('a checker may not write a contract file, only its own outputs', () => {
  const w = (type, file) => decideAgentScope('pre-write', { agent_id: 'a1', agent_type: type, tool_input: { file_path: file } })
  assert.equal(w('yt:critic', '/v/cut.json').decision, 'deny')
  assert.equal(w('judge', '/v/shorts/a/motion.json').decision, 'deny')
  assert.equal(w('yt:video-qa', '/v/brief.md').decision, 'deny')
  assert.equal(w('yt:judge', '/v/judge/hook.json'), null)
  assert.equal(w('yt:beat-checker', '/v/flow/data-check.json'), null)
  assert.equal(w('yt:editor', '/v/cut.json'), null)
  assert.equal(decideAgentScope('pre-write', { tool_input: { file_path: '/v/cut.json' } }), null)
})

test('the guard refuses an Agent call from inside a helper', () => {
  const out = execFileSync(process.execPath, [GUARD, 'pre-agent'], { input: JSON.stringify({ agent_id: 'a1', agent_type: 'yt:critic', cwd: '/tmp' }), encoding: 'utf8' })
  assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, 'deny')
})
