import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { candidates, hook, sampleCopy, saveCandidates } from './helpers.mjs'

const score = dir => hook(dir, 'score', '--fixture', 'fixtures/pitch.json')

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

test('every pick and clear is kept in picks.jsonl, and a replaced pick is named', () => {
  const dir = sampleCopy()
  hook(dir, 'pick', 'c2', '--words', 'first call')
  const r = hook(dir, 'pick', 'c1', '--words', 'changed my mind')
  assert.match(r.stdout, /replaces c2/)
  assert.match(r.stdout, /first call/)
  hook(dir, 'pick', '--clear')
  const log = readFileSync(join(dir, 'hook', 'picks.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.deepEqual(log.map(e => e.id ?? 'clear'), ['c2', 'c1', 'clear'])
  assert.equal(log[0].words, 'first call')
  assert.equal(log[1].words, 'changed my mind')
})

test('a malformed outliers.json or outlier-tags.json names the file and the problem, exit 1, no stack trace', async () => {
  const { writeFileSync } = await import('node:fs')
  const bad = [
    ['hook/outliers/outliers.json', '{"id": "x"}', /outliers\.json.*must be a list/],
    ['hook/outliers/outliers.json', '[1, 2]', /outliers\.json.*each .*an object with an id/],
    ['hook/outlier-tags.json', '{"x": 1}', /outlier-tags\.json.*must be a list/],
    ['hook/outlier-tags.json', '[null]', /outlier-tags\.json.*each .*an object with an id/],
    ['hook/outlier-tags.json', '[{"id": ', /outlier-tags\.json.*not valid JSON/],
  ]
  for (const [file, text, want] of bad) {
    const dir = sampleCopy()
    writeFileSync(join(dir, file), text)
    for (const step of [['score', '--fixture', 'fixtures/pitch.json']]) {
      const r = hook(dir, ...step)
      assert.equal(r.status, 1, `${file} ${text}`)
      assert.match(r.stderr, want, `${file} ${text}`)
      assert.doesNotMatch(r.stderr, /    at /, `${file} ${text}`)
    }
  }
})

test('yt hook families prints the channel table one family a line, and nothing for an empty table', () => {
  const dir = sampleCopy()
  const r = hook(dir, 'families')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n'), ['mystery', 'result-show', 'how-to', 'warning', 'personal-stake'])
  const vj = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...vj, channel: 'story' }))
  const s = hook(dir, 'families')
  assert.equal(s.status, 0, s.stderr)
  assert.equal(s.stdout.trim(), '')
})

// The channel's speech format: Agent Devlog warns about a hook that opens wrong; it still scores and writes.
test('score warns about a hook with a greeting, still exits 0 and writes the output', () => {
  const dir = sampleCopy()
  const doc = candidates(dir)
  doc.candidates[1].sentence = 'Hey guys, this timer was built by an agent from one page, and here it is ringing.'
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /warning/i)
  assert.match(r.stderr, /c2/)
  assert.match(r.stderr, /greeting/)
  assert.equal(existsSync(join(dir, 'hook', 'candidates.md')), true)
})

test('score warns about each opening fault by name and exits 0', () => {
  const faults = {
    greeting: 'Hello everyone, an agent built a timer from one page, and here it is ringing.',
    subscribe: 'Like and subscribe, an agent built a timer from one page, and here it is ringing.',
    'in-this-video': 'In this video an agent builds a timer from one page, and here it is ringing.',
    sponsor: 'Thanks to our sponsor, an agent built a timer from one page, and here it is ringing.',
    'long-opening': Array.from({ length: 200 }, () => 'timer').join(' ') + '.',
  }
  for (const [id, sentence] of Object.entries(faults)) {
    const dir = sampleCopy()
    const doc = candidates(dir)
    doc.candidates[1].sentence = sentence
    saveCandidates(dir, doc)
    const r = score(dir)
    assert.equal(r.status, 0, `${id}: ${r.stderr}`)
    assert.match(r.stderr, new RegExp(id), id)
    assert.equal(existsSync(join(dir, 'hook', 'candidates.md')), true, id)
  }
})

test("the owner's spoken sample as a hook sentence gives no speech warning", () => {
  const dir = sampleCopy()
  const doc = candidates(dir)
  doc.candidates[1].sentence = "Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice and it's crazy how AI can handle all this so let's see when it gets stuck."
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stderr, /warning/i)
})

test('a method question scored as context is not refused for its question', () => {
  const dir = sampleCopy()
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.match(readFileSync(join(dir, 'hook', 'candidates.md'), 'utf8'), /c4/)
})

test('the story channel is not held to the speech format', () => {
  const dir = sampleCopy()
  const vj = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...vj, channel: 'story' }))
  const doc = candidates(dir)
  doc.candidates[1].sentence = 'Hey guys, in this video, bro.'
  saveCandidates(dir, doc)
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
})

// Free take: the opening as it was really said (the trimmed transcript) goes through the same speech checks, as a warning.
test('free take: a greeting in the trimmed spoken opening is a warning, and exit stays 0', async () => {
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { mkdirSync } = await import('node:fs')
  const dir = sampleCopy()
  const vj = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...vj, voice: { mode: 'free' } }))
  const { config } = loadConfig(dir)
  mkdirSync(join(config.paths.output, 'audio'), { recursive: true })
  writeFileSync(join(config.paths.output, 'audio', 'voice-free.map.json'), JSON.stringify({ version: 1, mode: 'free', phrases: [{ n: 1, text: 'Hey guys welcome back, today I built a city.', voiceStart: 0.5, voiceEnd: 4, pictureStart: 0.5, pictureEnd: 4 }] }))
  const r = score(dir)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /spoken opening \(free take, trimmed\): greeting/)
})

test('pick on an unjudged set warns; a candidate the judge dropped is refused', () => {
  const dir = sampleCopy()
  const warned = hook(dir, 'pick', 'c2', '--words', 'this one')
  assert.equal(warned.status, 0, warned.stderr)
  assert.match(warned.stdout, /warning: the pick stands on options that are not judged/)
  const ids = candidates(dir).candidates.filter((c) => !c.skipped).map((c) => c.id)
  const options = ids.map((id) => ({ id, score: id === 'c2' ? 1 : 7, verdict: id === 'c2' ? 'dropped' : 'keep', fails: id === 'c2' ? [{ id: 'HK2', why: 'w' }] : [], notes: [], why: 'w' }))
  mkdirSync(join(dir, 'judge'), { recursive: true })
  writeFileSync(join(dir, 'judge', 'hook.json'), JSON.stringify({ step: 'hook', judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options }))
  const r = hook(dir, 'pick', 'c2', '--words', 'this one')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /c2 was dropped by the judge \(HK2\)/)
})
