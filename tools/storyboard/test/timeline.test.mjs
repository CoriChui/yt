import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { analyzeCut } from '../../roughcut/lib/story-inputs.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { cutHash, beatHashes } from '../../roughcut/lib/cut-hash.mjs'
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { estimateVoice } from '../../roughcut/lib/voice-estimate.mjs'
import { buildTimeline } from '../lib/timeline.mjs'
import { loadFixtureCut, syntheticCut } from './helpers.mjs'

const loaded = loadConfig(null).config
// an empty output folder, so analyzeCut finds no verify report
const config = { ...loaded, paths: { ...loaded.paths, output: mkdtempSync(join(tmpdir(), 'tl-')) } }
const base = { config, file: '/nowhere/cut.json', root: null }
const words = n => Array.from({ length: n }, () => 'word').join(' ')

test('block seconds equal the timeline ends minus starts', () => {
  const raw = loadFixtureCut()
  const t = buildTimeline(raw, base)
  const st = timelineStarts(readCut(raw, { config }))
  assert.equal(t.beatCount, 12)
  t.beats.forEach((b, i) => {
    assert.equal(b.n, i + 1)
    assert.equal(b.start, st[i].start)
    assert.equal(b.end, st[i].end)
    assert.equal(b.len, st[i].end - st[i].start)
    assert.equal(b.time, fmtTimeline(st[i].start))
  })
  assert.equal(t.totalSec, st.at(-1).end)
  assert.equal(t.totalLabel, fmtTimeline(t.totalSec))
  assert.equal(t.hash8, cutHash(raw, {}).slice(0, 8))
  assert.equal(t.beats[2].hash8, beatHashes(raw)[2].slice(0, 8))
})

test('beats carry the story fields of the raw cut', () => {
  const raw = loadFixtureCut()
  const t = buildTimeline(raw, base)
  assert.equal(t.beats[0].peak, 'reveal')
  assert.equal(t.beats[0].goal, true)
  assert.equal(t.beats[0].evidence, 'render')
  assert.equal(t.beats[0].shows, 'artifact')
  assert.equal(t.beats[0].voice, raw.beats[0].voice)
  assert.deepEqual(t.beats[2].decisions, ['D1'])
  assert.deepEqual(t.beats[1].decisions, [])
  assert.equal(t.beats[1].status, null)
  assert.equal(t.beats[1].why, null)
  assert.equal(t.beats[1].frame, undefined)
})

test('scenes group consecutive beats, a recurring scene is a second band', () => {
  const raw = loadFixtureCut()
  const t = buildTimeline(raw, base)
  assert.deepEqual(t.scenes.map(s => [s.scene, s.from, s.to]), [['S01', 1, 2], ['S02', 3, 6], ['S03', 7, 9], ['S04', 10, 12]])
  assert.equal(t.scenes[1].start, t.beats[2].start)
  assert.equal(t.scenes[1].end, t.beats[5].end)
  raw.beats[11].scene = 'S01'
  const again = buildTimeline(raw, base)
  assert.deepEqual(again.scenes.map(s => s.scene), ['S01', 'S02', 'S03', 'S04', 'S01'])
})

test('numbers and findings are the analyzeStory results, unchanged', () => {
  const raw = loadFixtureCut()
  const story = analyzeCut(raw, base)
  const t = buildTimeline(raw, { ...base, story })
  assert.deepEqual(t.numbers, story.result.stats)
  assert.deepEqual(t.findings, story.result.findings)
  assert.equal(t.numbers.peaks.length, 2)
  // with no story input it computes from the cut alone, with no file read
  const bare = buildTimeline(raw, base)
  assert.deepEqual(bare.numbers.peaks, story.result.stats.peaks)
  assert.equal(bare.numbers.artifactPct, story.result.stats.artifactPct)
  assert.ok(Array.isArray(bare.findings))
})

test('share has the untagged beat as null and the meme beat tagged', () => {
  const raw = loadFixtureCut()
  const t = buildTimeline(raw, base)
  const i = raw.beats.findIndex(b => !b.shows && !b.meme)
  const m = raw.beats.findIndex(b => b.meme)
  assert.equal(t.share[i].shows, null)
  assert.equal(t.share[m].shows, 'meme')
  assert.equal(t.share[0].shows, 'artifact')
  assert.equal(t.share[0].start, 0)
  assert.equal(t.share[0].len, t.beats[0].len)
  assert.equal(t.share[0].n, 1)
})

