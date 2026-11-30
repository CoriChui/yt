// The phrase bank: where it lives, how it is split so a run can prove it read all of it, and what happens when it is missing.
// Made-up quotes only; the real bank lives outside the repo.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { bankFile, bankParts, bankText, loadBank } from '../lib/bank.mjs'

const raw = (n) => Array.from({ length: n }, (_, i) => ({ phrase: `p${i}`, situation: i % 2 ? 'it_broke' : 'verdict', quote: `quote ${i} ${'é'.repeat(50)}`, means: 'm', tone: 't', channel: 'c', url: 'u' }))
function write(list) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-bank-')), 'bank.json')
  fs.writeFileSync(f, JSON.stringify(list))
  return f
}
const keys = (text) => [...text.matchAll(/^b\d{3}/gm)].map((m) => m[0])

test('parts hold every entry once, end in a marker, stay under the size', () => {
  const es = loadBank(write(raw(300)))
  const ps = bankParts(es, 4000)
  assert.ok(ps.length > 5)
  assert.deepEqual(ps.flatMap((p) => keys(p.text)), es.map((e) => e.key))
  for (const p of ps) {
    assert.ok(Buffer.byteLength(p.text) <= 4100, `part ${p.n} is ${Buffer.byteLength(p.text)} bytes`)
    assert.ok(p.text.endsWith(`-- end of part ${p.n} of ${ps.length}, code ${p.code} --`))
  }
  assert.equal(new Set(ps.map((p) => p.code)).size, ps.length)
})

test('an entry with line breaks stays on one line', () => {
  const es = loadBank(write([{ ...raw(1)[0], quote: 'one\ntwo' }]))
  assert.match(bankParts(es)[0].text, /^b001 .*"one two"/m)
})

test('a code changes when a quote changes', () => {
  const a = loadBank(write(raw(3)))
  const b = a.map((e, i) => (i === 1 ? { ...e, quote: 'another' } : e))
  assert.notEqual(bankParts(a)[0].code, bankParts(b)[0].code)
})

test('a missing bank is one clear line', () => {
  assert.throws(() => loadBank('/nope/bank.json'), /no phrase bank at \/nope\/bank\.json/)
})

test('a broken bank names the file and the entry', () => {
  assert.throws(() => loadBank(write({ a: 1 })), /bank\.json is not a list/)
  assert.throws(() => loadBank(write([{ situation: 'x' }])), /entry 1 has no quote/)
})

test('the default path is in the channel data folder, and voice.bank overrides it', () => {
  assert.equal(bankFile({ paths: { outputBase: '/m' }, channel: { id: 'agent-devlog' } }), '/m/channels/agent-devlog/voice/bank.json')
  assert.equal(bankFile({ paths: { outputBase: '/m' }, channel: { id: 'x' }, voice: { bank: '/b.json' } }), '/b.json')
})

test('the overview counts parts and situations; a situation lists only its own, with no code', () => {
  const es = loadBank(write(raw(5)))
  assert.match(bankText(es, {}), /5 entries in 1 part[\s\S]*verdict 3[\s\S]*it_broke 2/)
  const one = bankText(es, { situation: 'it_broke' })
  assert.deepEqual(keys(one), ['b002', 'b004'])
  assert.doesNotMatch(one, /code/)
  assert.throws(() => bankText(es, { situation: 'nope' }), /no situation "nope".*it_broke, verdict/)
  assert.throws(() => bankText(es, { part: 2 }), /part 1 to 1/)
})
