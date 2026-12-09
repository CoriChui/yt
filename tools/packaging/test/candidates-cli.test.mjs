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
const rules = (dir, ...args) => spawnSync(process.execPath, [yt, 'rules', 'judgment', 'packaging', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })

/** The judge's scores for every option in the folder's candidates, then stamped by the tool. over(id) changes one entry. */
function judge(dir, over = () => ({}), best = [{ options: ['title-2', 'thumbnail-1'], score: 8, why: 'the ring answers the question' }]) {
  const d = JSON.parse(readFileSync(join(dir, 'packaging', 'candidates.json'), 'utf8'))
  const ids = [...d.titles.map((_, k) => `title-${k + 1}`), ...d.thumbnails.map((_, k) => `thumbnail-${k + 1}`)]
  const options = ids.map((id, k) => ({ id, score: 9 - (k % 5), verdict: 'keep', fails: [], notes: [], why: `reason for ${id}`, ...over(id) }))
  mkdirSync(join(dir, 'judge'), { recursive: true })
  writeFileSync(join(dir, 'judge', 'packaging.json'), JSON.stringify({ step: 'packaging', judge: { model: 'test-model', at: '2026-12-09T10:00:00.000Z' }, options, best }))
  const r = rules(dir, '--stamp')
  assert.match(r.stdout + r.stderr, /stamped judge\/packaging\.json/, r.stdout + r.stderr)
  return dir
}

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
  const dir = judge(withDoc(doc({ thumbnails: doc().thumbnails.map((t, i) => (i === 1 ? { ...t, moment: 'planned:both robots' } : t)) })))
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
  const r = run(judge(withDoc(d)), ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /pick: thumbnail 1, title 2 \("the second, with the ring", 2026-11-16\)/)
  assert.ok(r.stdout.indexOf('thumbnails:') < r.stdout.indexOf('titles:'), 'the thumbnails print first')
})

test('the thumbnail pick before any title prints and passes', () => {
  const d = doc({ titles: [], pick: { thumbnail: 1, words: 'the ring', date: '2026-12-09' } })
  d.thumbnails[1].moment = 'planned:both robots'
  const r = run(judge(withDoc(d), () => ({}), []), ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /titles: none yet; they are written after the thumbnail pick/)
  assert.match(r.stdout, /pick: thumbnail 1, title not yet \("the ring", 2026-12-09\)/)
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
  const r = run(judge(withDoc(doc())), '--after', ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout + r.stderr, /\/yt:moments/)
})

test('--after marks a planned title stale and keeps it in the file', () => {
  const d = doc(); d.titles[2].facts = ['planned:the race']
  const dir = judge(withDoc(d))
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

const PASSING = () => doc({ thumbnails: doc().thumbnails.map((t, i) => (i === 1 ? { ...t, moment: 'planned:both robots' } : t)) })

test('an unjudged set is a problem that names the judge, and prints [not judged] next to each option', () => {
  const r = run(withDoc(PASSING()), ...FIXTURE)
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stdout, /the packaging options are not judged: the yt:judge agent/)
  assert.match(r.stdout, /1\. I gave an agent one page and walked away {2}\[not judged\]/)
})

test('scores, reasons, notes and the best pairs are printed next to the candidates', () => {
  const dir = judge(withDoc(PASSING()), (id) => (id === 'title-4' ? { score: 6.5, notes: [{ id: 'TI51', why: 'no time span' }] } : {}))
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /1\. I gave an agent one page and walked away {2}\[9\/10\]/)
  assert.match(r.stdout, /4\. Why does the kettle sing at noon {2}\[6\.5\/10, notes: TI51\]/)
  assert.match(r.stdout, /note TI51: no time span/)
  assert.match(r.stdout, /reason for thumbnail-3/)
  assert.match(r.stdout, /best: title-2 \+ thumbnail-1 {2}\[8\/10\]/)
  assert.match(r.stdout, /judged by test-model at 2026-12-09T10:00:00.000Z: fresh/)
})

test('a candidate changed after judging makes the judgment stale and names it', () => {
  const dir = judge(withDoc(PASSING()))
  const d = PASSING(); d.titles[6].text = 'The cheat nobody saw coming at all'
  writeFileSync(join(dir, 'packaging', 'candidates.json'), JSON.stringify(d))
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /the packaging options changed after judging \(changed: title-7\)/)
  assert.match(r.stdout, /7\. The cheat nobody saw coming at all {2}\[8\/10, changed since judged\]/)
})

