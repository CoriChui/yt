// The text block's inputs: every spoken word's own timeline time in captions.json (the srt and the cues unchanged), and
// the overlay spec and key that carry the block's beats only when the style turns the block on.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { shortBlockWords } from '../../audio/lib/chunks.mjs'
import { retimePlan, voiceSpans } from '../../audio/lib/retime.mjs'
import { writeSource } from '../../audio/lib/source.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'
import { shortBlock, shortCaptionKey, shortCaptionOpts, shortCaptionSpec } from '../lib/captions.mjs'
import { readCut } from '../lib/cut.mjs'

const audio = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'audio', 'audio.mjs')
const CFG = { lead: 0.25, tail: 0.3, slack: 0.2 }
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))
const CUT = {
  fps: 30, width: 1080, height: 1920,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 3, voice: 'It failed in nine seconds.', emphasis: 'nine', frame: { mode: 'follow' } },
    { label: 'Card', placeholder: 2, voice: 'Then this.' },
    { label: 'Win', src: 'A', in: 10, dur: 3, voice: 'Nine tests pass now.', frame: { mode: 'follow' } },
  ],
}
const WORDS = [...say('It failed in nine seconds.', 0.5), ...say('Then this.', 4), ...say('Nine tests pass now.', 7)]
const SHOTS = [
  { name: 'card', composition: 'Card', beat: 2, props: { lines: [{ text: 'Then' }] } },
  { name: 'short', composition: 'Short', props: { beats: { 1: { type: [{ text: 'NINE SECONDS', at: 0.4 }] }, 3: { type: [{ text: 'NINE TESTS', at: 0 }] } } } },
]
const blockStyle = () => ({ ...plainStyle(), text: { mode: 'block' } })

test('the block reads every spoken word at its own timeline time, the type column words included, none over a Card', () => {
  const spans = voiceSpans(WORDS, CUT.beats.map((b) => b.voice), CUT.beats)
  const raw = retimePlan(structuredClone(CUT), spans, CFG).cut
  const words = shortBlockWords(WORDS, raw, readCut(raw), spans, { ...CFG, shots: SHOTS })
  assert.deepEqual(words.map((w) => w.text), ['It', 'failed', 'in', 'nine', 'seconds.', 'Nine', 'tests', 'pass', 'now.'])
  for (const w of words) assert.ok(w.end > w.start && Object.keys(w).length === 3, JSON.stringify(w))
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start)
  // the first word starts within firstAtMaxSec of frame 0, so it is pulled there, as the first cue is
  const look = loadConfig(null).config.shorts.look.captions
  const pulled = shortBlockWords(WORDS, raw, readCut(raw), spans, { ...CFG, shots: SHOTS }, look)
  assert.ok(words[0].start > 0 && words[0].start <= look.firstAtMaxSec)
  assert.equal(pulled[0].start, 0)
  assert.deepEqual(pulled.slice(1), words.slice(1))
})

function project(style) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-block-caps-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, shorts: { style } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  writeFileSync(join(root, 'motion.json'), JSON.stringify({ shots: SHOTS }))
  writeFileSync(join(dir, 'w.json'), JSON.stringify(WORDS))
  writeFileSync(join(dir, 'take1.wav'), 'take one')
  writeSource(join(dir, 'w.json'), join(dir, 'take1.wav'))
  const run = (...a) => spawnSync(process.execPath, [audio, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(run('retime', join(dir, 'w.json'), '--write').status, 0)
  const r = run('captions', 'cut.json')
  assert.equal(r.status, 0, r.stderr)
  return { root, srt: readFileSync(join(root, 'captions.srt'), 'utf8'), json: JSON.parse(readFileSync(join(root, 'captions.json'), 'utf8')) }
}

test('yt audio captions with the block on: the same srt and cues as without it, plus every word in captions.json', () => {
  const off = project(plainStyle())
  const on = project(blockStyle())
  assert.equal(on.srt, off.srt)
  assert.deepEqual(on.json.cues, off.json.cues)
  assert.deepEqual(Object.keys(off.json), ['cues'])
  assert.deepEqual(on.json.words.map((w) => w.text), ['It', 'failed', 'in', 'nine', 'seconds.', 'Nine', 'tests', 'pass', 'now.'])
  assert.equal(on.json.words[0].start, on.json.cues[0].start)
  // the overlay reads the block's beats from the Short shot, on the cut's own clock
  const cfg = loadConfig(on.root).config
  const block = shortBlock(join(on.root, 'cut.json'), on.root, cfg)
  assert.deepEqual(block.beats.map((b) => b.key.map((k) => k.text)), [['NINE SECONDS'], [], ['NINE TESTS']])
  assert.equal(block.beats[0].key[0].at, block.beats[0].start + 0.4)
  assert.equal(shortBlock(join(off.root, 'cut.json'), off.root, loadConfig(off.root).config), null)
  assert.equal(shortCaptionOpts(join(off.root, 'cut.json'), off.root, loadConfig(off.root).config).block, null)
})

test('the overlay spec and key carry the block only when the style turns it on', () => {
  const config = loadConfig(null).config
  const cues = [{ start: 0, end: 1, words: [{ text: 'hi' }] }]
  const block = { beats: [{ beat: 1, start: 0, end: 2, key: [{ text: 'HI', at: 0 }] }], words: [{ text: 'hi', start: 0.1, end: 0.4 }] }
  const off = { ...config, shorts: { ...config.shorts, style: plainStyle() } }
  assert.deepEqual(shortCaptionSpec(cues, off, { block }), shortCaptionSpec(cues, off))
  assert.equal(shortCaptionKey('{}', 3, shortCaptionSpec(cues, off, { block })), shortCaptionKey('{}', 3, shortCaptionSpec(cues, off)))
  const on = { ...config, motionStyle: { ease: 'out', durations: [0.25] }, shorts: { ...config.shorts, style: blockStyle() } }
  const spec = shortCaptionSpec(cues, on, { block })
  assert.deepEqual(spec.props.block, block)
  assert.deepEqual(spec.props.motionStyle, on.motionStyle)
  const moved = { beats: [{ ...block.beats[0], key: [{ text: 'HELLO', at: 0 }] }], words: block.words }
  assert.notEqual(shortCaptionKey('{}', 3, shortCaptionSpec(cues, on, { block: moved })), shortCaptionKey('{}', 3, spec))
})
