import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { designedBeats, parseBeats, sheetFile, sheetTimes, sourceTimes } from '../beat.mjs'
import { qa } from '../qa.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-beat-'))

test('beat numbers: a list, in order, no repeats, each one inside the cut', () => {
  assert.deepEqual(parseBeats('6,24', 30), [6, 24])
  assert.deepEqual(parseBeats('3,3,1', 5), [1, 3])
  assert.throws(() => parseBeats('', 5), /--beats needs/)
  assert.throws(() => parseBeats('2,x', 5), /not a beat number/)
  assert.throws(() => parseBeats('9', 5), /beat 9 .* 5 beats/)
  assert.throws(() => parseBeats('0', 5), /not a beat number/)
})

test('the contact sheet shows start, middle, end, and an underline drawing in four steps', () => {
  const t = sheetTimes(10, { kind: 'point', kindAt: 1 })
  assert.deepEqual(t.frames, [0.05, 5, 9.95, 1, 1.15, 1.3, 1.45])
  assert.equal(t.drawFrom, 3)
  assert.deepEqual(sheetTimes(4, {}).frames, [0.05, 2, 3.95])
  assert.deepEqual(sheetTimes(4, null).frames, [0.05, 2, 3.95])
  assert.deepEqual(sheetTimes(4, { kind: 'pass' }).frames.slice(3, 5), [0.3, 0.45], 'no start time: the Focus scene default')
  assert.equal(sheetTimes(4, { kind: 'pass', spotAt: 2 }).frames[3], 2)
  assert.equal(sheetTimes(4, { kind: 'pass', camAt: 1, camDur: 1 }).frames[3], 1.6)
  assert.ok(sheetTimes(1, { kind: 'pass', kindAt: 5 }).frames.every((x) => x <= 0.98), 'a draw time past the end is held inside the beat')
})

test('a plain footage beat is read from its recording: sheet times become source times with the speed and the in point', () => {
  assert.deepEqual(sourceTimes([0.05, 2, 3.95], { inSec: 10, speed: 2 }), [10.1, 14, 17.9])
  assert.deepEqual(sourceTimes([1], { inSec: 3 }), [4])
})

test('the sheet lands in <output>/qa/beats, named by the cut list and the beats', () => {
  const config = { paths: { output: '/out/v' } }
  assert.equal(sheetFile(config, '/v/cut.json', [2, 5]), '/out/v/qa/beats/cut-2_5.png')
})

test('a designed beat is the motion shot that names it, with its draft render path', () => {
  const dir = tmp()
  try {
    const motion = path.join(dir, 'motion.json')
    fs.writeFileSync(motion, JSON.stringify({ out: 'renders', shots: [{ name: 'board', beat: 2 }, { name: 'card', beat: 'Card' }, { name: 'lost', beat: 9 }] }))
    const raw = { beats: [{ label: 'A' }, { type: 'graphic', label: 'Board' }, { type: 'graphic', label: 'Card one', fx: { pop: {} } }, { label: 'plain' }] }
    const ctx = { raw, file: path.join(dir, 'cut.json'), root: dir, config: { paths: { output: path.join(dir, 'o') } } }
    assert.deepEqual(designedBeats(ctx, [1, 2, 3, 4]), [
      { n: 2, name: 'board', file: path.join(dir, 'renders', 'board.draft.mp4'), fx: false },
      { n: 3, name: 'card', file: path.join(dir, 'renders', 'card.draft.mp4'), fx: true },
    ])
    assert.deepEqual(designedBeats(ctx, [1, 4]), [])
    fs.writeFileSync(motion, JSON.stringify({ shots: [{ name: 'board', beat: 2 }] }))
    assert.equal(designedBeats(ctx, [2])[0].file, path.join(dir, 'o', 'motion', 'board.draft.mp4'), 'no out in the list: <output>/motion')
    fs.rmSync(motion)
    assert.deepEqual(designedBeats(ctx, [2]), [], 'no motion list, no designed beats')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('layout-only QA needs no preview: no stale-preview flag, no length flag, and no state is written', async () => {
  const dir = tmp()
  try {
    const clip = path.join(dir, 'a.mp4')
    fs.writeFileSync(clip, 'x')
    const raw = { name: 't', fps: 30, width: 1920, height: 1080, media: { A: clip }, music: [], beats: [{ scene: 'S1', label: 'one', src: 'A', in: 0, dur: 2, evidence: 'footage', shows: 'x' }] }
    const file = path.join(dir, 'cut.json')
    fs.writeFileSync(file, JSON.stringify(raw))
    const { loadConfig } = await import('../../core/lib/project.mjs')
    fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 't', title: 't', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(dir, 'out') } }))
    const { config } = loadConfig(dir)
    const r = await qa({ root: dir, config, file, raw }, { beats: [1], layoutOnly: true })
    assert.ok(!r.flags.some((f) => f.rule === 'stale-preview' || f.rule === 'length'), JSON.stringify(r.flags))
    assert.equal(fs.existsSync(path.join(config.paths.output, 'qa', 'cut-qa-state.json')), false)
    const again = await qa({ root: dir, config, file, raw }, { beats: [1] })
    assert.ok(again.flags.some((f) => f.rule === 'stale-preview'), 'without layoutOnly, a missing preview is still an error')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