test('re-pointing a planned ref after recording makes the judgment stale too', () => {
  const dir = judge(withDoc(PASSING()))
  const d = PASSING(); d.thumbnails[0].moment = 'moment:m-ring'
  writeFileSync(join(dir, 'packaging', 'candidates.json'), JSON.stringify(d))
  assert.match(run(dir, ...FIXTURE).stdout, /changed: thumbnail-1/)
})

test('writing the pick does not make the judgment stale', () => {
  const dir = judge(withDoc(PASSING()))
  writeFileSync(join(dir, 'packaging', 'candidates.json'), JSON.stringify({ ...PASSING(), pick: { title: 2, thumbnail: 1, words: 'that one', date: '2026-12-09' } }))
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 0, r.stdout)
})

test('a pick on an unjudged set is refused', () => {
  const r = run(withDoc({ ...PASSING(), pick: { title: 2, thumbnail: 1, words: 'that one', date: '2026-12-09' } }), ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /pick: the pick stands on options that are not judged/)
})

test('a pick of a dropped option is refused; a kept option that fails a YouTuber rule is a problem', () => {
  const failing = (id) => (id === 'title-2' ? { score: 2, verdict: 'dropped', fails: [{ id: 'TI2', why: 'nothing rings on camera' }] } : {})
  const dir = judge(withDoc({ ...PASSING(), pick: { title: 2, thumbnail: 1, words: 'that one', date: '2026-12-09' } }), failing)
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /pick: title-2 was dropped by the judge \(TI2\)/)
  assert.match(r.stdout, /2\. The timer rang and nobody pressed anything {2}\[2\/10, dropped: TI2\]/)
  const kept = judge(withDoc(PASSING()), (id) => (id === 'title-3' ? { fails: [{ id: 'TI2', why: 'x' }] } : {}))
  assert.match(run(kept, ...FIXTURE).stdout, /title-3 fails a YouTuber rule \(TI2\) and is not dropped/)
})

test('a pick made before the judgment is a warning that says to show the scores', () => {
  const dir = judge(withDoc({ ...PASSING(), pick: { title: 2, thumbnail: 1, words: 'that one', date: '2026-12-01' } }))
  const r = run(dir, ...FIXTURE)
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /warning: the pick \(2026-12-01\) was made before the judge scored the set/)
})

test('--stamp refuses a judgment that misses an option or scores one that is not there', () => {
  const dir = withDoc(PASSING())
  mkdirSync(join(dir, 'judge'), { recursive: true })
  writeFileSync(join(dir, 'judge', 'packaging.json'), JSON.stringify({ step: 'packaging', judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options: [{ id: 'title-99', score: 5, verdict: 'keep', fails: [], notes: [], why: 'x' }] }))
  const r = rules(dir, '--stamp')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /title-1 has no score/)
  assert.match(r.stderr, /scores title-99, which is not an option/)
})

test('an unstamped judgment is stale and says to stamp it', () => {
  const dir = withDoc(PASSING())
  judge(dir)
  const j = JSON.parse(readFileSync(join(dir, 'judge', 'packaging.json'), 'utf8'))
  delete j.stamp
  writeFileSync(join(dir, 'judge', 'packaging.json'), JSON.stringify(j))
  assert.match(run(dir, ...FIXTURE).stdout, /not stamped: yt rules judgment packaging --stamp/)
})

test('a thumbnail with a sketch: a missing glance is a problem; after yt packaging glance and the judge it prints the first-glance answer', () => {
  const d = doc({ thumbnails: doc().thumbnails.map((t, i) => (i === 0 ? { ...t, sketch: 'packaging/sketches/ring.png' } : i === 1 ? { ...t, moment: 'planned:both robots' } : t)) })
  const dir = withDoc(d)
  mkdirSync(join(dir, 'packaging', 'sketches'), { recursive: true })
  copyFileSync(join(here, 'fixtures', 'glance', 'sketch.png'), join(dir, 'packaging', 'sketches', 'ring.png'))
  let r = run(dir, ...FIXTURE)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /problem: no packaging\/glance.json for the thumbnail images \(thumbnail-1\): run yt packaging glance/)
  const g = spawnSync(process.execPath, [yt, 'packaging', 'glance'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(g.status, 0, g.stdout + g.stderr)
  judge(dir, (id) => (id === 'thumbnail-1' ? { glance: { seen: 'a test card', feeling: 'what is this', verdict: 'pass' } } : {}))
  r = run(dir, ...FIXTURE)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /first glance: a test card; what is this \(pass\)/)
})
