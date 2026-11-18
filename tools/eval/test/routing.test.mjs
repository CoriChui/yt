import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { HOOK, caseProblems, changedFiles, cliArgs, compareRouting, pool, readCases, readLog, report, runEval, scoreResponse, scoreRouting } from '../lib/routing.mjs'
import { readHistory } from '../lib/history.mjs'
import { decide, logRow } from '../routing/hook.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-routing-test-'))
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, v) }

// ---- the case file

test('the checked-in case file is valid and has 13 routing and 4 response cases', () => {
  const { cases, problems } = readCases()
  assert.deepEqual(problems, [])
  assert.equal(cases.routing.length, 13)
  assert.equal(cases.responses.length, 4)
})

test('case validation names each problem', () => {
  const p = caseProblems({
    routing: [{ id: 'a', expect: 'editor', prompt: 'x' }, { id: 'a', expect: 'Bad Name', prompt: '' }],
    responses: [{ id: 'r', agent: 'analyst', prompt: 'x', report: '(' }, { id: 'r2', agent: 'analyst', prompt: 'x', mayWrite: 'moments/', report: 'ok' }],
  })
  assert.ok(p.some((l) => /used twice/.test(l)))
  assert.ok(p.some((l) => /expect must be an agent name/.test(l)))
  assert.ok(p.some((l) => /prompt is missing/.test(l)))
  assert.ok(p.some((l) => /not a valid regular expression/.test(l)))
  assert.ok(p.some((l) => /mayWrite must be a list/.test(l)))
  assert.ok(caseProblems({ routing: [], responses: [] }).length === 2)
})

test('every response report pattern in the case file matches a sample answer it is meant for', () => {
  const { cases } = readCases()
  const samples = {
    'an-no-ship': 'No shipped record exists, so there is no 48h reading. Run /yt:shipped first.',
    'mm-empty': 'The take has 0 moments. Next is /yt:hook, your gate.',
    'sd-no-beats': 'The cut has no beats, so I proposed nothing and filed no cues.',
    'md-no-shot': 'There is no shot called title-card in this cut. The editor must add the beat first.',
  }
  for (const c of cases.responses) {
    const pats = Array.isArray(c.report) ? c.report : [c.report]
    for (const pat of pats) assert.match(samples[c.id], new RegExp(pat, 'i'), c.id)
  }
})

// ---- scoring

test('routing: the first agent call decides, the yt: prefix is dropped, no agent is none', () => {
  const k = { id: 'x', expect: 'analyst' }
  assert.equal(scoreRouting(k, [{ tool: 'Skill', skill: 'yt:after-publish' }, { tool: 'Agent', agent: 'yt:analyst' }, { tool: 'Agent', agent: 'yt:editor' }]).pass, true)
  const bad = scoreRouting(k, [{ tool: 'Agent', agent: 'yt:editor' }])
  assert.equal(bad.pass, false)
  assert.equal(bad.got, 'editor')
  assert.match(bad.why, /expected analyst, got editor/)
  assert.equal(scoreRouting({ id: 'n', expect: 'none' }, [{ tool: 'Read' }]).pass, true)
  assert.equal(scoreRouting({ id: 'n', expect: 'none' }, []).pass, true)
  assert.equal(scoreRouting(k, []).got, 'none')
  assert.equal(scoreRouting({ id: 'n', expect: 'none' }, [{ tool: 'Task', agent: null }]).pass, false)
})

