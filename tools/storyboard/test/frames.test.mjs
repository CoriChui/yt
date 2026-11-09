import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { extractFrames, planFrames } from '../lib/frames.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'no ffmpeg'
const { config: base } = loadConfig(null)

function world() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-frames-'))
  const out = join(dir, 'out')
  mkdirSync(join(out, 'motion'), { recursive: true })
  const clip = join(dir, 'a.mp4')
  if (hasFfmpeg) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip])
  const config = { ...base, slug: 'v', paths: { ...base.paths, output: out } }
  const cut = {
    name: 'c', fps: 30, media: { A: clip, G: join(dir, 'gone.mp4') },
    beats: [
      { label: 'Plain', src: 'A', in: 2, dur: 4, evidence: 'footage' },
      { label: 'Fast', src: 'A', in: 10, dur: 6, speed: 2, evidence: 'footage' },
      { label: 'Gone', src: 'G', in: 0, dur: 2, evidence: 'footage' },
      { label: 'Later', placeholder: 3, note: 'the bell rings here' },
      { label: 'Card', src: 'A', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
      { label: 'Card two', src: 'A', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
    ],
  }
  const shots = [{ name: 'card', beat: 5 }, { name: 'card2', beat: 6 }]
  writeFileSync(join(out, 'motion', 'card.draft.png'), 'png')
  return { dir, out, clip, config, cut, shots }
}

test('one plan entry per beat, in order, with the right kind of frame', { skip }, () => {
  const w = world()
  const plan = planFrames(w.cut, { config: w.config, shots: w.shots })
  assert.deepEqual(plan.map(p => p.kind), ['footage', 'footage', 'missing', 'placeholder', 'motion', 'footage'])
  assert.equal(plan[0].t, 4, 'the middle of a 4 s span from 2 s')
  assert.equal(plan[1].t, 13, 'a fast beat: the middle of its source span, 10 + 6/2')
  assert.match(plan[2].note, /gone\.mp4 is missing/)
  assert.equal(plan[3].card, 'the bell rings here')
  assert.equal(plan[4].file, join(w.out, 'motion', 'card.draft.png'))
  assert.match(plan[5].note, /no render yet/, 'a graphic with no still falls back to its source frame')
})

test('frames are taken from the source and reused on a second run', { skip }, () => {
  const w = world()
  const dir = join(w.out, 'storyboard', 'frames')
  const tiles = extractFrames(planFrames(w.cut, { config: w.config, shots: w.shots }), { dir })
  const first = tiles[0].image
  assert.ok(first && existsSync(first) && statSync(first).size > 0)
  assert.equal(tiles[2].image, null, 'a missing source has no image')
  assert.equal(tiles[3].image, null, 'a placeholder is a card')
  assert.equal(tiles[4].image, join(w.out, 'motion', 'card.draft.png'))
  const mtime = statSync(first).mtimeMs
  const again = extractFrames(planFrames(w.cut, { config: w.config, shots: w.shots }), { dir })
  assert.equal(again[0].image, first)
  assert.equal(statSync(first).mtimeMs, mtime, 'cached, not taken again')
})

test('a push-in beat with no focus render yet falls back to its source frame, marked', { skip }, () => {
  const w = world()
  const cut = { ...w.cut, beats: [{ label: 'Zoom', src: 'A', in: 4, dur: 2, fx: { zoom: true, target: 'x' }, evidence: 'footage' }] }
  const [p] = planFrames(cut, { config: w.config, shots: [] })
  assert.equal(p.kind, 'footage')
  assert.equal(p.t, 5)
  assert.match(p.note, /no push-in render yet/)
})
