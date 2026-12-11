import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTool } from '../lib/dispatch.mjs'

test('resolveTool finds a registered tool', () => {
  assert.deepEqual(resolveTool('doctor'), { entry: 'doctor/doctor.mjs' })
})

test('resolveTool rejects an unknown tool with the list', () => {
  const r = resolveTool('nope')
  assert.match(r.error, /unknown tool "nope"/)
  assert.match(r.error, /doctor/)
})

test('dispatch resolves bug', () => {
  assert.deepEqual(resolveTool('bug'), { entry: 'bug/bug.mjs' })
})

test('dispatch resolves the capture commands', () => {
  assert.deepEqual(resolveTool('capture'), { entry: 'capture/capture.mjs' })
  assert.deepEqual(resolveTool('freeze'), { entry: 'capture/freeze.mjs' })
  assert.deepEqual(resolveTool('card'), { entry: 'capture/card.mjs' })
  assert.deepEqual(resolveTool('moment'), { entry: 'capture/moment.mjs' })
  assert.deepEqual(resolveTool('replay'), { entry: 'capture/replay.mjs' })
})

test('dispatch resolves reels', () => {
  assert.deepEqual(resolveTool('reels'), { entry: 'reels/reels.mjs' })
})

test('dispatch resolves meme', () => {
  assert.deepEqual(resolveTool('meme'), { entry: 'meme/meme.mjs' })
})

test('--help or -h on any tool prints its usage comment and never runs the tool', async () => {
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const yt = fileURLToPath(new URL('../yt.mjs', import.meta.url))
  for (const args of [['init', '--help'], ['build', '-h'], ['cut', 'lint', '--help']]) {
    const r = spawnSync(process.execPath, [yt, ...args], { encoding: 'utf8', cwd: '/' })
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`)
    assert.match(r.stdout, new RegExp(`yt ${args[0]}`), args.join(' '))
    assert.doesNotMatch(r.stdout + r.stderr, /Error|at .*\.mjs:\d+/, args.join(' '))
  }
})

test('every node tool starts with a usage comment, so --help has something to say', async () => {
  const { TOOLS, helpText } = await import('../lib/dispatch.mjs')
  for (const [name, entry] of Object.entries(TOOLS)) {
    if (typeof entry !== 'string') continue
    assert.match(helpText(entry), /\S/, name)
  }
  assert.equal(helpText('init/init.mjs').split('\n')[0], 'yt init --pitch <id-or-prefix> [--slug s] [--dir d] [--no-git] [--channel <id>] [--fixture pitch.json]')
})

test('dispatch resolves job', () => {
  assert.deepEqual(resolveTool('job'), { entry: 'job/job.mjs' })
})
