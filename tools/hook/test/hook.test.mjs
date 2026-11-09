import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const tools = join(here, '..', '..')
const cli = join(tools, 'hook', 'hook.mjs')
const sample = join(tools, '..', 'sample')
const env = { ...process.env, YT_PROJECT: '' }

// A copy of the sample's inputs (no generated hook files) with the fixture outlier search already run.
function sampleCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-hook-'))
  cpSync(sample, dir, { recursive: true, filter: src => !/\/(moments|hook\/outliers|hook\/(candidates|bakeoff-brief|bakeoff|check)\.md|hook\/(pick|check)\.json)$|\/(moments|hook\/outliers)\//.test(src) })
  const r = spawnSync(process.execPath, [join(tools, 'outliers', 'outliers.mjs'), 'search', 'hook/outliers.config.json'], { cwd: dir, encoding: 'utf8', env })
  assert.equal(r.status, 0, r.stderr)
  return dir
}
const hook = (dir, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', env })
const score = dir => hook(dir, 'score', '--fixture', 'fixtures/pitch.json')
const candidates = dir => JSON.parse(readFileSync(join(dir, 'hook', 'candidates.json'), 'utf8'))
const saveCandidates = (dir, doc) => writeFileSync(join(dir, 'hook', 'candidates.json'), JSON.stringify(doc))

test('score on the sample writes candidates.md and bakeoff-brief.md', () => {
  const dir = sampleCopy()
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
  const md = readFileSync(join(dir, 'hook', 'candidates.md'), 'utf8')
  for (const f of ['mystery', 'result-show', 'how-to', 'warning', 'personal-stake']) assert.match(md, new RegExp(f), f)
  assert.match(md, /provisional/)
  assert.match(md, /only orders/)
  assert.match(md, /c4.*context/)
  assert.match(md, /skipped/)
  const brief = readFileSync(join(dir, 'hook', 'bakeoff-brief.md'), 'utf8')
  assert.match(brief, /hook sentence only/)
  assert.match(brief, /method question/)
  assert.ok(!/c5/.test(brief), 'skipped candidates stay out of the bakeoff')
})

test('a fact pointing at a missing outlier exits 1 and writes nothing', () => {
  const dir = sampleCopy()
  const doc = candidates(dir)
  doc.candidates[2].facts[1].ref = 'o:missing'
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /o:missing/)
  assert.equal(existsSync(join(dir, 'hook', 'candidates.md')), false)
  assert.equal(existsSync(join(dir, 'hook', 'bakeoff-brief.md')), false)
})

test('a missing family exits 1 and names it', () => {
  const dir = sampleCopy()
  const doc = candidates(dir)
  doc.candidates = doc.candidates.filter(c => c.family !== 'warning')
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /warning/)
})

test('a candidates file that breaks the schema exits 1 with the file and the pointer', () => {
  const dir = sampleCopy()
  const doc = candidates(dir)
  doc.candidates[0].titles = ['only one']
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /hook\/candidates\.json/)
})

test('no candidates file exits 1 and says the agent writes it first', () => {
  const dir = sampleCopy()
  const r = hook(join(dir), 'score', '--fixture', 'fixtures/pitch.json', '--candidates', 'hook/none.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /none\.json/)
})

test("pick records the owner's words and prints undo", () => {
  const dir = sampleCopy()
  const r = hook(dir, 'pick', 'c2', '--words', 'this one, it shows the result')
  assert.equal(r.status, 0, r.stderr)
  const pick = JSON.parse(readFileSync(join(dir, 'hook', 'pick.json'), 'utf8'))
  assert.equal(pick.id, 'c2')
  assert.equal(pick.family, 'result-show')
  assert.equal(pick.words, 'this one, it shows the result')
  assert.match(pick.sentence, /ringing/)
  assert.ok(!Number.isNaN(Date.parse(pick.at)))
  assert.match(r.stdout, /undo: yt hook pick --clear/)
})

test('pick without --words exits 2', () => {
  const dir = sampleCopy()
  assert.equal(hook(dir, 'pick', 'c2').status, 2)
  assert.equal(existsSync(join(dir, 'hook', 'pick.json')), false)
})

test('pick of an unknown or skipped id exits 1', () => {
  const dir = sampleCopy()
  assert.equal(hook(dir, 'pick', 'c99', '--words', 'x').status, 1)
  assert.equal(hook(dir, 'pick', 'c5', '--words', 'x').status, 1)
})

test('pick --clear removes pick.json', () => {
  const dir = sampleCopy()
  hook(dir, 'pick', 'c2', '--words', 'yes')
  const r = hook(dir, 'pick', '--clear')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(existsSync(join(dir, 'hook', 'pick.json')), false)
})

test('score outside a video folder exits 1 and says to run it in one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-novideo-'))
  const r = hook(dir, 'score')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video folder/)
})

test('no subcommand prints usage and exits 2', () => {
  const r = hook(sampleCopy())
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt hook/)
})
