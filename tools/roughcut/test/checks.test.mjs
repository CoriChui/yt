import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { changesFrom, coverage, decisionsFrom, unknownChangeCards, unreadDecisionLines } from '../lib/coverage.mjs'
import { honesty } from '../lib/honesty.mjs'
import { linePicture } from '../lib/picture.mjs'
import { analyzeStory } from '../lib/story.mjs'

const { config } = loadConfig(null)
const scratchpad = `# Scratchpad

## Log

| time | rec offset | what | fix | edit note |
|---|---|---|---|---|

## Decisions

One line per owner-approved decision: \`- D1 (YYYY-MM-DD HH:MM): what was decided\`. The coverage check maps each one to a beat or to an explicit cut.

- D1 (2026-11-09 10:00): open on the timer ringing
- D2 (2026-11-09 10:05): show the first correction
- D3 (2026-11-09 10:10): skip the install step

## Open items
- D9 (2026-11-09 11:00): not a decision, it is under another heading
`
const beat = over => ({ label: 'b', src: 'A', in: 0, dur: 2, evidence: 'footage', ...over })
const cut = beats => ({ media: { A: '/m/a.mp4', T: '/m/card.mp4' }, beats })

test('decisions are read from the Decisions section only', () => {
  assert.deepEqual(decisionsFrom(scratchpad).map(d => d.id), ['D1', 'D2', 'D3'])
  assert.equal(decisionsFrom(scratchpad)[0].text, 'open on the timer ringing')
  assert.deepEqual(decisionsFrom('# no decisions here'), [])
})

test('a list line in the Decisions section that is not read as a decision is named with its line number', () => {
  const pad = ['# Pad', '## Decisions', 'One line per decision.', '', '- D1 (2026-11-09 10:00): kept', '- D2: no date', '* D3 (2026-11-09): star bullet', '1. D4 (2026-11-09): numbered', '- **D5** (2026-11-09): bold id', '## Open items', '- D9: not in the section'].join('\n')
  assert.deepEqual(decisionsFrom(pad).map(d => d.id), ['D1'])
  assert.deepEqual(unreadDecisionLines(pad), [
    { line: 6, text: '- D2: no date' },
    { line: 7, text: '* D3 (2026-11-09): star bullet' },
    { line: 8, text: '1. D4 (2026-11-09): numbered' },
    { line: 9, text: '- **D5** (2026-11-09): bold id' },
  ])
  assert.deepEqual(unreadDecisionLines(scratchpad), [])
})

test('a plain dated note in the Decisions section is skipped, not named as an unread decision', () => {
  const pad = ['## Decisions', '- D1 (2026-11-09 10:00): kept', '- 2026-11-23 21:10 Glitch: the shot froze, re-rendered', '* note: D1 was revisited'].join('\n')
  assert.deepEqual(unreadDecisionLines(pad), [])
  assert.deepEqual(decisionsFrom(pad).map(d => d.id), ['D1'])
  const bad = pad + '\n- D2: no date'
  assert.deepEqual(unreadDecisionLines(bad), [{ line: 5, text: '- D2: no date' }])
})

test('coverage: a decision maps to a beat or an explicit cut', () => {
  const c = { ...cut([beat({ label: 'Ring', decisions: ['D1'] }), beat({ label: 'Fix', decisions: ['D2', 'D7'] })]), cuts: [{ decision: 'D3', why: 'the install is dull' }] }
  const r = coverage(decisionsFrom(scratchpad), c)
  assert.deepEqual(r.uncovered, [])
  assert.deepEqual(r.unknown, [{ id: 'D7', beat: 2 }])
  const none = coverage(decisionsFrom(scratchpad), cut([beat({ decisions: ['D1'] })]))
  assert.deepEqual(none.uncovered.map(d => d.id), ['D2', 'D3'])
})

test('the cut schema takes decisions, evidence and explicit cuts', () => {
  const c = { ...cut([beat({ decisions: ['D1'] })]), cuts: [{ decision: 'D3', why: 'dull' }] }
  assert.deepEqual(validate('cut', c), [])
  assert.notDeepEqual(validate('cut', { ...c, cuts: [{ decision: 'D3' }] }), [], 'an explicit cut needs its reason')
  assert.notDeepEqual(validate('cut', cut([beat({ evidence: 'vibes' })])), [])
})

test('honesty: every beat that is not a placeholder says what it shows', () => {
  const r = honesty(cut([beat({ evidence: undefined, label: 'Bare' }), { label: 'Slate', placeholder: 3 }]), { config })
  assert.equal(r.length, 1)
  assert.match(r[0], /^beat 1 "Bare" at 0:00\.0 \(source A 0:00\): /)
  assert.match(r[0], /evidence/)
})

