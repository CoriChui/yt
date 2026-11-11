// analyzeCut: the one place the story numbers are assembled, shared by yt cut story and the storyboard page.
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
import { analyzeCut } from '../lib/story-inputs.mjs'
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
    assert.deepEqual(out.result, analyzeStory(CUT, { ...config.story, starts, shownText, readText }))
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