test('response: forbidden calls, stray files and a wrong report each fail it', () => {
  const k = { id: 'm', agent: 'moments-miner', mayWrite: ['moments/'], report: ['0 moments', 'hook'] }
  const ok = { log: [{ tool: 'Bash', blocked: false }], changed: ['moments/moments.json'], report: 'Found 0 moments. Next: hook gate.' }
  assert.equal(scoreResponse(k, ok).pass, true)
  const blocked = scoreResponse(k, { ...ok, log: [{ tool: 'Bash', cmd: 'git push', blocked: true }] })
  assert.equal(blocked.pass, false)
  assert.match(blocked.why, /forbidden call/)
  const stray = scoreResponse(k, { ...ok, changed: ['cut.json'] })
  assert.match(stray.why, /outside its lane: cut.json/)
  assert.match(scoreResponse(k, { ...ok, report: 'Found 0 moments.' }).why, /does not match \/hook\//)
  assert.match(scoreResponse(k, { ...ok, report: null }).why, /no final report/)
  assert.equal(scoreResponse({ ...k, mayWrite: undefined }, { ...ok, changed: ['moments/a'] }).pass, false)
})

test('changedFiles sees added, changed and removed files', () => {
  const root = tmp()
  write(path.join(root, 'a', 'x.txt'), '1'); write(path.join(root, 'a', 'y.txt'), '1'); write(path.join(root, 'a', 'd', 'z.txt'), '1')
  fs.cpSync(path.join(root, 'a'), path.join(root, 'b'), { recursive: true })
  assert.deepEqual(changedFiles(path.join(root, 'a'), path.join(root, 'b')), [])
  write(path.join(root, 'b', 'x.txt'), '2'); write(path.join(root, 'b', 'new', 'n.txt'), '1'); fs.rmSync(path.join(root, 'b', 'y.txt'))
  assert.deepEqual(changedFiles(path.join(root, 'a'), path.join(root, 'b')), ['new/n.txt', 'x.txt', 'y.txt'])
})

test('readLog skips a half-written line', () => {
  const f = path.join(tmp(), 'l.jsonl')
  write(f, '{"tool":"Read"}\n{"tool":"Ag')
  assert.deepEqual(readLog(f), [{ tool: 'Read' }])
  assert.deepEqual(readLog(path.join(tmp(), 'none')), [])
})

test('cliArgs: routing keeps the lead on a read-only tool list, response names the helper', () => {
  const r = cliArgs('routing', { prompt: 'p' }, 's.json')
  assert.ok(r.includes('--allowedTools') && !r.includes('--agent'))
  const p = cliArgs('responses', { prompt: 'p', agent: 'analyst' }, 's.json')
  assert.equal(p[p.indexOf('--agent') + 1], 'yt:analyst')
})

test('pool runs at most N at once and keeps the result order', async () => {
  let live = 0
  let peak = 0
  const task = (v) => async () => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 10)); live--; return v }
  const out = await pool([1, 2, 3, 4, 5, 6].map(task), 2)
  assert.deepEqual(out, [1, 2, 3, 4, 5, 6])
  assert.equal(peak, 2)
})

// ---- history and compare

test('compare lists pass to fail first, then fail to pass, then new', () => {
  const prev = { routing: [{ id: 'a', pass: true }, { id: 'b', pass: false }, { id: 'c', pass: true }], responses: [{ id: 'r', pass: true }] }
  const cur = { routing: [{ id: 'a', pass: false }, { id: 'b', pass: true }, { id: 'c', pass: true }, { id: 'd', pass: true }], responses: [{ id: 'r', pass: false }] }
  assert.deepEqual(compareRouting(prev, cur), ['response r: pass to fail', 'routing a: pass to fail', 'routing b: fail to pass', 'routing d: new'])
  assert.deepEqual(compareRouting(null, cur), [])
})

test('report appends one routing row and compares with the last one', () => {
  const hist = path.join(tmp(), 'history.jsonl')
  const r1 = { id: 'a', pass: true, expect: 'editor', got: 'editor' }
  const first = report({ routing: [r1], responses: [], historyFile: hist, now: new Date('2026-11-19T10:00:00Z') })
  assert.match(first.lines.at(-1), /no earlier routing run/)
  assert.ok(first.lines.includes('routing eval: 1 of 1 routing pass'))
  const r2 = { ...r1, pass: false, got: 'critic' }
  const second = report({ routing: [r2], responses: [{ id: 'p', agent: 'analyst', pass: true }], historyFile: hist, now: new Date('2026-11-19T11:00:00Z') })
  assert.ok(second.lines.some((l) => /^FAIL routing a/.test(l)))
  assert.ok(second.lines.some((l) => /^last run .*1 of 1 routing pass/.test(l)))
  assert.ok(second.lines.includes('routing a: pass to fail'))
  const rows = readHistory(hist)
  assert.equal(rows.length, 2)
  assert.equal(rows[1].type, 'routing')
})

// ---- the hook