test('ticks follow tickBreaks', () => {
  const [a, b] = config.storyboard.timeline.tickBreaks
  const step = sec => {
    const t = buildTimeline(syntheticCut(20, sec), base)
    return t.ticks[1].sec - t.ticks[0].sec
  }
  assert.equal(step(a), 10)
  assert.equal(step(a + 60), 30)
  assert.equal(step(b + 60), 60)
  const t = buildTimeline(syntheticCut(20, 100), base)
  assert.deepEqual(t.ticks[0], { sec: 0, label: '0:00.0' })
  assert.ok(t.ticks.every(x => x.sec <= t.totalSec))
  assert.equal(t.ticks.at(-1).sec, 100)
})

test('the estimate flags come from estimateVoice', () => {
  const raw = loadFixtureCut()
  const t = buildTimeline(raw, base)
  const est = estimateVoice(raw, readCut(raw, { config }), { config }).filter(Boolean)
  assert.equal(t.voice.source, 'estimated')
  assert.equal(t.voice.title, 'estimated, 165 words a minute')
  assert.equal(t.voice.segments.length, est.length)
  assert.equal(t.voice.segments.length, 4)
  t.voice.segments.forEach((s, k) => {
    assert.equal(s.n, est[k].n)
    assert.equal(s.start, est[k].lineStart)
    assert.equal(s.over, est[k].over)
    assert.equal(s.end, Math.min(est[k].end, t.totalSec))
  })
  assert.deepEqual(t.voice.segments.filter(s => s.over > 0).map(s => s.n), [4])
})

const piece = (n, startSec, durSec, fps = 30) => ({ beat: n, startFrame: Math.round(startSec * fps), durFrames: Math.round(durSec * fps) })

test('a measured timing replaces the estimate', () => {
  const raw = loadFixtureCut()
  const st = timelineStarts(readCut(raw, { config }))
  const calls = []
  const voicePlan = (args, read) => {
    calls.push(args)
    return { pieces: [piece(1, st[0].start + 0.2, 1.5), piece(4, st[3].start + 0.2, 12)] }
  }
  const t = buildTimeline(raw, { ...base, voicePlan })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].raw, raw)
  assert.equal(t.voice.source, 'recording')
  assert.equal(t.voice.title, 'recording, measured')
  assert.equal(t.voice.segments.length, 2)
  assert.ok(Math.abs(t.voice.segments[0].start - 0.2) < 1e-9)
  assert.ok(Math.abs(t.voice.segments[0].end - 1.7) < 1e-9)
  assert.equal(t.voice.segments[0].over, 0)
  assert.ok(t.voice.segments[1].over > 0)
})

test('a plan that returns null (no voice file) is the estimate, with no reason', () => {
  const t = buildTimeline(loadFixtureCut(), { ...base, voicePlan: () => null })
  assert.equal(t.voice.source, 'estimated')
  assert.equal(t.voice.title, 'estimated, 165 words a minute')
})

test('a throwing plan falls back to the estimate and names the reason', () => {
  const voicePlan = () => {
    throw new Error('the voice changed since retime')
  }
  const t = buildTimeline(loadFixtureCut(), { ...base, voicePlan })
  assert.equal(t.voice.source, 'estimated')
  assert.equal(t.voice.title, 'estimated, 165 words a minute; recording timing is out of date')
  assert.equal(t.voice.segments.length, 4)
})

test('a current draft gives measured draft voice, a stale one does not', () => {
  const raw = loadFixtureCut()
  const st = timelineStarts(readCut(raw, { config }))
  const draft = { ok: true, voiceLines: [{ n: 2, sec: 1.2 }, { n: 4, sec: 3 }] }
  const t = buildTimeline(raw, { ...base, draft })
  assert.equal(t.voice.source, 'draft')
  assert.equal(t.voice.title, 'draft voice, measured')
  assert.equal(t.voice.segments.length, 2)
  assert.equal(t.voice.segments[0].start, st[1].start + 0.25)
  assert.ok(Math.abs(t.voice.segments[0].end - (st[1].start + 0.25 + 1.2)) < 1e-9)
  assert.equal(t.voice.segments[1].over, 0)
  const stale = buildTimeline(raw, { ...base, draft: { ...draft, ok: false } })
  assert.equal(stale.voice.source, 'estimated')
  assert.equal(stale.voice.title, 'estimated, 165 words a minute; the draft voice is out of date')
})

test('a current draft with no voice falls back to the estimate and says why', () => {
  const raw = loadFixtureCut()
  const said = buildTimeline(raw, { ...base, draft: { ok: true, voiceLines: [], why: 'no draft voice: say not found' } })
  assert.equal(said.voice.source, 'estimated')
  assert.equal(said.voice.title, 'estimated, 165 words a minute; no draft voice: say not found')
  assert.equal(said.voice.segments.length, 4)
  const bare = buildTimeline(raw, { ...base, draft: { ok: true, voiceLines: [] } })
  assert.equal(bare.voice.source, 'estimated')
  assert.equal(bare.voice.title, 'estimated, 165 words a minute; the draft has no voice')
})

