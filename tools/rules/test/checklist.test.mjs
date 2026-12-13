// Checklists: dedupe, the three groups, batches under the cap, missing concepts and format notes.
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadBank, RULES_DIR } from '../lib/bank.mjs'
import { checklist } from '../lib/checklist.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const bank = loadBank(FIX)

test('script checklist scores funny picture observations in Our data, even with a picked style', () => {
  const real = loadBank(RULES_DIR)
  assert.deepEqual(real.problems, [])
  const r = checklist(real, 'script', { format: 'build', voiceStyle: 'agent-devlog', cap: Infinity })
  assert.equal(r.studyLines.filter((l) => l.startsWith('VS57 ')).length, 1)
  assert.ok(!r.strictLines.some((l) => l.startsWith('VS57 ')))
  assert.match(r.studyLines.find((l) => l.startsWith('VS57 ')), /funny observations.*13 outliers.*2.4.*1.9.*0.56.*1.2/)
  assert.match(real.principles.get('VS57').detail, /Owner, 2026-12-13:.*funny observation/)
  assert.match(real.principles.get('VS57').rule, /above a dry technical explanation/)
  for (const format of ['commentary', 'character']) assert.ok(!checklist(real, 'script', { format }).lines.some((l) => l.startsWith('VS57 ')))
})

const make = (id, concept, speaker, evidence, extra = {}) => ({
  id, concept, rule: `Rule ${id}.`, short: `Short ${id} ${'word '.repeat(10)}`.trim(), detail: 'd', evidence, status: 'active',
  sources: [{ video: 'v1', speaker, at: '0:01' }], formats: {}, related: [], ...extra,
})
const fake = (principles, steps) => ({
  principles: new Map(principles.map((p) => [p.id, p])),
  concepts: [...new Set(principles.map((p) => p.concept))],
  sources: bank.sources,
  steps,
  aliases: {},
})

test('checklist lists each shared id once', () => {
  const b = fake([make('AA1', 'a', 'Toppy', 'B', { related: ['BB1'] }), make('BB1', 'b', 'Toppy', 'B', { related: ['AA1'] })], { steps: { s: ['a', 'b', 'a'] } })
  const r = checklist(b, 's')
  assert.equal(r.lines.length, 2)
  assert.equal(r.text.split('\n').filter((l) => l.startsWith('AA1 ')).length, 1)
})

test('checklist line is id, short, grade and tier', () => {
  const r = checklist(bank, 'hook')
  assert.ok(r.lines.includes('HK1 Short HK1. (grade C, top)'), r.text)
  assert.ok(r.lines.includes('TH1 Short TH1. (grade C, staff)'), r.text)
  assert.ok(!r.text.includes('HK3'), 'contradicted is never printed')
  assert.ok(r.text.includes('HK7 '), 'voice-style stays on a step that is not script')
})

test('checklist keeps every line and splits the text into batches under the cap', () => {
  const list = Array.from({ length: 80 }, (_, i) => make(`AA${i + 1}`, 'a', 'Toppy', 'B'))
  const b = fake(list, { cap: 6000, steps: { s: ['a'] } })
  const r = checklist(b, 's')
  assert.equal(r.lines.length, 80, 'no line is lost to the cap')
  assert.ok(r.batches > 1, String(r.batches))
  const seen = []
  for (let k = 1; k <= r.batches; k++) {
    const part = checklist(b, 's', { batch: k })
    assert.ok(part.text.length <= 6000, `batch ${k}: ${part.text.length}`)
    assert.equal(part.text.split('\n')[1], 'YouTuber rules (strict: fix a fail, or the owner waives it):', 'each batch names its group')
    const last = part.text.split('\n').at(-1)
    assert.match(last, new RegExp(`^batch ${k} of ${r.batches}: every line in every batch needs an entry in rules/s.json; ${k < r.batches ? `next: yt rules checklist s --batch ${k + 1}` : 'this is the last batch'}$`))
    seen.push(...part.text.split('\n').filter((l) => l.startsWith('AA')).map((l) => l.split(' ')[0]))
  }
  assert.deepEqual(seen, r.lines.map((l) => l.split(' ')[0]), 'the batches together hold every line once, in order')
  assert.throws(() => checklist(b, 's', { batch: r.batches + 1 }), /no batch/)
  const all = checklist(b, 's', { cap: Infinity })
  assert.equal(all.batches, 1)
  assert.equal(all.text.split('\n').filter((l) => l.startsWith('AA')).length, 80)
})

