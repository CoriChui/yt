// yt judge run, with a stub codex that writes the two files, a stub yt, and a stub default. No real calls.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const JUDGE = fileURLToPath(new URL('../judge.mjs', import.meta.url))
const CODEX = fileURLToPath(new URL('./fixtures/stub-codex.mjs', import.meta.url))
fs.chmodSync(CODEX, 0o755)

function box() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-judge-t-')))
  const fake = path.join(dir, 'fake')
  const cwd = path.join(dir, 'video')
  fs.mkdirSync(fake)
  fs.mkdirSync(path.join(cwd, 'hook'), { recursive: true })
  fs.writeFileSync(path.join(cwd, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  fs.writeFileSync(path.join(cwd, 'hook/candidates.json'), '{"candidates":[{"id":"h1","text":"x"}]}')
  const yt = path.join(dir, 'yt')
  fs.writeFileSync(yt, '#!/bin/sh\necho "yt $@" >> "$FAKE_DIR/yt.log"\necho "stub output of yt $1 $2"\n')
  fs.chmodSync(yt, 0o755)
  const default = path.join(dir, 'rt.mjs')
  const answer = { judge: { step: 'hook', judge: { model: 'm', at: '2026-12-12T12:00:00Z' }, options: [{ id: 'h1', score: 5, verdict: 'keep', fails: [], notes: [], why: 'ok' }] }, rules: [{ id: 'HK1', verdict: 'pass', why: 'ok' }] }
  fs.writeFileSync(default, `#!/usr/bin/env node\nimport { appendFileSync } from 'node:fs'\nfor await (const c of process.stdin) void c\nappendFileSync(process.env.FAKE_DIR + '/rt.log', 'call\\n')\nprocess.stdout.write(JSON.stringify({ result: ${JSON.stringify(JSON.stringify(answer))}, is_error: false }))\n`)
  fs.chmodSync(default, 0o755)
  const env = { ...process.env, YT_PROJECT: '', FAKE_DIR: fake, YT_CODEX_BIN: CODEX, YT_JUDGE_YT: yt, YT_MODEL_BIN: default, CODEX_HOME: path.join(dir, 'ch'), YT_RUNTIME_HOME: path.join(dir, 'cl'), YT_MODELS_STATE: path.join(dir, 'state.json') }
  const run = (args, extra = {}) => {
    const r = spawnSync(process.execPath, [JUDGE, ...args], { cwd, encoding: 'utf8', env: { ...env, ...extra } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  return { dir, fake, cwd, run, calls, state: env.YT_MODELS_STATE }
}

test('judge run on codex: packet has the pasted material, files land in judge/ and rules/, the stamp runs', () => {
  const b = box()
  fs.writeFileSync(b.state, JSON.stringify({ out: {}, last: {} }))
  const r = b.run(['run', 'hook'])
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.err, /judging hook on codex/)
  const c = b.calls()
  assert.equal(c.length, 1)
  assert.ok(c[0].args.includes('workspace-write'))
  assert.ok(c[0].user.includes('hook/candidates.json'))
  assert.ok(c[0].user.includes('stub output of yt rules judgment'))
  assert.ok(c[0].user.includes('agents/judge.md'))
  assert.equal(JSON.parse(fs.readFileSync(path.join(b.cwd, 'judge/hook.json'), 'utf8')).options[0].id, 'h1')
  assert.ok(fs.existsSync(path.join(b.cwd, 'rules/hook.json')))
  assert.match(fs.readFileSync(path.join(b.fake, 'yt.log'), 'utf8'), /rules judgment hook --stamp/)
  // the scratch folder is the only place codex wrote: -C is not the video folder
  assert.notEqual(c[0].args[c[0].args.indexOf('-C') + 1], b.cwd)
})

test('judge run falls back to default when codex hits its limit, and marks codex out', () => {
  const b = box()
  const r = b.run(['run', 'hook'], { FAKE_MODE: 'limit' })
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.err, /codex hit its limit/)
  assert.match(r.err, /judging hook on default/)
  assert.ok(fs.existsSync(path.join(b.fake, 'rt.log')))
  assert.ok(JSON.parse(fs.readFileSync(b.state, 'utf8')).out.codex)
})

test('judge run skips codex when it is out, and refuses packaging and unknown steps', () => {
  const b = box()
  fs.writeFileSync(b.state, JSON.stringify({ out: { codex: { until: new Date(Date.now() + 3600_000).toISOString(), known: true } }, last: {} }))
  const r = b.run(['run', 'hook'])
  assert.equal(r.code, 0, r.err)
  assert.equal(b.calls().length, 0)
  assert.ok(fs.existsSync(path.join(b.fake, 'rt.log')))
  assert.equal(b.run(['run', 'packaging']).code, 2)
  assert.equal(b.run(['run', 'nope']).code, 2)
})

test('judge run exits 1 with one line when every backend fails', () => {
  const b = box()
  const r = b.run(['run', 'hook'], { FAKE_MODE: 'limit', YT_MODEL_BIN: '/nonexistent/default' })
  assert.equal(r.code, 1)
  assert.match(r.err, /no backend judged hook/)
})
