// The look sheet's pure parts: the spec it reads, the portrait list it writes (which must lint clean), the caption cues and
// the phone ladder sizes.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { lint } from '../lib/lint.mjs'
import { LADDER, ladderScale, lookFiles, readSpec, sheetCues } from '../shorts-look.mjs'

const SPEC = {
  follow: { file: '/r/game.mp4', in: 6, dur: 3, target: 'SCORE' },
  crop: { file: '/r/emu.mp4', in: 5, dur: 2, crop: [10, 24, 554, 984], sharp: true },
  stack: { top: { file: '/r/game.mp4', in: 6, crop: [904, 100, 2304, 2044] }, bottom: { file: '/r/sbs.mp4', in: 1, target: 'MATCH' }, dur: 3, apart: 'two recordings to show the layout' },
  card: 'Like 1986', lines: ['Mesen', 'Ghidra', 'REA'], caption: 'This new game moves exactly like a cartridge from 1986.', emphasis: 'exactly',
  ladder: { file: '/r/sbs.mp4', at: 3, match: 'MATCH' },
}

test('the written look list lints clean, with a frame on every footage beat', () => {
  const out = mkdtempSync(join(tmpdir(), 'yt-look-'))
  const { cut, motion, video } = lookFiles(readSpec(SPEC), out)
  const { config: base } = loadConfig(null)
  const config = { ...base, timeline: video.timeline }
  const r = lint(cut, { config, root: join(out, 'video'), file: join(out, 'video', 'look.json'), motion: motion.shots })
  assert.deepEqual(r.problems, [])
  assert.ok(cut.beats.filter(b => b.src).every(b => b.frame))
  assert.deepEqual([cut.width, cut.height, cut.fps], [1080, 1920, 30])
  assert.deepEqual(cut.screens, { G: { sharp: true } })
  assert.equal(r.notes?.[0], 'beat 3 "Stack" at 0:05.0 (source T 0:06): stack panels apart on purpose: two recordings to show the layout')
})

test('the ladder heights and the scale for a 30 px box at 36', () => {
  assert.deepEqual(LADDER, [24, 30, 36, 42, 48, 56])
  assert.equal(ladderScale(30, 36), 1.2)
})

test('the caption cues: one word at a time over the footage beats, one accent', () => {
  const look = loadConfig(null).config.shorts.look.captions
  const cues = sheetCues(SPEC.caption, 8, look, 'exactly')
  assert.equal(cues.length, 10)
  assert.ok(cues.at(-1).end <= 8)
  assert.deepEqual(cues.flatMap(c => c.words).filter(w => w.accent).map(w => w.text), ['exactly'])
})

test('a bad spec is one plain sentence', () => {
  assert.throws(() => readSpec({ ...SPEC, card: 'one two three four' }), /card is 1 to 3 real words/)
  assert.throws(() => readSpec({ ...SPEC, emphasis: 'nine' }), /emphasis "nine" is not a word of the caption/)
  assert.throws(() => readSpec({ ...SPEC, follow: { in: 1 } }), /follow\.file is the recording/)
})
