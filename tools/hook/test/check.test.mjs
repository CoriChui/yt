import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { candidates, hook, sampleCopy, saveCandidates } from './helpers.mjs'

const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'moments.json')

// The sample after recording: c2 and c6 re-pointed at real moments, the rest left as they were.
function recorded() {
  const dir = sampleCopy()
  mkdirSync(join(dir, 'moments'), { recursive: true })
  copyFileSync(fixture, join(dir, 'moments', 'moments.json'))
  const doc = candidates(dir)
  const byId = id => doc.candidates.find(c => c.id === id)
  byId('c2').facts = [{ text: 'the finished timer rings', ref: 'moment:m-ring' }]
  byId('c6').facts = [{ text: 'the owner steps in', ref: 'moment:m-fix1' }, { text: 'the timer rings', ref: 'moment:m-ring' }]
  saveCandidates(dir, doc)
  return dir
}
const check = dir => hook(dir, 'check', '--fixture', 'fixtures/pitch.json')
const result = dir => JSON.parse(readFileSync(join(dir, 'hook', 'check.json'), 'utf8'))

test('facts mapped to real moment ids are kept', () => {
  const dir = recorded()
  const r = check(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(result(dir).kept.sort(), ['c2', 'c3', 'c4', 'c6'])
})

test('a planned fact that never became a moment drops the candidate; evidence and outlier facts stay', () => {
  const dir = recorded()
  check(dir)
  const c1 = result(dir).dropped.find(d => d.id === 'c1')
  assert.deepEqual(c1.unmapped.map(u => u.ref), ['planned:the timer rings at 00:00'])
  assert.ok(result(dir).kept.includes('c3'), 'c3 rests on pitch evidence and an outlier row, both real')
  assert.ok(!result(dir).dropped.some(d => d.id === 'c5'), 'skipped families are neither kept nor dropped')
})

test('a candidate with a moment id that does not exist is dropped', () => {
  const dir = recorded()
  const doc = candidates(dir)
  doc.candidates.find(c => c.id === 'c2').facts[0].ref = 'moment:m-nope'
  saveCandidates(dir, doc)
  check(dir)
  assert.deepEqual(result(dir).dropped.find(d => d.id === 'c2').unmapped, [{ text: 'the finished timer rings', ref: 'moment:m-nope' }])
})

test('a dropped pick exits 1 and says which facts did not map', () => {
  const dir = recorded()
  assert.equal(hook(dir, 'pick', 'c1', '--words', 'the mystery one').status, 0)
  const r = check(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /c1/)
  assert.match(r.stderr, /the finished timer counts down and rings/)
  assert.ok(!/the spec is one page/.test(r.stderr), 'the evidence fact still holds')
  assert.equal(result(dir).pick, 'c1')
  assert.equal(result(dir).pickKept, false)
})

test('a kept pick exits 0', () => {
  const dir = recorded()
  hook(dir, 'pick', 'c2', '--words', 'the result one')
  assert.equal(check(dir).status, 0)
  assert.equal(result(dir).pickKept, true)
})

test('check.md never contains moment text', () => {
  const dir = recorded()
  check(dir)
  const md = readFileSync(join(dir, 'hook', 'check.md'), 'utf8')
  assert.ok(!md.includes('SECRET-TRANSCRIPT-LINE'))
  assert.match(md, /m-ring/)
  assert.ok(!readFileSync(join(dir, 'hook', 'check.json'), 'utf8').includes('SECRET-TRANSCRIPT-LINE'))
})

test('no moments file exits 1 and names /yt:moments', () => {
  const dir = sampleCopy()
  const r = check(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /\/yt:moments/)
  assert.equal(existsSync(join(dir, 'hook', 'check.json')), false)
})

test('a moments file without ids exits 1 and says what it needs', () => {
  const dir = recorded()
  writeFileSync(join(dir, 'moments', 'moments.json'), JSON.stringify([{ at: '00:01' }]))
  const r = check(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /id/)
})

test('score accepts moment refs once moments exist', () => {
  const dir = recorded()
  const r = hook(dir, 'score', '--fixture', 'fixtures/pitch.json')
  assert.equal(r.status, 0, r.stderr)
})

test('duplicate candidate ids are refused by score, pick and check', () => {
  const dir = recorded()
  const doc = candidates(dir)
  doc.candidates.push({ ...doc.candidates.find(c => c.id === 'c2'), family: 'mystery' })
  saveCandidates(dir, doc)
  for (const args of [['score', '--fixture', 'fixtures/pitch.json'], ['pick', 'c2', '--words', 'x'], ['check']]) {
    const r = hook(dir, ...args)
    assert.equal(r.status, 1, args[0])
    assert.match(r.stderr, /c2/, args[0])
    assert.match(r.stderr, /more than once/, args[0])
  }
  assert.equal(existsSync(join(dir, 'hook', 'check.json')), false)
})

test('a pick whose candidate was removed stops check before it writes', () => {
  const dir = recorded()
  hook(dir, 'pick', 'c2', '--words', 'the result one')
  const doc = candidates(dir)
  doc.candidates = doc.candidates.filter(c => c.id !== 'c2')
  saveCandidates(dir, doc)
  const r = check(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no longer matches/)
  assert.equal(existsSync(join(dir, 'hook', 'check.json')), false)
  assert.equal(existsSync(join(dir, 'hook', 'check.md')), false)
})

test('a pick whose sentence was rewritten after the owner picked stops check', () => {
  const dir = recorded()
  hook(dir, 'pick', 'c2', '--words', 'the result one')
  const doc = candidates(dir)
  doc.candidates.find(c => c.id === 'c2').sentence = 'A different sentence the owner never saw.'
  saveCandidates(dir, doc)
  const r = check(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no longer matches/)
})

test('an evidence or outlier ref that points at nothing drops the candidate after recording too', () => {
  const dir = recorded()
  const doc = candidates(dir)
  doc.candidates.find(c => c.id === 'c3').facts[1].ref = 'o:gone'
  doc.candidates.find(c => c.id === 'c4').facts[0].ref = 'evidence:nope'
  saveCandidates(dir, doc)
  check(dir)
  assert.deepEqual(result(dir).dropped.find(d => d.id === 'c3').unmapped.map(u => u.ref), ['o:gone'])
  assert.deepEqual(result(dir).dropped.find(d => d.id === 'c4').unmapped.map(u => u.ref), ['evidence:nope'])
})

test('check without a readable pitch exits 1 and writes nothing', () => {
  const dir = recorded()
  const r = hook(dir, 'check', '--fixture', 'fixtures/none.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /pitch/)
  assert.equal(existsSync(join(dir, 'hook', 'check.json')), false)
})
