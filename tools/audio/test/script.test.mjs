// yt audio script: the voiceover script and its cue sheet, from the cut list.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { tokensFromScript } from '../lib/align.mjs'
import { voiceoverScript } from '../lib/script.mjs'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs')

const cut = {
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 4, voice: 'It counts down,\n one second at a time.' },
    { label: 'Card', placeholder: 2 },
    { label: 'Fast', src: 'A', in: 4, dur: 2, voice: 'In 1986 about 40% of the well-known tools ran on one floppy disk.' },
    { label: 'Slow', src: 'A', in: 6, dur: 10, speed: 2, voice: 'Ten words fit easily into five seconds of timeline here.' },
  ],
}

test('one paragraph per voiced beat, in timeline order, in the format script-check reads', () => {
  const { text, lines } = voiceoverScript(cut, { maxWpm: 180 })
  assert.equal(text, 'It counts down, one second at a time.\n\nIn 1986 about 40% of the well-known tools ran on one floppy disk.\n\nTen words fit easily into five seconds of timeline here.\n')
  assert.deepEqual(lines.filter((l) => l.voice).map((l) => l.beat), [1, 3, 4])
  assert.equal(tokensFromScript(text).paragraphs, 3)
})

test('words are counted the spoken way and wpm comes from the beat timeline length', () => {
  const { lines } = voiceoverScript(cut, { maxWpm: 180 })
  const fast = lines.find((l) => l.beat === 3)
  // In nineteen eighty-six about forty percent of the well-known tools ran on one floppy disk
  assert.equal(fast.words, 15)
  assert.equal(fast.wpm, 450)
  const slow = lines.find((l) => l.beat === 4)
  assert.equal(slow.length, 5)
  assert.equal(slow.wpm, 120)
  assert.deepEqual(slow.flags, [])
})

test('a too-fast beat and a silent beat are flagged at their timeline time', () => {
  const { cues, lines } = voiceoverScript(cut, { maxWpm: 180 })
  assert.deepEqual(lines.find((l) => l.beat === 3).flags, ['too fast'])
  assert.deepEqual(lines.find((l) => l.beat === 2).flags, ['silent'])
  assert.match(cues, /\| 0:06\.0 \| 3 Fast \| 2\.0 s \| 15 \| 450 \| too fast \|/)
  assert.match(cues, /\| 0:04\.0 \| 2 Card \| 2\.0 s \| 0 \| - \| silent \|/)
  assert.match(cues, /over 180 wpm/)
})

test('yt audio script writes voiceover.txt in the video folder and the cue sheet in <out>/audio', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-script-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, audio: { maxWpm: 300 } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(cut))
  const r = spawnSync(process.execPath, [cli, 'script'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(readFileSync(join(root, 'voiceover.txt'), 'utf8'), /^It counts down/)
  assert.match(readFileSync(join(dir, 'out', 'audio', 'voiceover-cues.md'), 'utf8'), /over 300 wpm/)
  assert.match(r.stdout, /3 voice lines/)
})