test('checklist puts the strongest first and the weak YouTuber rules in the notes group', () => {
  const list = [
    make('AA1', 'a', 'Randy', 'C', { ourData: { verdict: 'supported', note: 'n', source: 's', date: '2026-12-01' } }),
    make('AA2', 'a', 'Staffer', 'A'),
    make('AA3', 'a', 'Toppy', 'B'),
    make('AA4', 'a', 'Randy', 'C'),
    make('AA5', 'a', 'Nobody', 'D'),
  ]
  const r = checklist(fake(list, { steps: { s: ['a'] } }), 's')
  assert.deepEqual(r.strictLines.map((l) => l.split(' ')[0]), ['AA2', 'AA3', 'AA1'])
  assert.deepEqual(r.noteLines.map((l) => l.split(' ')[0]), ['AA4', 'AA5'])
  assert.deepEqual(r.lines.map((l) => l.split(' ')[0]), ['AA2', 'AA3', 'AA1', 'AA4', 'AA5'])
  const text = r.text.split('\n')
  const at = text.indexOf('YouTuber notes (weaker tier or grade: judged, a fail is a note):')
  assert.ok(at > 0, r.text)
  assert.deepEqual(text.slice(at + 1).map((l) => l.split(' ')[0]), ['AA4', 'AA5'])
})

test('inactive rules stay off every group', () => {
  const list = ['rejected', 'testing', 'merged'].map((status, i) => make(`AA${i + 1}`, 'a', 'Randy', 'C', { status }))
  const r = checklist(fake([...list, make('AA9', 'a', 'Randy', 'C')], { steps: { s: ['a'] } }), 's')
  assert.deepEqual(r.lines.map((l) => l.split(' ')[0]), ['AA9'])
})

test('checklist names a missing concept and still prints the rest', () => {
  const r = checklist(bank, 'later')
  assert.deepEqual(r.missing, ['no-such-concept'])
  assert.ok(r.lines.length > 0)
  assert.match(r.text, /no bank file yet: no-such-concept/)
})

test('checklist notes an unknown format and uses no filter', () => {
  const r = checklist(bank, 'hook', { format: 'docu' })
  assert.match(r.notes[0], /unknown format "docu"/)
  assert.ok(r.text.includes('HK6 '), 'HK6 has build fit no, kept when no filter applies')
  const build = checklist(bank, 'hook', { format: 'build' })
  assert.deepEqual(build.notes, [])
  assert.ok(!build.text.includes('HK6 '))
})

test('checklist leaves voice-style principles out of the script step only', () => {
  const list = [make('AA1', 'a', 'Toppy', 'B', { owner: 'voice-style' })]
  const b = fake(list, { steps: { script: ['a'], build: ['a'] } })
  assert.equal(checklist(b, 'script', { voiceStyle: 'x' }).lines.length, 0)
  assert.equal(checklist(b, 'script', {}).lines.length, 1)
  assert.equal(checklist(b, 'build', { voiceStyle: 'x' }).lines.length, 1)
})

test('checklist on an unknown step throws with the known steps', () => {
  assert.throws(() => checklist(bank, 'nope'), /unknown step "nope".*hook/)
})

test('the first line says how many lines, for which format, and the count per group', () => {
  const list = Array.from({ length: 80 }, (_, i) => make(`AA${i + 1}`, 'a', 'Toppy', 'B'))
  const r = checklist(fake(list, { steps: { s: ['a'] } }), 's')
  assert.equal(r.text.split('\n')[0], `s: 80 lines for all formats (80 strict, 0 notes, 0 our data), batch 1 of ${r.batches}`)
  const f = checklist(fake([make('AA1', 'a', 'Toppy', 'B')], { steps: { s: ['a'] } }), 's', { format: 'build' })
  assert.equal(f.text.split('\n')[0], 's: 1 lines for build (1 strict, 0 notes, 0 our data)')
})

