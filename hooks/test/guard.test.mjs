import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')
function run(event, input, env = {}) {
  return spawnSync(process.execPath, [guard, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', ...env } })
}

test('outside any video folder guard prints nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'git push' } })
  assert.equal(r.status, 0)
  assert.equal(r.stdout, '')
})

test('guard answers in under 150 ms outside video folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  run('pre-bash', { cwd: dir, tool_input: { command: 'ls' } }) // warm the file cache
  const t = process.hrtime.bigint()
  run('pre-bash', { cwd: dir, tool_input: { command: 'ls' } })
  const ms = Number(process.hrtime.bigint() - t) / 1e6
  assert.ok(ms < 150, `took ${ms} ms`)
})

test('in a video folder an upload is denied with the runtime decision format', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: join(dir, 'out') } }))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'curl -T a.mp4 https://www.googleapis.com/upload/youtube/v3/videos' } })
  assert.equal(r.status, 0)
  const out = JSON.parse(r.stdout)
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse')
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
})

test('heavy job is denied while the recording state file exists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  const out = join(dir, 'out')
  mkdirSync(join(out, 'state'), { recursive: true })
  writeFileSync(join(out, 'state', 'recording.json'), '{}')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'ffmpeg -i a b' } })
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny')
})

test('session start prints the slug in a video folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'my-slug', title: 'V', pitch: { id: 'abcdef12' } }))
  const r = run('session-start', { cwd: dir })
  assert.match(r.stdout, /my-slug/)
})