test('the recording wins over the draft', () => {
  const raw = loadFixtureCut()
  const voicePlan = () => ({ pieces: [piece(1, 0.25, 1)] })
  const t = buildTimeline(raw, { ...base, voicePlan, draft: { ok: true, voiceLines: [{ n: 2, sec: 1 }] } })
  assert.equal(t.voice.source, 'recording')
})

test('a cut with no voice, one scene and empty inputs gives empty arrays and finite numbers', () => {
  const raw = { name: 'Bare', fps: 30, media: {}, beats: [{ scene: 'S01', label: 'Only', placeholder: 5 }] }
  const t = buildTimeline(raw, base)
  assert.deepEqual(t.voice.segments, [])
  assert.equal(t.scenes.length, 1)
  assert.deepEqual(t.beats[0].decisions, [])
  assert.deepEqual(t.counts, { final: 0, standin: 0, card: 0 })
  assert.equal(t.totalSec, 5)
  for (const s of t.share) assert.ok(Number.isFinite(s.start) && Number.isFinite(s.len))
  assert.ok(t.ticks.length >= 1)
})

test('a line past the last beat is clamped into the lane, kept and flagged', () => {
  const raw = { name: 'Over', fps: 30, media: {}, beats: [
    { scene: 'S01', label: 'A', placeholder: 2 },
    { scene: 'S01', label: 'B', placeholder: 2, voice: words(40) },
  ] }
  const t = buildTimeline(raw, base)
  const s = t.voice.segments[0]
  assert.ok(s.over > 0)
  assert.equal(s.clamped, true)
  assert.equal(s.end, t.totalSec)
  assert.ok(s.rawEnd > t.totalSec)
  assert.ok(s.end - s.start >= 0)
})

test('a negative piece start and a line starting past the end never give a bad width', () => {
  const raw = { name: 'Neg', fps: 30, media: {}, beats: [
    { scene: 'S01', label: 'A', placeholder: 3, voice: 'Hello there.' },
    { scene: 'S01', label: 'B', placeholder: 2, voice: 'Late.', voiceAt: 9 },
  ] }
  const check = t => {
    for (const s of t.voice.segments) {
      assert.ok(Number.isFinite(s.start) && Number.isFinite(s.end))
      assert.ok(s.start >= 0 && s.end <= t.totalSec && s.end >= s.start)
    }
  }
  const est = buildTimeline(raw, base)
  check(est)
  assert.equal(est.voice.segments[1].clamped, true)
  const rec = buildTimeline(raw, { ...base, voicePlan: () => ({ pieces: [{ beat: 1, startFrame: -30, durFrames: 15 }, { beat: 9, startFrame: 0, durFrames: 1 }] }) })
  check(rec)
  assert.equal(rec.voice.segments.length, 1)
  assert.equal(rec.voice.segments[0].clamped, true)
  const d = buildTimeline(raw, { ...base, draft: { ok: true, voiceLines: [{ n: 2, sec: 4 }, { n: 1, sec: NaN }, { n: 7, sec: 1 }] } })
  check(d)
  assert.equal(d.voice.segments.length, 1)
})

test('frames fill beats[i].frame by beat number', () => {
  const raw = loadFixtureCut()
  const frames = [{ beat: 3, kind: 'placeholder', card: 'x', image: null }]
  const t = buildTimeline(raw, { ...base, frames })
  assert.deepEqual(t.beats[2].frame, frames[0])
  assert.equal(t.beats[0].frame, undefined)
})

test('status and why copy from the frames, counts sum them', () => {
  const raw = loadFixtureCut()
  const frames = [
    { beat: 1, status: 'final', why: 'real footage' },
    { beat: 2, status: 'standin', why: 'no render yet' },
    { beat: 3, status: 'standin', why: 'x' },
    { beat: 4, status: 'card', why: 'placeholder' },
  ]
  const t = buildTimeline(raw, { ...base, frames })
  assert.equal(t.beats[0].status, 'final')
  assert.equal(t.beats[1].status, 'stand-in', 'the page word has a hyphen')
  assert.equal(t.beats[1].why, 'no render yet')
  assert.deepEqual(t.counts, { final: 1, standin: 2, card: 1 })
  assert.deepEqual(buildTimeline(raw, base).counts, { final: 0, standin: 0, card: 0 })
})