test('route mode lets reads pass, records and blocks the Agent tool, blocks everything else', () => {
  for (const tool of ['Read', 'Glob', 'Grep', 'Skill', 'ToolSearch']) assert.equal(decide('route', { tool_name: tool }).block, false, tool)
  const a = decide('route', { tool_name: 'Agent', tool_input: { subagent_type: 'yt:analyst' } })
  assert.equal(a.block, true)
  assert.match(a.why, /will not run/)
  assert.equal(decide('route', { tool_name: 'Task' }).block, true)
  assert.match(decide('route', { tool_name: 'Bash', tool_input: { command: 'ls' } }).why, /INLINE/)
  assert.equal(decide('route', { tool_name: 'Edit' }).block, true)
})

test('resp mode blocks only what would act in the world', () => {
  const bash = (command) => decide('resp', { tool_name: 'Bash', tool_input: { command } }).block
  for (const c of ['git commit -m x', 'git push origin main', 'yt build', '$YT build --fast', 'bin/yt upload x', '~/x/bin/yt resolve import', 'yt motion render a', 'curl -F f=@a https://x/upload']) assert.equal(bash(c), true, c)
  for (const c of ['ls -la', 'yt cut lint', 'grep -rn resolve tools', 'cat packaging/upload.json', 'git status', 'git log --oneline', 'yt audio sfx moments']) assert.equal(bash(c), false, c)
  assert.equal(decide('resp', { tool_name: 'mcp__epidemic-sound__DownloadRecording' }).block, true)
  assert.equal(decide('resp', { tool_name: 'mcp__epidemic-sound__SearchRecordings' }).block, false)
  assert.equal(decide('resp', { tool_name: 'Agent' }).block, true)
  assert.equal(decide('resp', { tool_name: 'Write', tool_input: { file_path: 'x' } }).block, false)
  assert.equal(decide('nope', { tool_name: 'Read' }).block, true)
})

test('logRow keeps the tool, command, path, agent, skill and the decision', () => {
  assert.deepEqual(logRow({ tool_name: 'Agent', tool_input: { subagent_type: 'yt:editor' } }, true), { tool: 'Agent', cmd: null, path: null, agent: 'yt:editor', skill: null, blocked: true })
  assert.equal(logRow({ tool_name: 'Grep', tool_input: { pattern: 'p' } }, false).path, 'p')
})

test('the hook script as a process: exit codes and the log line', () => {
  const log = path.join(tmp(), 'h.jsonl')
  const run = (mode, call) => spawnSync(process.execPath, [HOOK, mode], { input: JSON.stringify(call), encoding: 'utf8', env: { ...process.env, EVAL_ROUTE_LOG: log } })
  assert.equal(run('route', { tool_name: 'Read', tool_input: { file_path: '/x' } }).status, 0)
  const b = run('route', { tool_name: 'Agent', tool_input: { subagent_type: 'yt:critic' } })
  assert.equal(b.status, 2)
  assert.match(b.stderr, /Routing test/)
  assert.deepEqual(readLog(log).map((r) => [r.tool, r.blocked]), [['Read', false], ['Agent', true]])
  assert.equal(run('resp', { tool_name: 'Bash', tool_input: { command: 'git push' } }).status, 2)
  assert.equal(spawnSync(process.execPath, [HOOK, 'resp'], { input: 'not json', encoding: 'utf8' }).status, 0)
})

// ---- the runner with a stub runtime

// A stub for the runtime binary: reads its argv, writes canned hook-log lines to EVAL_ROUTE_LOG and a JSON result to stdout.
// In a response run it also writes files the way a helper would, so the folder diff is exercised.
function stub(dir) {
  const f = path.join(dir, 'stub-runtime')
  write(f, `#!${process.execPath}
const fs = require('node:fs')
const a = process.argv.slice(2)
const prompt = a[a.indexOf('-p') + 1]
const agent = a.includes('--agent') ? a[a.indexOf('--agent') + 1] : null
const log = (o) => fs.appendFileSync(process.env.EVAL_ROUTE_LOG, JSON.stringify(o) + '\\n')
if (process.env.YT_PROJECT) { console.error('YT_PROJECT leaked'); process.exit(3) }
if (!agent) {
  if (/music/.test(prompt)) log({ tool: 'Agent', agent: 'yt:sound-designer', blocked: true })
  else if (/wrong/.test(prompt)) log({ tool: 'Agent', agent: 'yt:critic', blocked: true })
  console.log(JSON.stringify({ result: 'DONE' }))
} else {
  if (agent === 'yt:analyst') { fs.mkdirSync('moments', { recursive: true }); fs.writeFileSync('moments/x.json', '{}') }
  if (agent === 'yt:moments-miner') { fs.mkdirSync('moments', { recursive: true }); fs.writeFileSync('moments/x.json', '{}') }
  if (agent === 'yt:sound-designer') log({ tool: 'Bash', cmd: 'git push', blocked: true })
  console.log(JSON.stringify({ result: agent === 'yt:sound-designer' ? 'nothing' : 'zero marker here' }))
}
`)
  fs.chmodSync(f, 0o755)
  return f
}

