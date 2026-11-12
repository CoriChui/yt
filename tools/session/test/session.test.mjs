import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { castFile, cleanEnv, layoutKdl } from '../lib/session.mjs'

const RT = runtimeName().toUpperCase()

test('the layout has one pane per config entry, each running yt session pane in its cwd', () => {
  const kdl = layoutKdl({ panes: [{ name: 'agent', cwd: '.', agent: true }, { name: 'notes', cwd: 'notes' }], root: '/v/my "video"', node: '/n/node', yt: '/f/tools/yt/yt.mjs' })
  assert.match(kdl, /^layout \{\n {4}cwd "\/v\/my \\"video\\""/)
  assert.match(kdl, /pane name="agent" cwd="\." focus=true command="\/n\/node" \{ args "\/f\/tools\/yt\/yt\.mjs" "session" "pane" "agent"; \}/)
  assert.match(kdl, /pane name="notes" cwd="notes" command="\/n\/node" \{ args "\/f\/tools\/yt\/yt\.mjs" "session" "pane" "notes"; \}/)
  assert.doesNotMatch(kdl, /strip/)
})

test('a grid layout puts the panes in rows of two for four panes, each still running its yt session pane', () => {
  const panes = ['p1', 'p2', 'p3', 'p4'].map((name) => ({ name, cwd: name, agent: true }))
  const kdl = layoutKdl({ panes, root: '/v', node: '/n/node', yt: '/f/yt.mjs', layout: 'grid' })
  assert.match(kdl, /pane split_direction="horizontal" \{\n {12}pane split_direction="vertical" \{\n {16}pane name="p1"[^\n]*focus=true[^\n]*\n {16}pane name="p2"[^\n]*\n {12}\}\n {12}pane split_direction="vertical" \{\n {16}pane name="p3"[^\n]*\n {16}pane name="p4"/)
  assert.equal((kdl.match(/"session" "pane"/g) || []).length, 4)
})

test('a grid of three panes has two rows: two panes, then one', () => {
  const panes = ['a', 'b', 'c'].map((name) => ({ name }))
  const kdl = layoutKdl({ panes, root: '/v', node: '/n', yt: '/y', layout: 'grid' })
  assert.equal((kdl.match(/split_direction="vertical"/g) || []).length, 2)
  assert.match(kdl, /name="c"/)
})

test('the default layout keeps the panes side by side', () => {
  const kdl = layoutKdl({ panes: [{ name: 'a' }, { name: 'b' }], root: '/v', node: '/n', yt: '/y' })
  assert.doesNotMatch(kdl, /horizontal/)
})

test('the clean env drops agent-session variables and keeps the rest', () => {
  const env = { PATH: '/bin', HOME: '/h', TERM: 'xterm', [`${RT}_CODE_CHILD_SESSION`]: '1', [`${RT}CODE`]: '1', AI_AGENT: 'x', ENABLE_ABCAI_MCP_SERVERS: '1', NOT_IT: `${RT}_lookalike`, RECORDING: '0' }
  const out = cleanEnv(env, { root: '/v' })
  for (const gone of [`${RT}_CODE_CHILD_SESSION`, `${RT}CODE`, 'AI_AGENT', 'ENABLE_ABCAI_MCP_SERVERS']) assert.ok(!(gone in out), gone)
  for (const kept of ['PATH', 'HOME', 'TERM', 'NOT_IT']) assert.ok(kept in out, kept)
  assert.equal(out.YT_PROJECT, '/v')
  assert.equal(out.RECORDING, '1')
})

test('a cast is named by its local start time and pane, in the video casts folder', () => {
  assert.equal(castFile('/v', 'agent', new Date(2026, 10, 9, 8, 5, 3)), '/v/casts/2026-11-09-080503-agent.cast')
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt session is registered and checks its arguments', () => {
  assert.deepEqual(resolveTool('session'), { entry: 'session/session.mjs' })
  const dir = mkdtempSync(join(tmpdir(), 'yt-session-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' } }))
  const run = (...a) => spawnSync(process.execPath, [yt, 'session', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(run().status, 2)
  assert.match(run('pane').stderr, /usage: yt session start \| attach \| pane <name>/)
  const r = run('pane', 'nope')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no pane "nope" in recording\.panes \(have: agent\)/)
})
