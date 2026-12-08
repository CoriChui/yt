// The yt rules CLI, run as a child process against the fixture bank.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

test('checklist in a video folder takes the format from the channel and drops the build-unfit rule on hook', () => {
  const dir = videoFolder({ channel: 'agent-devlog', voice: { style: 'x' } })
  const r = run(['checklist', 'hook'], dir)
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /^note:/m)
  assert.doesNotMatch(r.stdout, /^HK6 /m)
})

test('checklist on the script step drops an owner voice-style principle when video.json has voice.style', () => {
  const styled = run(['checklist', 'script'], videoFolder({ channel: 'agent-devlog', voice: { style: 'x' } }))
  assert.equal(styled.status, 0, styled.stderr)
  assert.match(styled.stdout, /^HK1 /m)
  assert.doesNotMatch(styled.stdout, /^HK7 /m)
  const plain = run(['checklist', 'script'], videoFolder({ channel: 'agent-devlog' }))
  assert.match(plain.stdout, /^HK7 /m)
})

test('yt rules lint lists problems and exits 1, render --write writes the md files', () => {
  const l = run(['lint', '--audit', join(FIX, 'audit', 'audit.md')])
  assert.equal(l.status, 1)
  assert.match(l.stdout, /audit R2 has no alias/)
  const dir = mkdtempSync(join(tmpdir(), 'rules-cli-'))
  cpSync(join(FIX, 'render'), dir, { recursive: true })
  const out = join(dir, 'out.md')
  const w = spawnSync(process.execPath, [CLI, 'render', '--write', '--rules-dir', dir, '--creator-rules', out], { encoding: 'utf8' })
  assert.equal(w.status, 0, w.stderr)
  assert.equal(readFileSync(out, 'utf8'), readFileSync(join(FIX, 'creator-rules.expected.md'), 'utf8'))
  assert.ok(existsSync(join(dir, 'bank', 'hooks.md')))
  const again = spawnSync(process.execPath, [CLI, 'lint', '--rules-dir', dir, '--audit', join(FIX, 'audit', 'audit.md')], { encoding: 'utf8' })
  assert.doesNotMatch(again.stdout, /\.md/)
})

test('the later subcommands are registered and exit 2 until built', () => {
  for (const sub of ['check', 'raw-check']) {
    const r = run([sub])
    assert.equal(r.status, 2, sub)
    assert.match(r.stderr, new RegExp(`yt rules ${sub}: not built yet`))
  }
  assert.equal(run(['bogus']).status, 2)
})

test('yt rules cite-check --raw prints a problem per bad line and exits 1', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'rules-raw-')), 'raw.jsonl')
  writeFileSync(file, `${JSON.stringify({ video: 'AAAAAAAAAAA', at: '0:30', quote: 'one face' })}\n${JSON.stringify({ video: 'AAAAAAAAAAA', at: '0:30', quote: 'nope nope' })}\n`)
  const env = { ...process.env, YT_PROJECT: '', YT_RULES_TRANSCRIPTS: join(FIX, 'transcripts') }
  const r = spawnSync(process.execPath, [CLI, 'cite-check', '--raw', file, '--rules-dir', FIX], { encoding: 'utf8', cwd: '/', env })
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /^line 2: AAAAAAAAAAA at 0:30: quote not found/m)
  assert.doesNotMatch(r.stdout, /line 1/)
})
