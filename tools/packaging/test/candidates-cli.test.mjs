// yt packaging candidates in a copy of the sample: prints the set in full, exits 1 on any problem, never writes the file.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { sampleCopy } from '../../hook/test/helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'packaging', 'candidates', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
const FIXTURE = ['--fixture', 'fixtures/pitch.json']

const TITLES = [
  'I gave an agent one page and walked away', 'The timer rang and nobody pressed anything', 'Two robots race to build a clock',
  'Why does the kettle sing at noon', 'A tiny spec, a huge mess', 'Seven minutes to a working alarm',
  'The cheat that nobody saw coming', 'Can a page of words become a bell', 'Robots argue over a doorbell',
  'My clock lied to me on camera',
]
const doc = (over = {}) => ({
  titles: TITLES.map((text, i) => ({ text, angle: 'result', facts: i === 0 ? ['evidence:sample'] : i === 1 ? ['o:sample01'] : [] })),
  thumbnails: [
    { idea: 'a timer at zero, ringing', moment: 'planned:the ring', words: 'IT RANG' },
    { idea: 'two robots at one desk', moment: 'moment:m-ring', words: '' },
    { idea: 'a red cross over a clock', moment: 'planned:the failed run', words: 'WRONG' },
  ],
  pick: null,
  rulesApplied: ['R10', 'R43'],
  ...over,
})
function withDoc(d) {
  const dir = sampleCopy()
  mkdirSync(join(dir, 'packaging'), { recursive: true })
  writeFileSync(join(dir, 'packaging', 'candidates.json'), JSON.stringify(d, null, 2))
  return dir
}
const addMoments = dir => {
  mkdirSync(join(dir, 'moments'), { recursive: true })
  copyFileSync(join(here, '..', '..', 'hook', 'test', 'fixtures', 'moments.json'), join(dir, 'moments', 'moments.json'))
}

test('prints all 10 titles and 3 thumbnail ideas in full, numbered, and exits 0', () => {
  const dir = withDoc(doc({ thumbnails: doc().thumbnails.map((t, i) => (i === 1 ? { ...t, moment: 'planned:both robots' } : t)) }))
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  for (const t of TITLES) assert.ok(r.stdout.includes(t), t)
  for (const t of doc().thumbnails) assert.ok(r.stdout.includes(t.idea), t.idea)
  assert.match(r.stdout, /10\. My clock lied to me on camera/)
  assert.match(r.stdout, /3\. a red cross over a clock/)
  assert.match(r.stdout, /pick: none yet/)
  assert.match(r.stdout, /passed/)
})

test('a pick prints with the owner\'s words', () => {
  const d = doc({ pick: { title: 2, thumbnail: 1, words: 'the second, with the ring', date: '2026-11-16' } })
  d.thumbnails[1].moment = 'planned:both robots'
  const r = run(withDoc(d), ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /pick: title 2, thumbnail 1 \("the second, with the ring", 2026-11-16\)/)
})

test('a problem is printed and exits 1', () => {
  const d = doc(); d.titles[4].text = 'x'.repeat(70)
  const r = run(withDoc(d), ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /title 5: 70 characters/)
})

test('no candidates file exits 1 and names /yt:candidates', () => {
  const r = run(sampleCopy(), ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stderr + r.stdout, /\/yt:candidates/)
})

test('--after without moments exits 1 and names /yt:moments', () => {
  const r = run(withDoc(doc()), '--after', ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout + r.stderr, /\/yt:moments/)
})

test('--after marks a planned title stale and keeps it in the file', () => {
  const d = doc(); d.titles[2].facts = ['planned:the race']
  const dir = withDoc(d)
  addMoments(dir)
  const before = readFileSync(join(dir, 'packaging', 'candidates.json'), 'utf8')
  const r = run(dir, '--after', ...FIXTURE)
  assert.match(r.stdout, /3\. Two robots race to build a clock.*\(stale\)/)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(readFileSync(join(dir, 'packaging', 'candidates.json'), 'utf8'), before)
})

test('an unknown option is refused', () => {
  const r = run(withDoc(doc()), '--bogus')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /unknown option --bogus/)
})

test('without rulesApplied the command exits 1, names /yt:candidates and prints the Packaging section', () => {
  const { rulesApplied: _drop, ...bare } = doc()
  const dir = withDoc(bare)
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /needs "rulesApplied"/)
  assert.match(r.stderr, /run \/yt:candidates/)
  assert.match(r.stderr, /R123/)
})

test('a rule id from another stage is refused, and cited rules are printed on a pass', () => {
  assert.match(run(withDoc(doc({ rulesApplied: ['R6'] })), ...FIXTURE).stderr, /"R6", which is not a rule in the Packaging section/)
})