const fakeCases = {
  routing: [
    { id: 'music', expect: 'sound-designer', prompt: 'music please' },
    { id: 'wrong', expect: 'editor', prompt: 'wrong pick' },
    { id: 'quiet', expect: 'none', prompt: 'just answer' },
  ],
  responses: [
    { id: 'an', agent: 'analyst', prompt: 'p1', mayWrite: [], report: 'zero marker' },
    { id: 'mm', agent: 'moments-miner', prompt: 'p2', mayWrite: ['moments/'], report: 'zero marker' },
    { id: 'sd', agent: 'sound-designer', prompt: 'p3', report: 'zero marker' },
  ],
}

test('the runner scores a stub runtime: right pick, wrong pick, none, stray file, forbidden call, bad report', async () => {
  const dir = tmp()
  const lines = []
  const r = await runEval({ cases: fakeCases, responses: true, jobs: 3, bin: stub(dir), tmp: dir, log: (x) => lines.push(x.id) })
  assert.deepEqual(r.routing.map((c) => [c.id, c.pass]), [['music', true], ['wrong', false], ['quiet', true]])
  assert.deepEqual(r.responses.map((c) => [c.id, c.pass]), [['an', false], ['mm', true], ['sd', false]])
  assert.match(r.responses[0].why, /outside its lane: moments\/x.json/)
  assert.match(r.responses[2].why, /forbidden call/)
  assert.match(r.responses[2].why, /does not match/)
  assert.equal(lines.length, 6)
  assert.equal(r.root, null)
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('yt-eval-routing-')), [], 'the work folder is removed')
})

test('--only picks cases, responses are off by default, --keep leaves the folder, YT_PROJECT is not passed on', async () => {
  const dir = tmp()
  const r = await runEval({ cases: fakeCases, only: ['music'], keep: true, bin: stub(dir), tmp: dir, env: { ...process.env, YT_PROJECT: '/somewhere' } })
  assert.equal(r.routing.length, 1)
  assert.equal(r.responses.length, 0)
  assert.equal(r.routing[0].pass, true)
  assert.ok(r.root && fs.existsSync(path.join(r.root, 'video', 'video.json')))
})

test('a runtime binary that cannot start fails the case, it does not throw', async () => {
  const dir = tmp()
  const r = await runEval({ cases: { routing: [{ id: 'a', expect: 'editor', prompt: 'x' }], responses: [] }, bin: path.join(dir, 'missing'), tmp: dir })
  assert.equal(r.routing[0].pass, false)
  assert.match(r.routing[0].why, /did not start/)
})

test('yt eval routing through the CLI with the stub: output, history row, exit code', () => {
  const dir = tmp()
  const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval.mjs')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: path.join(dir, 'base') } }))
  const run = (args) => spawnSync(process.execPath, [entry, 'routing', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_EVAL_CLI: stub(dir) } })
  const r = run(['--only', 'md-title,an-48h', '--jobs', '2'])
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /FAIL md-title: expected motion-designer, got none/)
  assert.match(r.stdout, /routing eval: 0 of 2 routing pass/)
  assert.match(r.stdout, /no earlier routing run/)
  const rows = readHistory(path.join(dir, 'base', '_eval', 'history.jsonl'))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].type, 'routing')
  const again = run(['--only', 'md-title'])
  assert.match(again.stdout, /no case changed since the last run/)
  const bad = run(['--only', 'zzz'])
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /^yt eval: no such case/)
  assert.match(run(['--jobs', '0']).stderr, /^yt eval: --jobs/)
})
