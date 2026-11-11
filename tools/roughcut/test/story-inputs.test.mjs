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

test('a malformed report.json gives no OCR text and does not throw; a good one is read', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const file = path.join(dir, 'cut.json')
    const report = path.join(verifyDir(config, file), 'report.json')
    fs.mkdirSync(path.dirname(report), { recursive: true })
    const clean = analyzeCut(CUT, { config, file, root: dir }).result
    fs.writeFileSync(report, '{not json')
    assert.deepEqual(analyzeCut(CUT, { config, file, root: dir }).result, clean)
    fs.writeFileSync(report, JSON.stringify([{ beat: 1, ocrText: 'ring ring' }]))
    assert.ok(analyzeCut(CUT, { config, file, root: dir }).result.stats)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
