// The yt rules CLI, run as a child process against the fixture bank.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'rules.mjs')
const run = (args, cwd = '/') => spawnSync(process.execPath, [CLI, ...args, '--rules-dir', FIX], { encoding: 'utf8', cwd, env: { ...process.env, YT_PROJECT: '' } })
const videoFolder = (video) => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify(video))
  return dir
}

test('yt rules show R6 prints the aliased principle in full', () => {
  const r = run(['show', 'R6'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /R6 is now HK2/)
  assert.match(r.stdout, /rule: Rule HK2\./)
  assert.match(r.stdout, /why \(creator\): Why HK2 holds\./)
  assert.match(r.stdout, /source: Randy, v1 \(First video\) at 0:10/)
})

test('yt rules show XX99 exits 1 with no principle XX99', () => {
  const r = run(['show', 'XX99'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no principle XX99/)
})

test('yt rules list prints every principle of a concept, with status when not active', () => {
  const r = run(['list', 'hooks'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^HK1 Short HK1\. \(grade C, top\)$/m)
  assert.match(r.stdout, /^HK4 .*\[rejected\]$/m)
  assert.equal(run(['list', 'nope']).status, 1)
})

test('yt rules checklist prints notes for an unknown format and --json is parseable', () => {
  const r = run(['checklist', 'hook', '--format', 'docu'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^note: unknown format "docu"/m)
  const j = run(['checklist', 'hook', '--format', 'build', '--json'])
  assert.equal(JSON.parse(j.stdout).cut, 0)
})

test('checklist with an unknown channel prints a note and uses no format filter', () => {
  const dir = videoFolder({ channel: 'no-such-channel' })
  const r = run(['checklist', 'hook'], dir)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^note: .*no-such-channel.*no format filter/m)
  assert.match(r.stdout, /^HK6 /m)
})

test('checklist in a video folder takes the format from the channel and drops voice-style on script', () => {
  const dir = videoFolder({ channel: 'agent-devlog', voice: { style: 'x' } })
  const r = run(['checklist', 'hook'], dir)
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /^note:/m)
  assert.doesNotMatch(r.stdout, /^HK6 /m)
})

test('the later subcommands are registered and exit 2 until built', () => {
  for (const sub of ['lint', 'render', 'cite-check', 'check', 'raw-check']) {
    const r = run([sub])
    assert.equal(r.status, 2, sub)
    assert.match(r.stderr, new RegExp(`yt rules ${sub}: not built yet`))
  }
  assert.equal(run(['bogus']).status, 2)
})
