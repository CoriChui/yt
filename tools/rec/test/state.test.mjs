import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { isRecording } from '../../../hooks/lib/context.mjs'
import { appendLog, clearRecording, lastLogLines, lastShotTest, readRecording, statePaths, writeRecording } from '../lib/state.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-rec-state-'))
const alive = pid => pid === 111
const DEAD = 999999

test('state files live in <out>/state', () => {
  const p = statePaths({ paths: { output: '/m/yt/v' } })
  assert.equal(p.dir, '/m/yt/v/state')
  assert.equal(p.recording, '/m/yt/v/state/recording.json')
  for (const k of ['log', 'rate', 'watchPid', 'caffeinatePid', 'tests', 'markers']) assert.ok(p[k].startsWith('/m/yt/v/state/'), k)
})

test('recording.json: absent is off, a live watchdog is on, a dead one is stale', () => {
  const dir = tmp()
  assert.deepEqual(readRecording(dir, { alive }), { recording: false, stale: false, state: null })
  writeRecording(dir, { startedAt: '2026-11-09T10:00:00.000Z', watchPid: 111, scene: 'Terminal', video: 'v' })
  assert.equal(readRecording(dir, { alive }).recording, true)
  assert.equal(readRecording(dir, { alive }).state.scene, 'Terminal')
  writeRecording(dir, { startedAt: '2026-11-09T10:00:00.000Z', watchPid: DEAD, scene: 'Terminal', video: 'v' })
  assert.deepEqual(readRecording(dir, { alive }).recording, false)
  assert.equal(readRecording(dir, { alive }).stale, true)
  clearRecording(dir)
  assert.equal(readRecording(dir, { alive }).recording, false)
})

test('recording.json with no watchdog pid, or that does not parse, still counts as recording', () => {
  const dir = tmp()
  writeFileSync(join(dir, 'recording.json'), '{}')
  assert.equal(readRecording(dir, { alive }).recording, true)
  writeFileSync(join(dir, 'recording.json'), '{not json')
  assert.equal(readRecording(dir, { alive }).recording, true)
})

test('the hooks ignore a recording file whose watchdog is dead', () => {
  const base = tmp()
  mkdirSync(join(base, 'v', 'state'), { recursive: true })
  writeFileSync(join(base, 'v', 'state', 'recording.json'), JSON.stringify({ watchPid: DEAD }))
  const config = { paths: { outputBase: base, output: join(base, 'v') } }
  assert.equal(isRecording(config, '/v'), false)
  writeFileSync(join(base, 'v', 'state', 'recording.json'), JSON.stringify({ watchPid: process.pid }))
  assert.equal(isRecording(config, '/v'), true)
})

test('isRecording over 50 video folders stays inside the hook budget', () => {
  const base = tmp()
  for (let i = 0; i < 50; i++) mkdirSync(join(base, `v${i}`, 'state'), { recursive: true })
  writeFileSync(join(base, 'v49', 'state', 'recording.json'), JSON.stringify({ watchPid: DEAD }))
  const config = { paths: { outputBase: base, output: join(base, 'v0') } }
  const t0 = performance.now()
  assert.equal(isRecording(config, '/v'), false)
  assert.ok(performance.now() - t0 < 150)
})

test('the log keeps time-stamped lines and gives the last few back', () => {
  const dir = tmp()
  appendLog(dir, 'rec: recording started', () => new Date('2026-11-09T10:00:00.000Z'))
  appendLog(dir, 'watch: started', () => new Date('2026-11-09T10:00:01.000Z'))
  assert.deepEqual(lastLogLines(dir, 1), ['2026-11-09T10:00:01.000Z watch: started'])
  assert.deepEqual(lastLogLines(tmp(), 3), [])
})

test('the last shot test for a scene is found by name, whatever the case', () => {
  const dir = tmp()
  assert.equal(lastShotTest(dir, 'Terminal'), null)
  writeFileSync(join(dir, 'rec-tests.jsonl'), [
    { at: '1', scene: 'Terminal', ok: false, lines: ['track 1 is silent'] },
    { at: '2', scene: 'App', ok: true, lines: [] },
    { at: '3', scene: 'terminal', ok: true, lines: [] },
  ].map(r => JSON.stringify(r)).join('\n') + '\nnot json\n')
  assert.equal(lastShotTest(dir, 'Terminal').at, '3')
  assert.equal(lastShotTest(dir, 'app').ok, true)
})

test('a relative paths.output resolves against the video root, the same way the hooks read it', () => {
  const root = tmp()
  const p = statePaths({ paths: { output: 'out' } }, root)
  assert.equal(p.dir, join(root, 'out', 'state'))
  writeRecording(p.dir, { startedAt: '2026-11-09T10:00:00.000Z', scene: 'Terminal', video: 'v' })
  assert.equal(isRecording({ paths: { output: 'out' } }, root), true)
  assert.equal(statePaths({ paths: { output: '/m/yt/v' } }, root).dir, '/m/yt/v/state', 'an absolute output stays as it is')
})