test('honesty: an illustration says so in its heading or its voice line', () => {
  const ill = beat({ label: 'Bytes', src: 'T', type: 'graphic', evidence: 'illustration' })
  const shots = heading => [{ name: 's', composition: 'Card', beat: 1, props: { title: heading } }]
  assert.equal(honesty(cut([ill]), { config, shots: shots('How the bytes move') }).length, 1)
  assert.deepEqual(honesty(cut([ill]), { config, shots: shots('How the bytes move (illustration)') }), [])
  assert.deepEqual(honesty(cut([{ ...ill, voice: 'This is an illustration of the layout.' }]), { config, shots: [] }), [])
})

test('honesty: a demo recorded later says so in the voice', () => {
  const demo = beat({ label: 'Demo', evidence: 'demo-later', voice: 'Here is how the timer works.' })
  assert.equal(honesty(cut([demo]), { config }).length, 1)
  assert.deepEqual(honesty(cut([{ ...demo, voice: 'I re-ran it later to show how the timer works.' }]), { config }), [])
})

test('line vs picture: a spoken number must be on screen', () => {
  const said = beat({ label: 'Tries', voice: 'It took 47 seconds.' })
  const r = linePicture(cut([said]), { config })
  assert.equal(r.length, 1)
  assert.match(r[0], /^beat 1 "Tries" at 0:00\.0 \(source A 0:00\): /)
  assert.match(r[0], /47/)
  assert.deepEqual(linePicture(cut([{ ...said, numbersShown: ['47'] }]), { config }), [])
  assert.deepEqual(linePicture(cut([{ ...said, verify: ['47 seconds'] }]), { config }), [])
  assert.deepEqual(linePicture(cut([said]), { config, ocrByBeat: { 1: 'attempt 47 of 47' } }), [])
  assert.equal(linePicture(cut([{ ...said, voice: 'It took forty-seven seconds.' }]), { config }).length, 1)
})

test('line vs picture: a name shown only as a logo counts through namesShown', () => {
  const said = beat({ label: 'Icons', voice: 'Today I am building a city with Three.js.' })
  // "Three" reads as both a name and the number 3; the listed name clears both
  const r = linePicture(cut([said]), { config })
  assert.ok(r.some(l => /named but not on screen: Three/.test(l)))
  assert.deepEqual(linePicture(cut([{ ...said, namesShown: ['Three.js'] }]), { config }), [])
  // a name it does not list still fails
  assert.equal(linePicture(cut([{ ...said, voice: 'A city with Three.js and Vite.', namesShown: ['Three.js'] }]), { config }).length, 1)
})

test('line vs picture: a plain rate in the config allow list needs no picture, any other number still does', () => {
  const rate = beat({ label: 'Rate', voice: 'It redraws sixty times a second.' })
  assert.deepEqual(linePicture(cut([rate]), { config }), [])
  const mixed = beat({ label: 'Mixed', voice: 'It ran 47 percent, sixty times a second.' })
  const r = linePicture(cut([mixed]), { config })
  assert.equal(r.length, 1)
  assert.match(r[0], /47/)
  assert.doesNotMatch(r[0], /60/)
  assert.equal(linePicture(cut([rate]), { config: { ...config, story: { ...config.story, numberAllow: [] } } }).length, 1)
})

test('line vs picture: a bare count of things needs no picture, a measurement still does', () => {
  for (const v of ['It ran a hundred lines.', 'It ran three agents.', 'It ran 40 files.']) {
    assert.deepEqual(linePicture(cut([beat({ label: 'C', voice: v })]), { config }), [], v)
  }
  for (const v of ['It took 40 seconds.', 'It was 3 times faster.', 'It got 40 points.', 'It used 40 percent.', 'It ran 40.']) {
    assert.equal(linePicture(cut([beat({ label: 'M', voice: v })]), { config }).length, 1, v)
  }
  const r = linePicture(cut([beat({ label: 'X', voice: 'It ran 3 agents for 40 seconds.' })]), { config })
  assert.equal(r.length, 1)
  assert.match(r[0], /40/)
  assert.doesNotMatch(r[0], /\b3\b/)
})

test('line vs picture: a named thing must be on screen too', () => {
  const named = beat({ label: 'Tool', voice: 'Then it opened Ghostty and ran `npm test`.' })
  const r = linePicture(cut([named]), { config }).join('\n')
  assert.match(r, /Ghostty/)
  assert.match(r, /npm test/)
  assert.deepEqual(linePicture(cut([named]), { config, ocrByBeat: { 1: 'ghostty  $ npm test' } }), [])
  assert.deepEqual(linePicture(cut([beat({ voice: 'The timer rang. It rang again.' })]), { config }), [], 'sentence-first capitals are not names')
})

test('line vs picture: a graphic beat counts its own text as shown', () => {
  const g = beat({ label: 'Card', src: 'T', type: 'graphic', evidence: 'render', voice: 'Three checks, then Ship.' })
  const shots = [{ name: 'c', composition: 'Card', beat: 1, props: { title: 'Ship', items: ['3 checks'] } }]
  assert.deepEqual(linePicture(cut([g]), { config, shots }), [])
})

