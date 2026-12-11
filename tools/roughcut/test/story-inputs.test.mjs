// analyzeCut: the one place the story numbers are assembled, shared by yt cut story and the storyboard page.
import { resolvePace } from '../../core/lib/pace.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { beatReadText } from '../../core/lib/reading.mjs'
import { readCut } from '../lib/cut.mjs'
import { shotText } from '../lib/honesty.mjs'
import { analyzeStory } from '../lib/story.mjs'
import { analyzeCut, unansweredSpine } from '../lib/story-inputs.mjs'
import { timelineStarts } from '../lib/timeline.mjs'
import { verifyDir } from '../verify.mjs'

const cutBin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cut.mjs')

const CUT = {
  name: 'Inline',
  media: {},
  beats: [
    { scene: 'S01', label: 'Opening', placeholder: 6, shows: 'artifact', peak: 'reveal', goal: true, voice: 'Here is the timer.' },
    { scene: 'S01', label: 'Setup', placeholder: 8, shows: 'process' },
    { scene: 'S02', label: 'Result', placeholder: 5, shows: 'artifact', voice: 'It rang on time.' },
  ],
}

function video(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-story-inputs-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'si', title: 'SI', pitch: { id: 'p' }, paths: { outputBase: path.join(dir, 'out') } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify(CUT))
  for (const [name, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), text)
  return dir
}

