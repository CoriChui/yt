// yt packaging check shorts/<name>/cut.json: a Short is checked from its own packaging.json. No thumbnail, no chapters,
// no export record; the text rules, the hashtags and the synthetic answer are held.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { DOC, shortFolder } from './short-folder.mjs'

test('a clean Short passes and prints its description', () => {
  const f = shortFolder()
  const r = f.run('check', 'shorts/town/cut.json')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /yt packaging check: shorts\/town\/packaging\.json/)
  assert.match(r.stdout, /passed/)
  assert.doesNotMatch(r.stdout, /thumbnail|chapters|export/)
})

test('inside the Short folder with no argument it checks the Short', () => {
  const f = shortFolder()
  const r = f.runIn('check')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /shorts\/town\/packaging\.json/)
})

test('it names each problem and exits 1', () => {
  const f = shortFolder({ doc: { ...DOC, title: 'Meet Wonderland', intro: ['It built it — fast.'], hashtags: ['#AI'] } })
  const r = f.run('check', 'shorts/town/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /title: a private word \(wonderland\)/)
  assert.match(r.stdout, /intro line 1: an em-dash/)
  assert.match(r.stdout, /hashtags: 1; want 3 to 6/)
})

test('a cut that marks a synthetic beat warns, and fails on "no"', () => {
  const f = shortFolder({ synthetic: "a line in the owner's cloned voice" })
  const r = f.run('check', 'shorts/town/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /packaging\.json: synthetic\.answer is "no", but the cut marks realistic AI media/)
  assert.match(r.stdout, /warning: tick 'Altered or synthetic content'/)
  const yes = shortFolder({ synthetic: "a line in the owner's cloned voice", doc: { ...DOC, synthetic: { answer: 'yes', why: 'cloned voice' } } })
  const r2 = yes.run('check', 'shorts/town/cut.json')
  assert.equal(r2.status, 0, r2.stdout)
  assert.match(r2.stdout, /warning: tick 'Altered or synthetic content'/)
})

test('no packaging.json says where to write it', () => {
  const f = shortFolder({ doc: null })
  const r = f.run('check', 'shorts/town/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr + r.stdout, /no shorts\/town\/packaging\.json/)
})

test('the check writes nothing', () => {
  const f = shortFolder()
  const before = readFileSync(join(f.sdir, 'packaging.json'), 'utf8')
  f.run('check', 'shorts/town/cut.json')
  assert.equal(readFileSync(join(f.sdir, 'packaging.json'), 'utf8'), before)
})