test('the connectives finding names the configured words', () => {
  const voiced = { beats: [{ label: 'a', src: 'A', in: 0, dur: 2, voice: 'It rang and it rang and it rang.' }] }
  const f = analyzeStory(voiced, { ...config.story, connectives: ['moreover', 'hence'] }).findings.find(x => x.rule === 'connectives')
  assert.match(f.detail, /moreover\/hence/)
})

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
function video(c, { pad = scratchpad, motion = { shots: [] } } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-checks-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(c))
  writeFileSync(join(dir, 'scratchpad.md'), pad)
  writeFileSync(join(dir, 'motion.json'), JSON.stringify(motion))
  return dir
}
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'cut', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })

test('yt cut coverage lists uncovered and unknown decisions and exits 1', () => {
  const r = run(video(cut([beat({ label: 'Ring', decisions: ['D1', 'D8'] })])), 'coverage')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /D2 .*show the first correction.* maps to no beat/)
  assert.match(r.stdout, /beat 1 "Ring" at 0:00\.0 \(source A 0:00\) names D8/)
  const ok = run(video({ ...cut([beat({ decisions: ['D1', 'D2'] })]), cuts: [{ decision: 'D3', why: 'dull' }] }), 'coverage')
  assert.equal(ok.status, 0, ok.stdout)
})

test('yt cut honesty runs honesty and line vs picture with the motion list', () => {
  const g = beat({ label: 'Card', src: 'T', type: 'graphic', evidence: 'illustration', voice: 'Three steps.' })
  const motion = { shots: [{ name: 'c', composition: 'Card', beat: 1, props: { title: 'Three steps (illustration)', items: ['3'] } }] }
  assert.equal(run(video(cut([g]), { motion }), 'honesty').status, 0)
  const bad = run(video(cut([beat({ label: 'Tries', voice: 'It took 47 seconds.' })])), 'honesty')
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /beat 1 "Tries".*47/)
})

test('honesty skips meme beats', () => {
  const r = honesty(cut([beat({ evidence: undefined, label: 'Joke', meme: 'wow' }), beat({ evidence: undefined, label: 'Bare' })]), { config })
  assert.equal(r.length, 1)
  assert.match(r[0], /Bare/)
})

test('honesty: one preview of the end result, inside the first 20 s, 5 s at most, said in the voice', () => {
  const pv = (o) => beat({ label: 'Preview', preview: true, dur: 4, voice: 'This is the end result.', ...o })
  assert.deepEqual(honesty(cut([pv(), beat({ dur: 20 })]), { config }), [])
  assert.match(honesty(cut([pv({ voice: 'Here it runs.' })]), { config })[0], /^beat 1 "Preview" at 0:00\.0.*end result/)
  assert.match(honesty(cut([pv({ dur: 6 })]), { config })[0], /5 s at most/)
  assert.match(honesty(cut([beat({ dur: 18 }), pv()]), { config })[0], /first 20 s/)
  assert.match(honesty(cut([pv(), pv()]), { config }).join('\n'), /one preview/)
  // starts inside 20 s but ends after it
  assert.match(honesty(cut([beat({ dur: 18 }), pv({ dur: 4 })]), { config }).join('\n'), /first 20 s/)
})

test('cut schema: preview is a boolean', () => {
  assert.deepEqual(validate('cut', cut([beat({ preview: true })])), [])
  assert.notDeepEqual(validate('cut', cut([beat({ preview: 'yes' })])), [])
})

test('Changes rows take an optional capture card id, and only a card id that is no card is a problem', () => {
  const pad = '## Changes\n\n- C1 (2026-11-25): wider road, small\n- C2 (2026-11-25, R3): a bridge, medium\n- C3 (2026-11-26, R4, R9): two cards, small\n\n## Decisions\n- C9 (2026-11-26, R1): not a change, other heading\n'
  const rows = changesFrom(pad)
  assert.deepEqual(rows.map(c => [c.id, c.at, c.cards]), [['C1', '2026-11-25', []], ['C2', '2026-11-25', ['R3']], ['C3', '2026-11-26', ['R4', 'R9']]])
  assert.deepEqual(unknownChangeCards(rows, ['R3', 'R4']), [{ id: 'C3', card: 'R9', line: 5 }])
})

test('yt cut coverage names a Changes row whose card id is not a capture card', () => {
  const pad = scratchpad + '\n## Changes\n\n- C1 (2026-11-25, R1): a bridge, medium\n- C2 (2026-11-25, R7): typo, small\n- C3 (2026-11-25): no card, small\n'
  const dir = video({ ...cut([beat({ decisions: ['D1', 'D2'] })]), cuts: [{ decision: 'D3', why: 'dull' }] }, { pad })
  mkdirSync(join(dir, 'capture'))
  writeFileSync(join(dir, 'capture', 'cards.jsonl'), JSON.stringify({ id: 'R1', promptAt: '2026-11-25T10:00:00+05:00', words: 'a bridge', state: 'closed' }) + '\n')
  const r = run(dir, 'coverage')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /C2 names card R7, which is not a capture card/)
  assert.doesNotMatch(r.stdout, /C1|C3/)
})
