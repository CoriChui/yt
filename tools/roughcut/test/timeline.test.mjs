import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCut } from '../lib/cut.mjs'
import { beatAt, beatFrames, beatWhere, fmtTimeline, previewSpans, shiftForGrowth, timelineStarts } from '../lib/timeline.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const { config } = loadConfig(null)
const raw = {
  name: 'Sample rough cut',
  media: { A: '/m/a.mp4' },
  beats: [
    { scene: 'S01', label: 'Hook', placeholder: 2.5 },
    { scene: 'S02', label: 'Fast part', src: 'A', in: '1:00', dur: 10, speed: 2 },
    { scene: 'S03', label: 'Ring', src: 'A', in: '1:27:51', dur: 1 / 3 },
  ],
}

test('beat frames use the FCPXML rounding, with speed', () => {
  const cut = readCut(raw)
  assert.equal(beatFrames(cut.beats[0], 60), 150)
  assert.equal(beatFrames(cut.beats[1], 60), 300)
  assert.equal(beatFrames(cut.beats[2], 60), 20)
  assert.equal(beatFrames({ durSec: 0.001 }, 60), 1, 'never less than one frame')
})

test('timeline starts run back to back in frames and seconds', () => {
  const t = timelineStarts(readCut(raw))
  assert.deepEqual(t.map(x => [x.startFrame, x.endFrame]), [[0, 150], [150, 450], [450, 470]])
  assert.deepEqual(t.map(x => x.start), [0, 2.5, 7.5])
  assert.equal(t[2].end, 470 / 60)
})

test('timeline times print as m:ss.s', () => {
  assert.equal(fmtTimeline(0), '0:00.0')
  assert.equal(fmtTimeline(7.5), '0:07.5')
  assert.equal(fmtTimeline(192.46), '3:12.5')
  assert.equal(fmtTimeline(3725), '62:05.0')
})

test('beatWhere gives the timeline time, and the source time when there is one', () => {
  const cut = readCut(raw)
  assert.equal(beatWhere(cut, 0), 'beat 1 "Hook" at 0:00.0')
  assert.equal(beatWhere(cut, 2), 'beat 3 "Ring" at 0:07.5 (source A 1:27:51)')
})

test('readCut problems name the beat, its label and its timeline time', () => {
  const bad = { ...raw, beats: [raw.beats[0], { label: 'Typo', src: 'Z', in: 0, dur: 1 }] }
  assert.throws(() => readCut(bad), /beat 2 "Typo" at 0:02\.5: src "Z" is not in media/)
})

test('the timeline size comes from config when the cut has none', () => {
  const cut = readCut(raw, { config: { ...config, timeline: { fps: 30, width: 1920, height: 1080 } } })
  assert.deepEqual([cut.fps, cut.width, cut.height], [30, 1920, 1080])
  assert.equal(readCut({ ...raw, fps: 24 }, { config }).fps, 24)
  assert.deepEqual(config.timeline, { fps: 60, width: 3840, height: 2160 })
})

const example = {
  name: '<video title> rough cut', fps: 60, width: 3840, height: 2160,
  media: { A: '~/Movies/yt/sample/fixtures/clip-a.mp4', T: '~/Movies/yt/sample/motion/card.mp4' },
  story: { artifact: 'a timer', use: 'it counts down', claim: 'it rings on time', thresholds: { goalBy: 30 } },
  music: [],
  beats: [
    { scene: 'S01', label: 'Hook', placeholder: 25, shows: 'artifact', built: true, goal: true },
    { scene: 'S02', label: 'Clip', src: 'A', in: '0:01', dur: 4, pad: 1, verify: ['TIMER'], search: 10,
      fx: { zoom: true, isolate: 'match', target: 'TIMER' }, voice: 'It counts down from ten.', shows: 'process', peak: 'reveal', numbersShown: ['10'],
      qa: { allow: ['floating-pane'], why: 'the pane edge is the terminal border' } },
    { scene: 'S03', label: 'Card', type: 'graphic', src: 'T', in: 0, dur: 6, shows: 'card' },
  ],
}

test('the cut schema accepts a full cut list', () => {
  assert.deepEqual(validate('cut', example), [])
})

test('the cut schema rejects label chips, dur with out, and unknown story tags', () => {
  const beat = over => ({ ...example, beats: [{ ...example.beats[1], ...over }] })
  assert.match(validate('cut', beat({ fx: { chips: [['REAL', 'note']] } })).join('\n'), /chips/)
  assert.notDeepEqual(validate('cut', beat({ out: '0:09' })), [])
  assert.notDeepEqual(validate('cut', beat({ shows: 'montage' })), [])
  assert.notDeepEqual(validate('cut', beat({ term: { at: 1 } })), [])
  assert.notDeepEqual(validate('cut', { ...example, beats: [] }), [])
})

test('previewSpans: at 30 fps the preview is the timeline, beat for beat, with lengths that are not whole frames', () => {
  const cut = { fps: 30, beats: [{ durSec: 1.01 }, { durSec: 2, speed: 1.5 }, { durSec: 2.517 }, { durSec: 0.01 }] }
  const tl = timelineStarts(cut)
  const spans = previewSpans(cut)
  assert.deepEqual(spans.map(s => s.start), tl.map(s => s.start))
  assert.deepEqual(spans.map(s => s.end), tl.map(s => s.end))
  assert.deepEqual(spans.map(s => s.frames), [30, 40, 75, 1])
})

test('previewSpans: a 60 fps timeline with odd-frame beats stays within half a preview frame, never drifting', () => {
  const cut = { fps: 60, beats: Array.from({ length: 200 }, () => ({ durSec: 1.02 })) }
  const tl = timelineStarts(cut)
  const spans = previewSpans(cut)
  spans.forEach((s, i) => {
    assert.ok(Math.abs(s.start - tl[i].start) <= 1 / 60 + 1e-9, `beat ${i + 1}: ${s.start} vs ${tl[i].start}`)
    assert.equal(s.frames, Math.round(s.len * 30))
    if (i) assert.equal(s.start, spans[i - 1].end)
  })
  // a beat shorter than a preview frame still gets one
  assert.deepEqual(previewSpans({ fps: 60, beats: [{ durSec: 1 / 60 }, { durSec: 1 / 60 }] }).map(s => s.frames), [1, 1])
})

test('beatAt: a time at a beat end belongs to the next beat; at or past the cut end gives beats + 1', () => {
  const starts = [{ start: 0, end: 2 }, { start: 2, end: 5 }]
  assert.deepEqual([0, 1.99, 2, 4.9, 5, 9].map((t) => beatAt(starts, t)), [1, 1, 2, 2, 3, 3])
})

test('shiftForGrowth: a time keeps its offset in its beat; past the end it keeps its offset from the end', () => {
  const before = [{ start: 0, end: 2 }, { start: 2, end: 5 }]
  const after = [{ start: 0, end: 3 }, { start: 3, end: 6 }]
  const move = shiftForGrowth(before, after)
  assert.deepEqual([1, 2, 2.5, 5, 7].map(move), [1, 3, 3.5, 6, 8])
  assert.throws(() => shiftForGrowth(before, after.slice(1)), /had 2 beats and has 1/)
})