const adapt = (how) => ({ build: { fit: 'adapt', how }, commentary: { fit: 'yes' }, character: { fit: 'no' } })

test('a known format adds the how of an adapt fit, cut to 14 words', () => {
  const how = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.'
  const b = fake([make('AA1', 'a', 'Toppy', 'B', { formats: adapt(how) })], { steps: { s: ['a'] } })
  const build = checklist(b, 's', { format: 'build' }).lines[0]
  assert.ok(build.endsWith(' (build: one two three four five six seven eight nine ten eleven twelve thirteen fourteen)'), build)
  assert.ok(!checklist(b, 's', { format: 'commentary' }).lines[0].includes('commentary:'))
  assert.ok(!checklist(b, 's').lines[0].includes('build:'))
})

test('the added how counts against the cap of a batch', () => {
  const how = 'word '.repeat(14).trim()
  const list = Array.from({ length: 80 }, (_, i) => make(`AA${i + 1}`, 'a', 'Toppy', 'B', { formats: adapt(how) }))
  const b = fake(list, { steps: { s: ['a'] } })
  const plain = checklist(b, 's')
  const withHow = checklist(b, 's', { format: 'build' })
  assert.ok(withHow.text.length <= 6000, String(withHow.text.length))
  assert.ok(withHow.batches > plain.batches, `${withHow.batches} vs ${plain.batches}`)
  assert.equal(withHow.lines.length, 80)
})

test('checklist splits YouTuber rules from our data and never cuts a line', () => {
  const list = [
    make('AA1', 'a', 'Staffer', 'A'),
    make('AA2', 'a', 'Toppy', 'B'),
    make('AA3', 'a', 'Nobody', 'D', { origin: 'study', stat: 'build 1.9x, p 0.013', sources: [], ourData: { verdict: 'untested', note: 'n', source: 's', date: '2026-12-09' } }),
  ]
  const r = checklist(fake(list, { steps: { s: ['a'] } }), 's')
  const text = r.text.split('\n')
  assert.ok(text[1].startsWith('YouTuber rules (strict'), r.text)
  const at = text.findIndex((l) => l.startsWith('Our data ('))
  assert.ok(at > 2, r.text)
  assert.equal(text[at + 1], 'AA3 Short AA3 word word word word word word word word word word (our data: build 1.9x, p 0.013)')
  assert.deepEqual(r.studyLines.map((l) => l.split(' ')[0]), ['AA3'])
  assert.deepEqual(r.lines.map((l) => l.split(' ')[0]), ['AA1', 'AA2', 'AA3'])
  const tight = checklist(fake(list, { steps: { s: ['a'] } }), 's', { cap: 400 })
  assert.ok(tight.batches > 1, tight.text)
  assert.deepEqual(tight.lines.map((l) => l.split(' ')[0]), ['AA1', 'AA2', 'AA3'], 'a small cap makes more batches, never fewer lines')
})

test('an owner rule is always in the strict group, even with no source and grade D', () => {
  const p = make('AA1', 'a', 'Nobody', 'D', { origin: 'owner', ownerWords: '2026-12-11: "words"', sources: [] })
  const r = checklist(fake([p], { steps: { s: ['a'] } }), 's')
  assert.deepEqual(r.strictLines, ['AA1 Short AA1 word word word word word word word word word word (owner rule)'])
  assert.equal(r.noteLines.length, 0)
  assert.equal(r.studyLines.length, 0)
})

test('a study rule reaches the checklist with no creator source, but not for a format it does not fit', () => {
  const p = make('AA1', 'a', 'Nobody', 'D', { origin: 'study', stat: 's', sources: [], formats: { character: { fit: 'no' } }, ourData: { verdict: 'untested', note: 'n', source: 's', date: '2026-12-09' } })
  const b = fake([p], { steps: { s: ['a'] } })
  assert.equal(checklist(b, 's', { format: 'build' }).studyLines.length, 1)
  assert.equal(checklist(b, 's', { format: 'character' }).studyLines.length, 0)
})