test('a motion list changes the hashes of the beats it covers', () => {
  const raw = loadFixtureCut()
  const motion = { shots: [{ beat: 3, composition: 'Card', props: { title: 'Hi' } }] }
  const a = buildTimeline(raw, base)
  const b = buildTimeline(raw, { ...base, motion })
  assert.equal(b.hash8, cutHash(raw, { motion }).slice(0, 8))
  assert.equal(a.beats[0].hash8, b.beats[0].hash8)
})

// A real report.json (verify, read only) is a list of rows like these; a row counts for its own beat only.
const PAD = [
  '# Scratchpad',
  '## Decisions',
  '- D1 (2026-11-09 10:00): open on the render',
  '- D2 (2026-11-09 10:05): cut the intro',
  '- D3 (2026-11-09 10:10): name the tool',
  '- D4 (2026-11-09 10:15): dropped idea',
  '## Other',
  '- D9 (x): not a decision',
].join('\n')

test('decisions: ticks and texts from the scratchpad, open ones are on no beat and in no cut', () => {
  const raw = loadFixtureCut()
  raw.cuts = [{ decision: 'D4', reason: 'too long' }]
  const t = buildTimeline(raw, { ...base, scratchpad: PAD })
  assert.deepEqual(t.decisions.ticks, [{ n: 3, ids: ['D1'] }, { n: 7, ids: ['D2'] }])
  assert.equal(t.decisions.texts.D1, 'open on the render')
  assert.equal(t.decisions.texts.D4, 'dropped idea')
  assert.equal(t.decisions.texts.D9, undefined)
  assert.deepEqual(t.decisions.open, [{ id: 'D3', text: 'name the tool' }])
})

test('decisions: no scratchpad, or one with no Decisions list, gives null', () => {
  const raw = loadFixtureCut()
  assert.equal(buildTimeline(raw, base).decisions, null)
  assert.equal(buildTimeline(raw, { ...base, scratchpad: null }).decisions, null)
  assert.equal(buildTimeline(raw, { ...base, scratchpad: '# Scratchpad\n\n## Gaps\n- a thing' }).decisions, null)
  assert.equal(buildTimeline(raw, { ...base, scratchpad: 42 }).decisions, null)
})

test('verify: a row counts for its beat by number, label and source', () => {
  const raw = loadFixtureCut()
  const rows = [
    { beat: 1, label: 'Opening', src: null, status: 'ok' },
    { beat: 2, label: 'Not the label', src: null, status: 'bad' },
    { beat: 4, label: 'First run', src: 'X', status: 'bad' },
    { beat: 5, label: 'How a timer works', status: 'unchecked' },
    null,
    'junk',
  ]
  const t = buildTimeline(raw, { ...base, verify: rows })
  assert.equal(t.beats[0].verify, 'ok')
  assert.equal(t.beats[1].verify, null)
  assert.equal(t.beats[3].verify, null)
  assert.equal(t.beats[4].verify, 'unchecked')
  assert.equal(t.beats[5].verify, null)
})

test('verify: a malformed report gives null statuses and no throw', () => {
  const raw = loadFixtureCut()
  for (const v of ['{ nope', '"x"', '{}', 7, undefined, null, [[], 3]]) {
    const t = buildTimeline(raw, { ...base, verify: v })
    assert.ok(t.beats.every(b => b.verify === null), String(v))
  }
})

test('approval: none, approved, stale with the changed beats by timeline time, and broken', () => {
  const raw = loadFixtureCut()
  assert.deepEqual(buildTimeline(raw, base).approval, { state: 'none', changed: [], line: 'not approved yet' })
  const ok = buildTimeline(raw, { ...base, approval: { state: 'approved', approval: { at: '2026-11-10T09:00:00.000Z', words: 'yes' }, changed: [] } }).approval
  assert.equal(ok.state, 'approved')
  assert.match(ok.line, /approved 2026-11-10/)
  const stale = buildTimeline(raw, { ...base, approval: { state: 'stale', approval: { at: '2026-11-10T09:00:00.000Z' }, changed: ['beat 2 at 0:01.0', 'the music'] } }).approval
  assert.equal(stale.state, 'stale')
  assert.deepEqual(stale.changed, ['beat 2 at 0:01.0', 'the music'])
  assert.match(stale.line, /beat 2 at 0:01\.0/)
  const broken = buildTimeline(raw, { ...base, approval: { state: 'broken', message: 'the approval file could not be read' } }).approval
  assert.equal(broken.state, 'broken')
  assert.match(broken.line, /could not be read/)
  assert.equal(buildTimeline(raw, { ...base, approval: { state: 'weird' } }).approval.state, 'none')
})
