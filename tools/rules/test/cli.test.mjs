// The yt rules CLI, run as a child process against the fixture bank.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
  assert.equal(JSON.parse(j.stdout).batches, 1)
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

test('an unknown subcommand exits 2', () => {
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

const writeVerdicts = (entries) => {
  const f = join(mkdtempSync(join(tmpdir(), 'rules-check-')), 'hook.json')
  writeFileSync(f, JSON.stringify(entries))
  return f
}
const inVideo = videoFolder({ channel: 'agent-devlog' })
const hookIds = () => run(['checklist', 'hook'], inVideo).stdout.split('\n').filter((l) => /^[A-Z]+\d+ /.test(l)).map((l) => l.split(' ')[0])

test('yt rules check on a judge file (an object with options) says it is not a rules file and names rules/<step>.json', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'rules-check-')), 'music.json')
  writeFileSync(f, JSON.stringify({ step: 'music', judge: { model: 'm', at: 'now' }, options: [{ id: 'x-1', score: 5, verdict: 'keep', fails: [], notes: [], why: 'w' }] }))
  const r = run(['check', 'hook', f], inVideo)
  assert.equal(r.status, 1)
  assert.match(r.stdout + r.stderr, /judge\/hook\.json|judge file/)
  assert.match(r.stdout + r.stderr, /rules\/hook\.json/)
})

test('yt rules check without a file reads rules/<step>.json of the video folder', () => {
  const dir = videoFolder({ channel: 'agent-devlog' })
  mkdirSync(join(dir, 'rules'))
  writeFileSync(join(dir, 'rules', 'hook.json'), JSON.stringify(hookIds().map((id) => ({ id, verdict: 'pass', why: 'fine' }))))
  const r = run(['check', 'hook'], dir)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /covers the hook checklist/)
})

test('yt rules check passes a file with one entry for every checklist id of the video', () => {
  const ids = hookIds()
  assert.ok(ids.length > 0)
  const f = writeVerdicts(ids.map((id) => ({ id, verdict: 'pass', why: 'fine' })))
  const r = run(['check', 'hook', f], inVideo)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /covers the hook checklist/)
})

test('yt rules check leaves out ids the video format filters out', () => {
  const ids = hookIds()
  const all = run(['checklist', 'hook']).stdout.split('\n').filter((l) => /^[A-Z]+\d+ /.test(l)).map((l) => l.split(' ')[0])
  const extra = all.find((id) => !ids.includes(id))
  assert.ok(extra, 'fixture has an id the build format drops')
  const r = run(['check', 'hook', writeVerdicts([...ids, extra].map((id) => ({ id, verdict: 'pass', why: 'fine' })))], inVideo)
  assert.equal(r.status, 1)
  assert.match(r.stdout, new RegExp(`${extra} is not on the hook checklist`))
})

test('yt rules check names a missing id, an extra id, a repeat and a bad verdict, and exits 1', () => {
  const ids = hookIds()
  const f = writeVerdicts([...ids.slice(1).map((id) => ({ id, verdict: 'pass', why: 'fine' })), { id: 'ZZ9', verdict: 'fail', why: 'x' }, { id: ids[1], verdict: 'na', why: 'x' }])
  const r = run(['check', 'hook', f], inVideo)
  assert.equal(r.status, 1)
  assert.match(r.stdout, new RegExp(`${ids[0]} \\(YouTuber (rule|note)\\) is on the hook checklist and has no entry`))
  assert.match(r.stdout, /ZZ9 is not on the hook checklist/)
  assert.match(r.stdout, new RegExp(`${ids[1]} appears more than once`))
  const bad = run(['check', 'hook', writeVerdicts([{ id: ids[0], verdict: 'maybe', why: 'x' }])], inVideo)
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /verdict/)
})

