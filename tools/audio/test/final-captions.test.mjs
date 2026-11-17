// yt audio captions: the final captions come from the real voice, at the timeline times of the voice track.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readCut } from '../../roughcut/lib/cut.mjs'
import { readCaptions } from '../../roughcut/lib/qa-voice.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { DUR_MAX, LINE_MAX, toSrt } from '../lib/captions.mjs'
import { finalCaptions } from '../lib/final-captions.mjs'
import { retimePlan, voicePieces, voiceSpans } from '../lib/retime.mjs'
import { writeSource } from '../lib/source.mjs'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs')
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))
const CFG = { lead: 0.25, tail: 0.3, slack: 0.2 }

const LONG = 'The timer starts at the number you give it and counts down once a second. When it reaches zero it rings the terminal bell, prints done, and exits with code zero. A pause key stops the clock until you press it again, and the help text lists every key.'
const CUT = {
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Card', placeholder: 1 },
    { label: 'Ring', src: 'A', in: 10, out: 12, voice: 'When it reaches zero, it rings loudly.' },
    { label: 'Pause', src: 'A', in: 20, dur: 3, voice: 'Then a pause key.' },
    { label: 'Long', src: 'A', in: 30, dur: 20, voice: LONG },
  ],
}
const WORDS = [...say('It counts down.', 0.5), ...say('When it reaches zero, it rings loudly. Then a pause key.', 3), ...say(LONG, 9, 0.35)]
const PARAS = CUT.beats.filter((b) => b.voice).map((b) => b.voice)

function timed(written = true) {
  const spans = voiceSpans(WORDS, PARAS, CUT.beats)
  const raw = written ? retimePlan(structuredClone(CUT), spans, CFG).cut : structuredClone(CUT)
  const read = readCut(raw)
  return { raw, read, spans, starts: timelineStarts(read) }
}

test('words land at their beat timeline time, the same times as the voice track', () => {
  const { raw, read, spans, starts } = timed()
  const { cues } = finalCaptions(WORDS, raw, read, spans, CFG)
  const pieces = voicePieces(raw, read, spans, CFG)
  // the first caption of each voiced beat starts where its piece puts the first word
  for (const p of pieces) {
    const first = cues.find((c) => c.start >= starts[p.beat - 1].start - 1e-9)
    assert.equal(first.start, p.toTimeline(p.from), `beat ${p.beat}`)
    assert.ok(Math.abs(first.start - (starts[p.beat - 1].start + 0.25)) <= 1 / 30 + 1e-9)
  }
  assert.equal(cues[0].lines.join(' '), 'It counts down.')
})

test('limits hold: 2 lines of 42 characters, 7 seconds, every word kept', () => {
  const { raw, read, spans } = timed()
  const { cues, dropped } = finalCaptions(WORDS, raw, read, spans, CFG)
  for (const c of cues) {
    assert.ok(c.lines.length <= 2 && c.lines.every((l) => l.length <= LINE_MAX), c.lines.join('|'))
    assert.ok(c.end - c.start <= DUR_MAX + 1e-9 && c.end > c.start)
  }
  assert.equal(cues.map((c) => c.lines.join(' ')).join(' '), WORDS.map((w) => w.word).join(' '))
  assert.deepEqual(dropped, [])
})

test('no caption crosses a beat cut by more than the slack, even when a line overruns its beat', () => {
  // not retimed: the Ring line runs 1.25 s past its 2 s beat
  const { raw, read, spans, starts } = timed(false)
  const { cues } = finalCaptions(WORDS, raw, read, spans, CFG)
  for (const c of cues) {
    const beat = starts.find((s) => c.start >= s.start - 1e-9 && c.start < s.end)
    assert.ok(c.end <= beat.end + CFG.slack + 1e-9, `${c.lines.join(' ')} ${c.start}-${c.end} crosses ${beat.end}`)
  }
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end - 1e-9, 'no two captions at once')
})

test('words the voice track leaves out (between lines) are not captioned, and are named', () => {
  const { raw, read, spans } = timed()
  const words = [...WORDS.slice(0, 3), { word: 'um,', start: 2.2, end: 2.4 }, ...WORDS.slice(3)]
  const { cues, dropped } = finalCaptions(words, raw, read, spans, CFG)
  assert.deepEqual(dropped.map((w) => w.word), ['um,'])
  assert.ok(!cues.some((c) => c.lines.join(' ').includes('um,')))
})

test('the srt round-trips through readCaptions', () => {
  const { raw, read, spans } = timed()
  const { cues } = finalCaptions(WORDS, raw, read, spans, CFG)
  const back = readCaptions(toSrt(cues))
  assert.equal(back.length, cues.length)
  back.forEach((b, i) => {
    assert.ok(Math.abs(b.from - cues[i].start) <= 0.0005 && Math.abs(b.to - cues[i].end) <= 0.0005)
    assert.equal(b.text, cues[i].lines.join(' '))
  })
})

test('yt audio captions writes config captions.srt from the timed voice, and leaves it alone before that', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-caps-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  writeFileSync(join(root, 'captions.srt'), '1\n00:00:00,000 --> 00:00:01,000\nestimated\n')
  writeFileSync(join(dir, 'w.json'), JSON.stringify(WORDS))
  writeFileSync(join(dir, 'take1.wav'), 'take one')
  writeSource(join(dir, 'w.json'), join(dir, 'take1.wav'))
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  let r = run('captions', 'cut.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no voice timed yet/)
  assert.match(readFileSync(join(root, 'captions.srt'), 'utf8'), /estimated/)
  assert.equal(run('retime', join(dir, 'w.json'), '--write').status, 0)
  r = run('captions', 'cut.json')
  assert.equal(r.status, 0, r.stderr)
  const caps = readCaptions(readFileSync(join(root, 'captions.srt'), 'utf8'))
  assert.equal(caps[0].text, 'It counts down.')
  assert.match(r.stdout, /captions from \d+ words/)
  // a voice line edited after the recording: the captions would lie, so the step fails and says why
  const cut = JSON.parse(readFileSync(join(root, 'cut.json'), 'utf8'))
  cut.beats[3].voice = 'Then a stop key.'
  writeFileSync(join(root, 'cut.json'), JSON.stringify(cut))
  r = run('captions', 'cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /beat 4 "Pause" at .*: its voice line changed since the voice was timed/)
  assert.ok(existsSync(join(root, 'captions.srt')))
})

test('the split and skipBeats options: the defaults give the same result, a skipped beat drops its words as a designed beat', () => {
  const { raw, read, spans } = timed()
  const plain = finalCaptions(WORDS, raw, read, spans, CFG)
  assert.deepEqual(finalCaptions(WORDS, raw, read, spans, { ...CFG, skipBeats: new Set() }), plain)
  const skip = finalCaptions(WORDS, raw, read, spans, { ...CFG, skipBeats: new Set([3]) })
  const ring = skip.dropped.filter((w) => w.why === 'designed beat').map((w) => w.word)
  assert.deepEqual(ring, ['When', 'it', 'reaches', 'zero,', 'it', 'rings', 'loudly.'])
  assert.ok(skip.cues.every((c) => !c.lines.join(' ').includes('loudly')))
  const one = finalCaptions(WORDS, raw, read, spans, { ...CFG, split: (ws) => ws.map((w) => ({ start: w.start, end: w.end, lines: [w.word] })) })
  assert.equal(one.cues[0].lines.join(' '), 'It')
})
