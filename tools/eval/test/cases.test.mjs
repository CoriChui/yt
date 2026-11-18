import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { readCase } from '../lib/cases.mjs'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'cases')

function make(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-case-'))
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify(obj))
  return dir
}
const base = { id: 'x', kind: 'hook', record: { file: 'r.txt', words: 'fake' }, inputs: [], expect: { pick: 'a', within: 2 } }

test('the four fixtures read clean', () => {
  for (const k of ['critic', 'editor', 'hook', 'packaging']) {
    const r = readCase(path.join(fixtures, `${k}-1`))
    assert.deepEqual(r.problems, [], k)
    assert.equal(r.case.kind, k)
  }
})

test('a case without a record is refused', () => {
  const { record, ...rest } = base
  assert.ok(readCase(make(rest)).problems.length > 0)
  assert.ok(readCase(make({ ...base, record: { file: 'r.txt' } })).problems.length > 0)
  assert.ok(readCase(make({ ...base, record: { words: 'fake' } })).problems.length > 0)
})

test('a case with an unknown kind is refused', () => {
  assert.ok(readCase(make({ ...base, kind: 'music' })).problems.length > 0)
})

test('a missing or unparsable case.json is a problem, not a throw', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-case-'))
  assert.ok(readCase(dir).problems.length > 0)
  fs.writeFileSync(path.join(dir, 'case.json'), '{nope')
  assert.ok(readCase(dir).problems.length > 0)
})

test('a record file that is not in the case folder is a problem', () => {
  assert.ok(readCase(make(base)).problems.some((p) => /r\.txt/.test(p)))
})