test('yt rules check needs an entry for a YouTuber note too, and says which group a missing id is in', () => {
  const j = JSON.parse(run(['checklist', 'hook', '--json'], inVideo).stdout)
  const note = j.noteLines[0]?.split(' ')[0]
  assert.ok(note, 'the fixture has a weak YouTuber rule on hook')
  const ids = j.lines.map((l) => l.split(' ')[0])
  const r = run(['check', 'hook', writeVerdicts(ids.filter((id) => id !== note).map((id) => ({ id, verdict: 'pass', why: 'fine' })))], inVideo)
  assert.equal(r.status, 1)
  assert.match(r.stdout, new RegExp(`^${note} \\(YouTuber note\\) is on the hook checklist and has no entry$`, 'm'))
  const ok = run(['check', 'hook', writeVerdicts(ids.map((id) => ({ id, verdict: id === note ? 'fail' : 'pass', why: 'fine' })))], inVideo)
  assert.equal(ok.status, 0, ok.stdout)
  assert.match(ok.stdout, new RegExp(`covers the hook checklist \\(${j.strictLines.length} YouTuber rules, 1 YouTuber notes, 0 our data\\)`))
  assert.match(ok.stdout, /^YouTuber rules failed \(strict[^\n]*\n- none$/m, 'a failed note is not a strict fail')
  assert.match(ok.stdout, new RegExp(`^- ${note}: fine`, 'm'))
})

test('yt rules checklist --batch and --all: a missing batch and a bad number exit 1', () => {
  assert.equal(run(['checklist', 'hook', '--batch', '1'], inVideo).status, 0)
  assert.match(run(['checklist', 'hook', '--batch', '2'], inVideo).stderr, /no batch 2: the hook checklist has 1 batch$/m)
  assert.equal(run(['checklist', 'hook', '--batch', 'x'], inVideo).status, 1)
  assert.equal(run(['checklist', 'hook', '--batch', '1', '--all'], inVideo).status, 1)
  assert.equal(run(['checklist', 'hook', '--all'], inVideo).status, 0)
})

test('yt rules check exits 1 on an unknown step or missing arguments', () => {
  const f = writeVerdicts([])
  assert.equal(run(['check', 'nope', f], inVideo).status, 1)
  assert.equal(run(['check', 'hook'], inVideo).status, 1)
  assert.equal(run(['check', 'hook', '/no/such/file.json'], inVideo).status, 1)
})

test('yt rules show prints why sources like sources, and --short prints one line each', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-show-'))
  cpSync(FIX, dir, { recursive: true })
  const file = join(dir, 'bank', 'hooks.json')
  const list = JSON.parse(readFileSync(file, 'utf8'))
  list.find((p) => p.id === 'HK2').why.sources = [{ video: 'v1', speaker: 'Randy', at: '0:42', quote: 'Say it first.' }]
  writeFileSync(file, JSON.stringify(list))
  const full = spawnSync(process.execPath, [CLI, 'show', 'HK2', '--rules-dir', dir], { encoding: 'utf8', cwd: '/' })
  assert.equal(full.status, 0, full.stderr)
  assert.match(full.stdout, /^why source: Randy, v1 \(First video\) at 0:42: "Say it first\."$/m)
  assert.doesNotMatch(full.stdout, /object Object/)
  const short = spawnSync(process.execPath, [CLI, 'show', 'HK2', '--short', '--rules-dir', dir], { encoding: 'utf8', cwd: '/' })
  assert.equal(short.status, 0, short.stderr)
  const lines = short.stdout.trim().split('\n')
  assert.match(lines[0], /^HK2 \(grade C, best source /)
  assert.deepEqual(lines.slice(1).map((l) => l.split(':')[0]), ['rule', 'why', 'format build', 'format commentary', 'format character'])
  assert.doesNotMatch(short.stdout, /detail|source:/)
})

test('yt rules check prints pass, fail and na counts and warns when na is over a third', () => {
  const ids = JSON.parse(run(['checklist', 'hook', '--format', 'build', '--json']).stdout).lines.map((l) => l.split(' ')[0])
  const dir = mkdtempSync(join(tmpdir(), 'rules-check-'))
  const write = (verdicts) => {
    const file = join(dir, 'hook.json')
    writeFileSync(file, JSON.stringify(ids.map((id, i) => ({ id, verdict: verdicts(i), why: 'because' }))))
    return file
  }
  const cwd = videoFolder({ channel: 'agent-devlog' })
  const ok = run(['check', 'hook', write((i) => (i % 2 ? 'pass' : 'fail'))], cwd)
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, new RegExp(`^${Math.floor(ids.length / 2)} pass, ${Math.ceil(ids.length / 2)} fail, 0 na$`, 'm'))
  assert.doesNotMatch(ok.stdout, /warning/)
  const na = run(['check', 'hook', write(() => 'na')], cwd)
  assert.equal(na.status, 0, na.stderr)
  assert.match(na.stdout, new RegExp(`^0 pass, 0 fail, ${ids.length} na$`, 'm'))
  assert.match(na.stdout, /^warning: .* na, more than a third/m)
})
