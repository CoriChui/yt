// A Short's captions: word chunks from the real voice, the hook's first chunk at frame 0, one accent word, nothing over a
// Card or Lines beat, the two files, and the landscape overlay exactly as before.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { shortCues } from '../../audio/lib/chunks.mjs'
import { retimePlan, voiceSpans } from '../../audio/lib/retime.mjs'
import { writeSource } from '../../audio/lib/source.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { captionArgs } from '../lib/captions.mjs'
import { readCut } from '../lib/cut.mjs'

const audio = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'audio', 'audio.mjs')
const look = loadConfig(null).config.shorts.look.captions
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
const SHOTS = [{ name: 'card', composition: 'Card', beat: 2, props: { lines: [{ text: 'Then' }] } }]

function timed() {
  const spans = voiceSpans(WORDS, CUT.beats.map(b => b.voice), CUT.beats)
  const raw = retimePlan(structuredClone(CUT), spans, CFG).cut
  return { raw, read: readCut(raw), spans }
}

test('the hook chunk starts at frame 0 when its first word is at 0.25 s; one word a chunk', () => {
  const { raw, read, spans } = timed()
  const { cues } = shortCues(WORDS, raw, read, spans, { ...CFG, shots: SHOTS }, look)
  assert.equal(cues[0].start, 0)
  assert.deepEqual(cues[0].words.map(w => w.text), ['It'])
  assert.ok(cues.every(c => c.words.length >= 1 && c.words.length <= 3))
  // without the pull the first word would start at the lead
  assert.ok(cues[1].start > 0.2)
})

test('the first chunk stays where it is when the first word is later than 0.3 s', () => {
  const { raw, read, spans } = timed()
  const { cues } = shortCues(WORDS, raw, read, spans, { ...CFG, shots: SHOTS }, { ...look, firstAtMaxSec: 0.1 })
  assert.ok(cues[0].start > 0.1)
})

test('the emphasis word is the only accent', () => {
  const { raw, read, spans } = timed()
  const { cues } = shortCues(WORDS, raw, read, spans, { ...CFG, shots: SHOTS }, look)
  const accents = cues.flatMap(c => c.words).filter(w => w.accent)
  assert.deepEqual(accents.map(w => w.text), ['nine'])
})

test('words said over a Card beat are left out and reported', () => {
  const { raw, read, spans } = timed()
  const r = shortCues(WORDS, raw, read, spans, { ...CFG, shots: SHOTS }, look)
  assert.deepEqual(r.dropped.filter(w => w.why === 'designed beat').map(w => w.word), ['Then', 'this.'])
  assert.ok(!r.cues.some(c => c.words.some(w => w.text === 'Then')))
})

test('yt audio captions on a portrait cut writes captions.srt (chunks) and captions.json (cues with the accent)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-caps-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  writeFileSync(join(root, 'motion.json'), JSON.stringify({ shots: SHOTS }))
  writeFileSync(join(dir, 'w.json'), JSON.stringify(WORDS))
  writeFileSync(join(dir, 'take1.wav'), 'take one')
  writeSource(join(dir, 'w.json'), join(dir, 'take1.wav'))
  const run = (...a) => spawnSync(process.execPath, [audio, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(run('retime', join(dir, 'w.json'), '--write').status, 0)
  const r = run('captions', 'cut.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /not captioned \(said over a Card or Lines beat, whose words are the frame's text\): "Then" at .*"this\." at/)
  const srt = readFileSync(join(root, 'captions.srt'), 'utf8')
  assert.match(srt, /^1\n00:00:00,000 --> [^\n]+\nIt\n/)
  const json = JSON.parse(readFileSync(join(root, 'captions.json'), 'utf8'))
  assert.equal(json.cues[0].start, 0)
  assert.deepEqual(json.cues.flatMap(c => c.words).filter(w => w.accent).map(w => w.text), ['nine'])
  assert.match(r.stdout, /wrote .*captions\.json/)
})

test('a landscape cut still gets the libass overlay with the same args as before', () => {
  const look16 = { width: 1920, height: 1080, fps: 30, style: 'FontSize=13' }
  assert.deepEqual(captionArgs('/a/b.srt', '/o.mov', 2, look16), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=black@0.0:s=1920x1080:r=30:d=2.000,format=yuva444p',
    '-vf', "subtitles='/a/b.srt':force_style='FontSize=13':alpha=1",
    '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le',
    '/o.mov',
  ])
})

