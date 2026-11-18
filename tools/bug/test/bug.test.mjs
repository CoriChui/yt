import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FOUNDATION_ROOT, makerName } from '../../core/lib/foundation.mjs'
import { checkBugQueue } from '../../doctor/lib/checks.mjs'
import { scrubText } from '../lib/scrub.mjs'
import { queueDir, writeReport, readReport, listReports, closeReport, reopenReport, newId } from '../lib/queue.mjs'

const BUG = fileURLToPath(new URL('../bug.mjs', import.meta.url))
const tmp = (p = 'yt-bug-') => fs.mkdtempSync(path.join(os.tmpdir(), p))

function run(args, { queue, cwd = tmp('yt-bug-cwd-'), env = {} } = {}) {
  const r = spawnSync(process.execPath, [BUG, ...args], { cwd, encoding: 'utf8', env: { ...process.env, YT_BUG_QUEUE: queue, YT_PROJECT: '', ...env } })
  return { ...r, out: r.stdout + r.stderr }
}

test('scrubText removes tokens, home paths, private words and model names', () => {
  const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`
  const text = `failed in /Users/someone/Desktop/x with ${token} and Zebra Cake near ${makerName()} 4.5`
  const out = scrubText(text, { privacy: ['zebra cake'], config: { packaging: { vendorNames: [makerName()] } }, env: { username: 'someone', home: '/Users/someone' } })
  assert.doesNotMatch(out, /ghp_/)
  assert.doesNotMatch(out, /someone/)
  assert.doesNotMatch(out, /zebra/i)
  assert.doesNotMatch(out, new RegExp(makerName(), 'i'))
  assert.match(out, /failed in/)
  assert.match(out, /\[removed\]/)
})

test('newId sorts by time', () => {
  const a = newId(new Date('2026-11-18T10:00:00Z'))
  const b = newId(new Date('2026-11-18T10:00:01Z'))
  assert.ok(a < b)
  assert.match(a, /^20261118-\d{6}-[0-9a-f]{4}$/)
})

test('queueDir uses YT_BUG_QUEUE and refuses a folder inside a git work tree', () => {
  const q = tmp()
  assert.equal(queueDir({ YT_BUG_QUEUE: q }), q)
  assert.throws(() => queueDir({ YT_BUG_QUEUE: path.join(FOUNDATION_ROOT, 'bugs-here') }), /git/)
  const repo = tmp()
  execFileSync('git', ['init', '-q', repo])
  assert.throws(() => queueDir({ YT_BUG_QUEUE: path.join(repo, 'q') }), /git/)
})

test('a report is written, read back and listed oldest first', () => {
  const q = tmp()
  const a = writeReport(q, { id: '20261118-100000-aaaa', what: 'first' })
  writeReport(q, { id: '20261118-090000-bbbb', what: 'older' })
  assert.equal(readReport(q, a.id).status, 'open')
  assert.deepEqual(listReports(q).map(r => r.what), ['older', 'first'])
  assert.throws(() => readReport(q, 'nope'), /no report/)
  assert.throws(() => readReport(q, '../x'), /no report/)
})

test('close needs a real foundation commit; reopen keeps the old fix in history', () => {
  const q = tmp()
  writeReport(q, { id: '20261118-100000-aaaa', what: 'x' })
  assert.throws(() => closeReport(q, '20261118-100000-aaaa', { commit: 'deadbeef00' }), /commit/)
  assert.equal(readReport(q, '20261118-100000-aaaa').status, 'open')
  const head = execFileSync('git', ['-C', FOUNDATION_ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const c = closeReport(q, '20261118-100000-aaaa', { commit: head.slice(0, 10), note: 'fixed it' })
  assert.equal(c.status, 'closed')
  assert.equal(c.fixedBy, head)
  assert.equal(c.note, 'fixed it')
  const r = reopenReport(q, '20261118-100000-aaaa')
  assert.equal(r.status, 'open')
  assert.equal(r.history.length, 1)
  assert.equal(r.history[0].fixedBy, head)
})

test('yt bug report writes one scrubbed report and prints its id', () => {
  const q = tmp()
  const log = path.join(tmp(), 'out.log')
  fs.writeFileSync(log, `line one\nnpm token ghp_${'Zz9Yy8Xx7W'.repeat(4)}\n`)
  const r = run(['report', 'build crashed on beat 3', '--cmd', 'yt build', '--log', log], { queue: q })
  assert.equal(r.status, 0, r.out)
  const files = fs.readdirSync(q)
  assert.equal(files.length, 1)
  const rep = JSON.parse(fs.readFileSync(path.join(q, files[0]), 'utf8'))
  assert.equal(rep.status, 'open')
  assert.equal(rep.what, 'build crashed on beat 3')
  assert.equal(rep.cmd, 'yt build')
  assert.match(rep.log, /line one/)
  assert.doesNotMatch(rep.log, /ghp_/)
  assert.match(rep.foundation.commit, /^[0-9a-f]{7,40}$/)
  assert.ok(r.stdout.includes(rep.id))
})

test('report with no text, or a missing log, is handled', () => {
  const q = tmp()
  const none = run(['report'], { queue: q })
  assert.notEqual(none.status, 0)
  assert.equal(fs.readdirSync(q).length, 0)
  const bad = run(['report', 'broke', '--log', '/no/such/file'], { queue: q })
  assert.equal(bad.status, 0)
  assert.match(bad.out, /log/)
  assert.equal(fs.readdirSync(q).length, 1)
})

test('list, show, close and reopen through the command', () => {
  const q = tmp()
  const id = run(['report', 'first bug'], { queue: q }).stdout.trim().split(/\s+/).at(-1)
  assert.match(run(['list'], { queue: q }).stdout, /first bug/)
  assert.match(run(['show', id], { queue: q }).stdout, /first bug/)
  const head = execFileSync('git', ['-C', FOUNDATION_ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  assert.notEqual(run(['close', id, '--commit', 'deadbeef00'], { queue: q }).status, 0)
  assert.equal(run(['close', id, '--commit', head, '--note', 'ok'], { queue: q }).status, 0)
  assert.doesNotMatch(run(['list'], { queue: q }).stdout, /first bug/)
  assert.match(run(['list', '--all'], { queue: q }).stdout, /first bug/)
  assert.equal(run(['reopen', id], { queue: q }).status, 0)
  assert.match(run(['list'], { queue: q }).stdout, /first bug/)
})

test('the doctor line: ok when empty, warns in a foundation session, ok-level inside a video folder', () => {
  assert.equal(checkBugQueue({ open: 0, oldest: null, inVideo: false }).level, 'ok')
  const w = checkBugQueue({ open: 2, oldest: '20261118-100000-aaaa', inVideo: false })
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /2 open/)
  assert.match(w.fix, /yt bug list/)
  assert.equal(checkBugQueue({ open: 2, oldest: '20261118-100000-aaaa', inVideo: true }).level, 'ok')
})
