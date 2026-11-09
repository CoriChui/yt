import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { focusDir, focusFile } from '../../roughcut/focus.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { extractFrames, planFrames } from '../lib/frames.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'no ffmpeg'
const { config: base } = loadConfig(null)

function world() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-frames-'))
  const out = join(dir, 'out')
  const renders = join(dir, 'renders')
  mkdirSync(renders, { recursive: true })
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
      { label: 'Card three', src: 'A', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
    ],
  }
  // the motion list's own output folder, and a shot named by its beat's label
  const list = { out: 'renders', shots: [{ name: 'card', beat: 5 }, { name: 'card2', beat: 'Card two' }] }
  const motionFile = join(dir, 'motion.json')
  writeFileSync(motionFile, JSON.stringify(list))
  writeFileSync(join(renders, 'card.draft.png'), 'png')
  writeFileSync(join(renders, 'card.draft.png.key'), 'S5')
  writeFileSync(join(renders, 'card2.png'), 'png')
  writeFileSync(join(renders, 'card2.png.key'), 'an older key')
  const keys = { card: { draft: 'D5', final: 'F5', still: { draft: 'S5', final: 'SF5' } }, card2: { draft: 'D6', final: 'F6', still: { draft: 'S6', final: 'SF6' } } }
  const motion = { file: motionFile, list }
  return { dir, out, renders, clip, config, cut, motion, keys, motionKeys: () => keys }
}

test('one plan entry per beat, in order, with the right kind of frame', { skip }, () => {
  const w = world()
  const plan = planFrames(w.cut, { config: w.config, motion: w.motion, motionKeys: w.motionKeys })
  assert.deepEqual(plan.map(p => p.kind), ['footage', 'footage', 'missing', 'placeholder', 'motion', 'motion', 'footage'])
  assert.equal(plan[0].t, 4, 'the middle of a 4 s span from 2 s')
  assert.equal(plan[1].t, 13, 'a fast beat: the middle of its source span, 10 + 6/2')
  assert.match(plan[2].note, /gone\.mp4 is missing/)
  assert.equal(plan[3].card, 'the bell rings here')
  assert.equal(plan[4].file, join(w.renders, 'card.draft.png'), 'a current draft still in the motion list\'s own out folder')
  assert.equal(plan[4].note, undefined)
  assert.match(plan[6].note, /no render yet/, 'a graphic with no still falls back to its source frame')
})

test('a motion still whose key is old is marked out of date, never shown as current', { skip }, () => {
  const w = world()
  const plan = planFrames(w.cut, { config: w.config, motion: w.motion, motionKeys: w.motionKeys })
  assert.equal(plan[5].file, join(w.renders, 'card2.png'), 'matched to its beat by label')
  assert.match(plan[5].note, /graphic render is out of date/)
  const unknown = planFrames(w.cut, { config: w.config, motion: w.motion, motionKeys: () => null })
  assert.match(unknown[4].note, /could not check/, 'keys unknown: marked, not trusted')
  // a current final video render wins over a current draft still
  writeFileSync(join(w.renders, 'card.mp4'), 'mp4')
  writeFileSync(join(w.renders, 'card.mp4.key'), 'F5')
  const fin = planFrames(w.cut, { config: w.config, motion: w.motion, motionKeys: w.motionKeys })
  assert.equal(fin[4].source, join(w.renders, 'card.mp4'))
  assert.equal(fin[4].note, undefined)
})

test('frames are taken from the source and reused on a second run, per width', { skip }, () => {
  const w = world()
  const dir = join(w.out, 'storyboard', 'frames')
  const plan = () => planFrames(w.cut, { config: w.config, motion: w.motion, motionKeys: w.motionKeys })
  const tiles = extractFrames(plan(), { dir })
  const first = tiles[0].image
  assert.ok(first && existsSync(first) && statSync(first).size > 0)
  assert.equal(tiles[2].image, null, 'a missing source has no image')
  assert.equal(tiles[3].image, null, 'a placeholder is a card')
  assert.equal(tiles[4].image, join(w.renders, 'card.draft.png'))
  const mtime = statSync(first).mtimeMs
  const again = extractFrames(plan(), { dir })
  assert.equal(again[0].image, first)
  assert.equal(statSync(first).mtimeMs, mtime, 'cached, not taken again')
  const wide = extractFrames(plan(), { dir, width: 320 })
  assert.notEqual(wide[0].image, first, 'another width is another frame')
  const [ww] = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', wide[0].image], { encoding: 'utf8' }).stdout.trim().split(',').map(Number)
  assert.equal(ww, 320)
})

test('a beat whose middle runs past the end of its source takes the last frame and says so', { skip }, () => {
  const w = world()
  const cut = { ...w.cut, beats: [{ label: 'Over', src: 'A', in: 18, dur: 8, evidence: 'footage' }] }
  const [tile] = extractFrames(planFrames(cut, { config: w.config }), { dir: join(w.out, 'f') })
  assert.ok(tile.image && existsSync(tile.image), tile.note)
  assert.ok(tile.t < 20, `clamped into the 20 s source, got ${tile.t}`)
  assert.match(tile.note, /the beat runs past the end of its source/)
})

test('a push-in beat with no current focus render shows its source frame, marked', { skip }, () => {
  const w = world()
  const cut = { ...w.cut, beats: [{ label: 'Zoom', src: 'A', in: 4, dur: 2, fx: { zoom: true, target: 'x' }, evidence: 'footage' }] }
  const [p] = planFrames(cut, { config: w.config })
  assert.equal(p.kind, 'footage')
  assert.equal(p.t, 5)
  assert.match(p.note, /no push-in render yet/)
  // a render exists, but nothing says it is current (no keys): never shown as the push-in
  const fdir = focusDir(w.config)
  mkdirSync(fdir, { recursive: true })
  writeFileSync(focusFile(fdir, readCut(cut, { config: w.config }).beats[0]).replace(/\.mp4$/, '.draft.mp4'), 'old')
  const [s] = planFrames(cut, { config: w.config })
  assert.equal(s.kind, 'footage')
  assert.equal(s.source, w.clip)
  assert.match(s.note, /push-in render is out of date/)
})
