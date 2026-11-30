import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { readState } from '../lib/state.mjs'
import { folder } from './lib/folder.mjs'

const CLI = fileURLToPath(new URL('../flow.mjs', import.meta.url))
const video = (t, flow = {}, files = {}) => {
  const f = folder(t, { files })
  f.put('video.json', { slug: 'x', title: 'X', pitch: { id: '5a3c9e21' }, paths: { output: f.output }, ...(flow === null ? {} : { flow }) })
  f.yt = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: f.root, encoding: 'utf8', env: { ...process.env, HOME: f.base, YT_SESSIONS: join(f.base, 'ties'), [`${runtimeName().toUpperCase()}_CODE_SESSION_ID`]: 's1' } })
  return f
}

test('off folder: says off, exit 0, writes nothing', (t) => {
  const f = video(t, null)
  for (const args of [[], ['--json'], ['start', 'brief'], ['pause', 'stop']]) assert.equal(f.yt(...args).status, 0)
  assert.match(f.yt().stdout, /off for this video/)
  assert.equal(existsSync(join(f.root, 'flow')), false)
})

test('outside a video folder it refuses', (t) => {
  const f = folder(t)
  const r = spawnSync(process.execPath, [CLI], { cwd: f.base, encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video folder/)
})

test('the list names the next step, and --json carries every stage', (t) => {
  const f = video(t)
  const r = f.yt()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Flow: next is /)
  const j = JSON.parse(f.yt('--json').stdout)
  assert.equal(j.stages.length, 15)
  assert.equal(j.next.id, 'hook')
})

test('start and end keep the inputs, the session and what it spent; an end on a missing stage is a failed run', (t) => {
  const f = video(t)
  assert.equal(f.yt('start', 'brief').status, 0)
  const r = f.yt('end', 'brief')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /not done/)
  const [run] = readState(f.root).runs
  assert.deepEqual([run.stage, run.ok, run.session, run.spent], ['brief', false, 's1', 0])
  assert.match(run.hash, /^[0-9a-f]+$/)
})

test('the third start on the same inputs after two failures refuses, and the owner can accept it', (t) => {
  const f = video(t)
  for (let i = 0; i < 2; i++) { f.yt('start', 'brief'); f.yt('end', 'brief', '--failed', 'no record') }
  const r = f.yt('start', 'brief')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no record.*waits for the owner/s)
  assert.equal(f.yt('accept', 'brief').status, 2)
  assert.equal(f.yt('accept', 'storyboard', 'yes').status, 1)
  assert.equal(f.yt('accept', 'brief', 'leave it').status, 0)
  assert.equal(JSON.parse(f.yt('--json').stdout).stages.find((s) => s.id === 'brief').state, 'done')
})

test('pause needs the words; resume clears it', (t) => {
  const f = video(t)
  assert.equal(f.yt('pause').status, 2)
  assert.equal(f.yt('pause', ' ').status, 2)
  assert.equal(f.yt('pause', 'stop the flow').status, 0)
  assert.match(f.yt().stdout, /stop the flow/)
  assert.equal(f.yt('resume').status, 0)
  assert.equal(readState(f.root).paused, null)
})

test('an unknown stage and a broken state file are named', (t) => {
  const f = video(t)
  assert.match(f.yt('start', 'bref').stderr, /no stage "bref"/)
  f.put('flow/state.json', '{')
  const r = f.yt()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /state\.json/)
})