test('analyzeCut equals analyzeStory called by hand', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const file = path.join(dir, 'cut.json')
    const out = analyzeCut(CUT, { config, file, root: dir })
    const starts = timelineStarts(readCut(CUT, { config }))
    const shownText = {}
    const readText = {}
    CUT.beats.forEach((b, i) => { shownText[i + 1] = `${shotText([], i + 1)} `; readText[i + 1] = beatReadText(b, i + 1, []) })
    assert.deepEqual(out.result, analyzeStory(CUT, { ...config.story, pace: resolvePace(config), starts, shownText, readText }))
    assert.deepEqual(out.starts, starts)
    assert.deepEqual(out.shots, [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('yt cut story --json prints what analyzeCut returns', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const r = spawnSync(process.execPath, [cutBin, 'story', '--json'], { cwd: dir, encoding: 'utf8' })
    assert.ok(r.status === 0 || r.status === 1, r.stderr)
    const want = analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir }).result
    assert.deepEqual(JSON.parse(r.stdout), JSON.parse(JSON.stringify(want)))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a motion.json next to the cut is found', () => {
  const shots = [{ name: 's', beat: 1, composition: 'Card', props: { lines: [{ text: 'Seen on screen' }] } }]
  const dir = video({ 'motion.json': JSON.stringify({ shots }) })
  try {
    const { config } = loadConfig(dir)
    const out = analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir })
    assert.deepEqual(out.shots, shots)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

// capture what is written to stderr while fn runs
function stderrOf(fn) {
  const lines = []
  const real = console.error
  console.error = (...a) => { lines.push(a.join(' ')) }
  try { return { out: fn(), lines } } finally { console.error = real }
}

test('OCR text from report.json reaches the story numbers', () => {
  const cut = { ...CUT, beats: [{ scene: 'S01', label: 'Tries', placeholder: 6, shows: 'artifact', voice: 'It took 47 seconds.' }, ...CUT.beats.slice(1)] }
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const file = path.join(dir, 'cut.json')
    const report = path.join(verifyDir(config, file), 'report.json')
    fs.mkdirSync(path.dirname(report), { recursive: true })
    const before = JSON.stringify(analyzeCut(cut, { config, file, root: dir }).result.findings.filter(f => f.rule === 'number-without-picture'))
    assert.match(before, /47/)
    fs.writeFileSync(report, JSON.stringify([{ beat: 1, ocrText: '47 seconds on the clock' }]))
    const after = JSON.stringify(analyzeCut(cut, { config, file, root: dir }).result.findings.filter(f => f.rule === 'number-without-picture'))
    assert.doesNotMatch(after, /47/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a report.json that is not JSON, or not a list, warns once and gives no OCR text', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const file = path.join(dir, 'cut.json')
    const report = path.join(verifyDir(config, file), 'report.json')
    fs.mkdirSync(path.dirname(report), { recursive: true })
    const clean = analyzeCut(CUT, { config, file, root: dir }).result
    fs.writeFileSync(report, '{not json')
    let r = stderrOf(() => analyzeCut(CUT, { config, file, root: dir }))
    assert.deepEqual(r.out.result, clean)
    assert.equal(r.lines.length, 1)
    assert.ok(r.lines[0].includes(report) && /not valid JSON/.test(r.lines[0]), r.lines[0])
    fs.writeFileSync(report, '{"beat": 1}')
    r = stderrOf(() => analyzeCut(CUT, { config, file, root: dir }))
    assert.deepEqual(r.out.result, clean)
    assert.equal(r.lines.length, 1)
    assert.match(r.lines[0], /expected a list/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a malformed motion.json warns once and gives no shots', () => {
  const dir = video({ 'motion.json': '{oops' })
  try {
    const { config } = loadConfig(dir)
    const r = stderrOf(() => analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir }))
    assert.deepEqual(r.out.shots, [])
    assert.equal(r.lines.length, 1)
    assert.ok(r.lines[0].includes('motion.json') && /not valid JSON/.test(r.lines[0]), r.lines[0])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('clean inputs print no warning', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    assert.deepEqual(stderrOf(() => analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir })).lines, [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('free take: the trimmed transcript is the voice by picture time, and its errors are warnings', () => {
  const free = video()
  fs.writeFileSync(path.join(free, 'video.json'), JSON.stringify({ slug: 'si', title: 'SI', pitch: { id: 'p' }, paths: { outputBase: path.join(free, 'out') }, voice: { mode: 'free' } }))
  const { config } = loadConfig(free)
  fs.mkdirSync(path.join(config.paths.output, 'audio'), { recursive: true })
  const phrase = { n: 1, text: 'It got 12 percent better.', voiceStart: 1, voiceEnd: 3, pictureStart: 15, pictureEnd: 17, take: 'seg-0001.wav' }
  fs.writeFileSync(path.join(config.paths.output, 'audio', 'voice-free.map.json'), JSON.stringify({ version: 1, mode: 'free', phrases: [phrase] }))
  const raw = JSON.parse(fs.readFileSync(path.join(free, 'cut.json'), 'utf8'))
  const got = analyzeCut(raw, { config, file: path.join(free, 'cut.json'), root: free })
  const num = got.result.findings.filter((f) => f.rule === 'number-without-picture')
  assert.equal(num.length, 1, 'the number said in beat 3 is found')
  assert.equal(num[0].level, 'warn')
  assert.equal(got.result.findings.filter((f) => f.level === 'error').length, 0)

  // the same words as written lines in the default mode stay an error
  const lines = video()
  const written = { ...CUT, beats: CUT.beats.map((b, i) => (i === 2 ? { ...b, voice: 'It got 12 percent better.' } : b)) }
  fs.writeFileSync(path.join(lines, 'cut.json'), JSON.stringify(written))
  const l = analyzeCut(written, { config: loadConfig(lines).config, file: path.join(lines, 'cut.json'), root: lines })
  assert.equal(l.result.findings.find((f) => f.rule === 'number-without-picture')?.level, 'error')
})

test('free take without a built take reads the cut as written', () => {
  const free = video()
  fs.writeFileSync(path.join(free, 'video.json'), JSON.stringify({ slug: 'si', title: 'SI', pitch: { id: 'p' }, paths: { outputBase: path.join(free, 'out') }, voice: { mode: 'free' } }))
  const { config } = loadConfig(free)
  const got = analyzeCut(CUT, { config, file: path.join(free, 'cut.json'), root: free })
  const plain = video()
  assert.deepEqual(got.result, analyzeCut(CUT, { config: loadConfig(plain).config, file: path.join(plain, 'cut.json'), root: plain }).result)
})

const TEMPLATE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'templates', 'project', 'brief.md'), 'utf8')
const briefWarn = r => r.findings.filter(f => f.rule === 'brief-template')
const ALL = ['the question', 'the goal', 'the turn', 'the payoff']
const answer = (text, heading, words) => text.replace(new RegExp(`(## ${heading}\\n\\n)[^\\n]*`), `$1${words}`)

test('a brief.md still equal to the template gets one warning naming all four spine questions', () => {
  const dir = video({ 'brief.md': TEMPLATE.replace('{{title}}', 'SI') })
  try {
    const { config } = loadConfig(dir)
    const { result } = analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir })
    const w = briefWarn(result)
    assert.equal(w.length, 1)
    assert.equal(w[0].level, 'warn')
    assert.match(w[0].detail, /has no answer yet for the question, the goal, the turn, the payoff\. Fill them in/)
    assert.deepEqual(w[0].beats, [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a brief with only another section filled (Music) still warns on the whole spine', () => {
  const dir = video({ 'brief.md': answer(TEMPLATE, 'Music', 'Only in the intro.') })
  try { assert.deepEqual(unansweredSpine(dir), ALL) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('each answered spine section drops out of the warning', () => {
  let text = answer(TEMPLATE, 'The question', 'Can agents rebuild a city?')
  text = answer(text, 'The goal', 'A city you can drive through.')
  const dir = video({ 'brief.md': text })
  try { assert.deepEqual(unansweredSpine(dir), ['the turn', 'the payoff']) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a fully answered brief and a missing brief get no brief-template warning', () => {
  let text = TEMPLATE
  for (const [h, w] of [['The question', 'Q?'], ['The goal', 'G.'], ['The turn', 'T.'], ['Ending', 'P.']]) text = answer(text, h, w)
  const filled = video({ 'brief.md': text })
  const none = video()
  try {
    for (const dir of [filled, none]) {
      const { config } = loadConfig(dir)
      assert.deepEqual(briefWarn(analyzeCut(CUT, { config, file: path.join(dir, 'cut.json'), root: dir }).result), [])
    }
  } finally {
    for (const d of [filled, none]) fs.rmSync(d, { recursive: true, force: true })
  }
})

test('a brief copied from an earlier template (no turn section, old ending text) names all four', () => {
  const old = spawnSync('git', ['show', '03749d5:templates/project/brief.md'], { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'), encoding: 'utf8' })
  assert.equal(old.status, 0, old.stderr)
  const dir = video({ 'brief.md': old.stdout.replace('{{title}}', 'Old') })
  try { assert.deepEqual(unansweredSpine(dir), ALL) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the brief-template warning never fails yt cut story', () => {
  const dir = video({ 'brief.md': TEMPLATE.replace('{{title}}', 'SI') })
  try {
    const r = spawnSync(process.execPath, [cutBin, 'story'], { cwd: dir, encoding: 'utf8' })
    assert.match(r.stdout, /WARN  brief-template: brief\.md has no answer yet for/)
    assert.ok(!/ERROR brief-template/.test(r.stdout))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('analyzeCut reads the capture cards for replay beats', () => {
  const dir = video()
  try {
    fs.mkdirSync(path.join(dir, 'capture'))
    fs.writeFileSync(path.join(dir, 'capture', 'cards.jsonl'), JSON.stringify({ id: 'R1', promptAt: '2026-11-25T10:00:00+05:00', words: 'wider road', state: 'closed' }) + '\n')
    const { config } = loadConfig(dir)
    const cut = { ...CUT, beats: [{ ...CUT.beats[0], replayOf: 'R1', voice: 'A replay of the road.' }, { ...CUT.beats[2], replayOf: 'R4', voice: 'Again.' }] }
    const rules = analyzeCut(cut, { config, file: path.join(dir, 'cut.json'), root: dir }).result.findings.filter(f => f.rule.startsWith('replay'))
    assert.deepEqual(rules.map(f => f.rule), ['replay-card'])
    assert.match(rules[0].detail, /R4/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
