import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { main } from '../lock.mjs'
import { warnIfHeld } from '../../core/lib/writer-lock.mjs'
import { lintBrief } from '../../core/lib/brief-lint.mjs'
import { main as briefMain } from '../../brief/brief.mjs'

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lock-'))

test('acquire, status, release on cut and motion', () => {
  const root = dir()
  const lines = []
  const out = (l) => lines.push(l)
  main(['acquire', 'cut', '--who', 'ed'], { out, root })
  main(['status'], { out, root })
  assert.match(lines.join('\n'), /cut: held by ed/)
  assert.match(lines.join('\n'), /motion: free/)
  assert.throws(() => main(['release', 'cut', '--who', 'bob'], { out, root }), /locked by ed/)
  main(['release', 'cut', '--who', 'ed'], { out, root })
  assert.match(lines.at(-1), /released/)
  assert.ok(!fs.existsSync(path.join(root, '.cut.json.lock')))
})

test('a second holder waits, then fails with who has it', () => {
  const root = dir()
  main(['acquire', 'motion', '--who', 'a'], { out() {}, root })
  assert.throws(() => main(['acquire', 'motion', '--who', 'b', '--wait', '0'], { out() {}, root }), /locked, held by a/)
})

test('warnIfHeld warns for another holder, not for the holder itself or a free file', () => {
  const root = dir()
  const f = path.join(root, 'cut.json')
  const got = []
  assert.equal(warnIfHeld(f, { who: 'x' }, (m) => got.push(m)), false)
  main(['acquire', 'cut', '--who', 'ed'], { out() {}, root })
  assert.equal(warnIfHeld(f, { who: 'ed' }, (m) => got.push(m)), false)
  assert.equal(warnIfHeld(f, { who: 'bob' }, (m) => got.push(m)), true)
  assert.match(got[0], /locked by ed/)
})

test('a stale lock is not a warning', () => {
  const root = dir()
  main(['acquire', 'cut', '--who', 'ed'], { out() {}, root })
  const f = path.join(root, 'cut.json')
  assert.equal(warnIfHeld(f, { who: 'bob', now: () => Date.now() + 11 * 60000 }, () => {}), false)
})

test('brief lint counts jobs', () => {
  const six = '# Tasks\n1. fix a\n2. fix b\n3. fix c\n'
  assert.equal(lintBrief(six).warn, true)
  assert.equal(lintBrief('Do the one thing.\n\n1. build shot 14\n').warn, false)
  assert.equal(lintBrief('## Files\n- a\n- b\n- c\n- d\n\n## Job\n- build shot 14\n').count, 1)
  const f = path.join(dir(), 'b.md')
  fs.writeFileSync(f, six)
  const lines = []
  briefMain(['lint', f], { out: (l) => lines.push(l) })
  assert.match(lines[0], /3 jobs, the limit is 2/)
})
