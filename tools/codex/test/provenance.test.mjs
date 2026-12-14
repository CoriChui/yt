// The Codex stamp, the gate (warn, stop, escape) and the loud fallback.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { codexProblems, fallbackLog, readStamp, roleSaysCodex, stepsCodexProblems, writeStamp } from '../lib/provenance.mjs'
import { LimitError, markOut, withFallback } from '../lib/route.mjs'

const CODEX = fileURLToPath(new URL('../codex.mjs', import.meta.url))
const RULES = fileURLToPath(new URL('../../rules/rules.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url))
fs.chmodSync(FAKE, 0o755)

function box(config = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prov-')))
  const cwd = path.join(dir, 'video')
  fs.mkdirSync(cwd)
  fs.mkdirSync(path.join(dir, 'fake'))
  fs.mkdirSync(path.join(dir, 'home'))
  fs.writeFileSync(path.join(cwd, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, ...config }))
  const env = { ...process.env, YT_PROJECT: '', YT_CODEX_BIN: FAKE, FAKE_DIR: path.join(dir, 'fake'), CODEX_HOME: path.join(dir, 'home'), YT_MODELS_STATE: path.join(dir, 'models-state.json'), YT_FINAL: '' }
  const run = (bin, args, extra = {}) => {
    const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', env: { ...env, ...extra } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const put = (f, x) => {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true })
    fs.writeFileSync(path.join(cwd, f), typeof x === 'string' ? x : JSON.stringify(x))
  }
  return { dir, cwd, env, run, put, state: env.YT_MODELS_STATE }
}

test('yt codex ask --out writes a stamp with engine, model, time and prompt hash', () => {
  const b = box()
  fs.writeFileSync(path.join(b.dir, 'fake', 'reply-1.txt'), 'the answer')
  const r = b.run(CODEX, ['ask', 'Judge it.', '--out', 'judge/x.md'])
  assert.equal(r.code, 0, r.err)
  const s = readStamp(path.join(b.cwd, 'judge/x.md'))
  assert.equal(s.engine, 'codex')
  assert.equal(s.model, 'gpt-fake-1')
  assert.match(s.promptHash, /^[0-9a-f]{16}$/)
  assert.ok(Date.parse(s.at))
})

test('a file with no Codex stamp warns, and stops only on a final when the role says codex', () => {
  const b = box()
  b.put('judge/hook.json', {})
  const file = path.join(b.cwd, 'judge/hook.json')
  const cfg = { models: { judge: ['codex', 'default'] } }
  const w = codexProblems({ file, rel: 'judge/hook.json', config: cfg, role: 'judge', final: false })
  assert.equal(w.warn.length, 1)
  assert.match(w.warn[0], /no Codex stamp/)
  assert.deepEqual(w.stop, [])
  const s = codexProblems({ file, rel: 'judge/hook.json', config: cfg, role: 'judge', final: true })
  assert.equal(s.stop.length, 1)
  assert.deepEqual(s.warn, [])
  // a role set to default is not held to Codex, even in a final
  const d = codexProblems({ file, rel: 'judge/hook.json', config: { models: { judge: 'default' } }, role: 'judge', final: true })
  assert.equal(d.stop.length, 0)
  assert.equal(roleSaysCodex({ models: { judge: 'default' } }, 'judge'), false)
  // a Codex stamp passes
  writeStamp(file, { engine: 'codex', model: 'm', promptHash: 'h' })
  assert.deepEqual(codexProblems({ file, rel: 'x', config: cfg, role: 'judge', final: true }), { warn: [], stop: [] })
})

test('stepsCodexProblems reads the judge, critic and beat-check files and skips missing ones', () => {
  const b = box()
  b.put('judge/hook.json', {})
  b.put('rules/build.json', [])
  b.put('flow/data-check.json', {})
  const r = stepsCodexProblems({ root: b.cwd, config: {}, steps: ['hook', 'build', 'data', 'sfx'], final: true })
  assert.equal(r.stop.length, 3)
  assert.ok(r.stop.some((l) => /rules\/build\.json/.test(l)))
})

test('yt rules judgment: no stamp warns, --final stops, --allow-claude --why records the escape', () => {
  const b = box()
  b.put('judge/hook.json', {})
  const warn = b.run(RULES, ['judgment', 'hook'])
  assert.match(warn.out, /warning: judge\/hook\.json has no Codex stamp/)
  const stop = b.run(RULES, ['judgment', 'hook', '--final'])
  assert.equal(stop.code, 1)
  assert.match(stop.err, /no Codex stamp/)
  const noWhy = b.run(RULES, ['judgment', 'hook', '--allow-claude'])
  assert.equal(noWhy.code, 2)
  const ok = b.run(RULES, ['judgment', 'hook', '--final', '--allow-claude', '--why', 'codex was out all night'])
  assert.match(ok.out, /recorded: judge\/hook\.json made on Claude, allowed \(codex was out all night\)/)
  assert.doesNotMatch(ok.err, /no Codex stamp/)
  const s = readStamp(path.join(b.cwd, 'judge/hook.json'))
  assert.deepEqual([s.engine, s.allowed, s.why], ['claude', true, 'codex was out all night'])
})

test('a fallback from Codex to Claude prints a loud line and is recorded with its reason', async () => {
  const b = box()
  const said = []
  const r = await withFallback({
    config: {}, step: 'judge', say: (l) => said.push(l), file: b.state,
    run: async (spec) => {
      if (spec.backend === 'codex') throw new LimitError('codex', 'usage limit, try again in 2 hours')
      return { model: 'claude-x' }
    },
  })
  assert.equal(r.backend.backend, 'default')
  assert.ok(said.some((l) => /^CODEX FALLBACK: judge runs on Claude/.test(l)), said.join('\n'))
  const rec = fs.readFileSync(fallbackLog(b.state), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(rec.length, 1)
  assert.equal(rec[0].step, 'judge')
  assert.match(rec[0].reason, /codex hit its usage limit/)
})

test('a step skipped past an out Codex is recorded too, and a Codex run records nothing', async () => {
  const b = box()
  markOut('codex', { resetAt: new Date(Date.now() + 3600e3).toISOString(), file: b.state })
  const said = []
  await withFallback({ config: {}, step: 'critic', say: (l) => said.push(l), file: b.state, run: async () => ({ model: 'm' }) })
  assert.ok(said.some((l) => /^CODEX FALLBACK: critic/.test(l)))
  const c = box()
  await withFallback({ config: {}, step: 'critic', say: () => {}, file: c.state, run: async () => ({ model: 'm' }) })
  assert.equal(fs.existsSync(fallbackLog(c.state)), false)
})

test('yt codex ask --step on an out Codex prints the loud line and records it', () => {
  const b = box()
  markOut('codex', { resetAt: new Date(Date.now() + 3600e3).toISOString(), file: b.state })
  const r = b.run(CODEX, ['ask', '--step', 'judge', 'go'])
  assert.equal(r.code, 3)
  assert.match(r.err, /judge continues on default/)
  assert.match(r.err, /CODEX FALLBACK: judge will run on Claude/)
  assert.match(fs.readFileSync(fallbackLog(b.state), 'utf8'), /"step":"judge"/)
})
