// The bank library: loading and checking concept files, resolving ids, and the eligibility rule for checklists.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FORMATS, eligible, formatProblem, loadBank, resolveId, strength, tierOf } from '../lib/bank.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const bank = loadBank(FIX)
const get = (id) => bank.principles.get(id)
const copyFix = () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-bank-'))
  cpSync(FIX, dir, { recursive: true })
  return dir
}

test('loadBank reads every concept file and reports schema problems', () => {
  assert.deepEqual(bank.problems, [])
  assert.deepEqual(bank.concepts, ['hooks', 'thumbnails'])
  assert.equal(bank.principles.size, 8)
  assert.equal(bank.aliases.R6, 'HK2')

  const dir = copyFix()
  const file = join(dir, 'bank', 'hooks.json')
  const list = JSON.parse(readFileSync(file, 'utf8'))
  list[0].evidence = 'Z'
  writeFileSync(file, JSON.stringify(list))
  const bad = loadBank(dir)
  assert.equal(bad.problems.length, 1)
  assert.match(bad.problems[0], /hooks\.json/)
  assert.match(bad.problems[0], /HK1/)
  assert.match(bad.problems[0], /evidence/)
})

test('resolveId follows an alias and a merge', () => {
  assert.equal(resolveId(bank, 'R6').id, 'HK2')
  assert.equal(resolveId(bank, 'HK5').id, 'HK2')
  assert.equal(resolveId(bank, 'HK1').id, 'HK1')
  assert.equal(resolveId(bank, 'R99'), null)
  assert.equal(resolveId(bank, 'ZZ1'), null)
})

test('tierOf takes the best speaker tier and counts per tier', () => {
  assert.deepEqual(tierOf(bank, get('HK1')), { best: 'top', counts: { staff: 0, top: 1, other: 0 } })
  assert.equal(tierOf(bank, get('TH1')).best, 'staff')
  assert.equal(tierOf(bank, get('HK2')).best, 'other')
  const stranger = { sources: [{ video: 'v1', speaker: 'Nobody', at: '0:01' }] }
  assert.equal(tierOf(bank, stranger).best, 'other')
})

test('eligible keeps a top-sourced C rule and drops an other-only C rule', () => {
  assert.equal(eligible(bank, get('HK1'), {}), true)
  assert.equal(eligible(bank, get('HK2'), {}), false)
  const supported = { ...get('HK2'), ourData: { verdict: 'supported', note: 'n', source: 'r', date: '2026-12-01' } }
  assert.equal(eligible(bank, supported, {}), true)
})

test('eligible drops contradicted, rejected, merged, and format fit no', () => {
  assert.equal(eligible(bank, get('HK3'), {}), false)
  assert.equal(eligible(bank, get('HK4'), {}), false)
  assert.equal(eligible(bank, get('HK5'), {}), false)
  assert.equal(eligible(bank, get('HK6'), { format: 'build' }), false)
  assert.equal(eligible(bank, get('HK6'), { format: 'commentary' }), true)
})

test('eligible drops owner voice-style when voiceStyle is set, keeps it when not', () => {
  assert.equal(eligible(bank, get('HK7'), { voiceStyle: true }), false)
  assert.equal(eligible(bank, get('HK7'), {}), true)
})

test('strength sorts by tier, then grade, then source count', () => {
  const key = (id) => strength(bank, get(id))
  assert.deepEqual(key('TH1'), [2, 1, 1])
  assert.deepEqual(key('HK6'), [0, 3, 1])
  const cmp = (x, y) => {
    const i = x.findIndex((v, n) => v !== y[n])
    return i === -1 ? 0 : y[i] - x[i]
  }
  const order = ['HK2', 'HK6', 'HK1', 'TH1'].sort((a, b) => cmp(key(a), key(b)))
  assert.deepEqual(order, ['TH1', 'HK1', 'HK6', 'HK2'])
})

test('duplicate ids across two concept files are a problem', () => {
  const dir = copyFix()
  const hooks = JSON.parse(readFileSync(join(dir, 'bank', 'hooks.json'), 'utf8'))
  const thumbs = JSON.parse(readFileSync(join(dir, 'bank', 'thumbnails.json'), 'utf8'))
  writeFileSync(join(dir, 'bank', 'thumbnails.json'), JSON.stringify([...thumbs, hooks[0]]))
  const dup = loadBank(dir)
  assert.equal(dup.problems.length, 1)
  assert.match(dup.problems[0], /duplicate id/)
  assert.match(dup.problems[0], /HK1/)
})

test('a principle without why, or with a basis outside the four, is a schema problem', () => {
  const dir = copyFix()
  const file = join(dir, 'bank', 'hooks.json')
  const list = JSON.parse(readFileSync(file, 'utf8'))
  delete list[0].why
  list[1].why.basis = 'hunch'
  writeFileSync(file, JSON.stringify(list))
  const bad = loadBank(dir)
  assert.equal(bad.problems.length, 2)
  assert.match(bad.problems[0], /HK1.*why/)
  assert.match(bad.problems[1], /HK2.*basis/)
})

test('resolveId follows an alias to the live principle when the alias target is itself merged', () => {
  const dir = copyFix()
  writeFileSync(join(dir, 'aliases.json'), JSON.stringify({ R6: 'HK5' }))
  assert.equal(resolveId(loadBank(dir), 'R6').id, 'HK2')
})

test('formatProblem names an unknown format and passes known ones', () => {
  assert.equal(formatProblem(undefined), null)
  for (const f of FORMATS) assert.equal(formatProblem(f), null)
  assert.match(formatProblem('docu'), /unknown format "docu"/)
  assert.equal(eligible(bank, get('HK1'), { format: 'docu' }), true)
})

test('tierOf counts a speaker named like an Object.prototype key as other', () => {
  const p = { sources: [{ video: 'v1', speaker: 'Toppy', at: '0:01' }, { video: 'v1', speaker: 'Mystery', at: '0:02' }] }
  const b = { ...bank, sources: { speakers: { Toppy: { tier: 'constructor' }, Mystery: { tier: 'toString' } } } }
  assert.deepEqual(tierOf(b, p).counts, { staff: 0, top: 0, other: 2 })
})