test('yt audio picture on a portrait cut reads the vertical render, and names a beat that has none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-pic-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, voice: { file: join(dir, 'take1.wav') } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  writeFileSync(join(dir, 'w.json'), JSON.stringify(WORDS))
  writeFileSync(join(dir, 'take1.wav'), 'take one')
  writeSource(join(dir, 'w.json'), join(dir, 'take1.wav'))
  const run = (...a) => spawnSync(process.execPath, [audio, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(run('retime', join(dir, 'w.json'), '--write').status, 0)
  const r = run('picture', 'cut.json')
  assert.equal(r.status, 1, r.stdout)
  assert.match(r.stderr, /beat \d "(Hook|Win)" at .*: no vertical render to check the line against; run yt cut focus/)
})

test('a word the Short shot\'s type column shows in that beat is not captioned; the other words are', () => {
  const { raw, read, spans } = timed()
  const shots = [{ name: 'short', composition: 'Short', props: { beats: { 3: { type: [{ text: 'NINE TESTS', at: 0 }] } } } }]
  const r = shortCues(WORDS, raw, read, spans, { ...CFG, shots }, look)
  const said = r.cues.flatMap(c => c.words.map(w => w.text))
  // "nine" on beat 1 is still captioned: the type column shows NINE on beat 3 only
  assert.ok(said.includes('nine'))
  assert.ok(!said.includes('Nine') && !said.includes('tests'), said.join(' '))
  assert.ok(said.includes('pass') && said.includes('now.'))
  assert.deepEqual(r.dropped.filter(w => w.why === 'type column').map(w => w.word), ['Nine', 'tests'])
  assert.equal(r.cues[0].start, 0)
})

test('with the kit\'s own caption slot (ownSlot) the type column words are captioned too: the whole spoken phrase, no fragments', () => {
  const { raw, read, spans } = timed()
  const shots = [{ name: 'short', composition: 'Short', props: { beats: { 3: { type: [{ text: 'NINE TESTS', at: 0 }] } } } }]
  const r = shortCues(WORDS, raw, read, spans, { ...CFG, shots, ownSlot: true }, look)
  const said = r.cues.flatMap(c => c.words.map(w => w.text))
  assert.ok(said.includes('Nine') && said.includes('tests'), said.join(' '))
  assert.deepEqual(r.dropped.filter(w => w.why === 'type column'), [])
})

test('a Short with no type column or counter gets exactly the old caption spec and cache key; one with a type column adds the flag', async () => {
  const { shortCaptionSpec, shortCaptionKey } = await import('../lib/captions.mjs')
  const { qaForCut } = await import('../lib/qa-config.mjs')
  const { plainStyle } = await import('../../motion/test/helpers/styles.mjs')
  const config = loadConfig(null).config
  const cfg = { ...config, shorts: { ...config.shorts, style: plainStyle() } }
  const cues = [{ start: 0, end: 1, words: [{ text: 'hi' }] }]
  const old = shortCaptionSpec(cues, cfg)
  assert.deepEqual(shortCaptionSpec(cues, cfg, { typed: false }), old)
  assert.ok(!('typed' in old.props))
  assert.equal(shortCaptionKey('{}', 3, shortCaptionSpec(cues, cfg, { typed: false })), shortCaptionKey('{}', 3, old))
  assert.equal(shortCaptionSpec(cues, cfg, { typed: true }).props.typed, true)
  assert.notEqual(shortCaptionKey('{}', 3, shortCaptionSpec(cues, cfg, { typed: true })), shortCaptionKey('{}', 3, old))
  // the QA caption zone follows the slot, and is unchanged without a type column
  const frame = { width: 1080, height: 1920 }
  assert.deepEqual(qaForCut(cfg, frame, { typed: false }).captionZone, qaForCut(cfg, frame).captionZone)
  assert.equal(qaForCut(cfg, frame, { typed: true }).captionZone.top, 1070 / 1920)
})

test('the OCR caption-zone check reads a type beat when captions have their own slot, and skips it only when they share the word slot', async () => {
  const { skipsCaptionZone } = await import('../lib/qa-config.mjs')
  const kit = loadConfig(null).config.shorts.kit
  const { captionSlot: _c, ...shared } = kit
  const shot = { props: { beats: { 1: { type: [{ text: 'GO' }] }, 2: { hero: 'full' } } } }
  assert.equal(skipsCaptionZone(shot, kit, 1), false, 'the zone is the caption slot: type is not in it, read it')
  assert.equal(skipsCaptionZone(shot, shared, 1), true, 'shared slot: the type column is meant to be there')
  assert.equal(skipsCaptionZone(shot, shared, 2), false)
  assert.equal(skipsCaptionZone(null, shared, 1), false)
})
