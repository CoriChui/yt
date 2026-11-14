// yt voice assemble: one reading from the booth's chosen takes, in script order.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { draftVoiceProblems } from '../../core/lib/draft-voice.mjs'
import { assemblePlan, boothProblems, renderReading, staleLines } from '../lib/assemble.mjs'
import { lineStretch } from '../lib/lines.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const line = (n, slotStart, slotEnd, text = `line ${n}`) => ({ n, label: `L${n}`, slug: `l${n}`, text, slotStart, slotEnd })

test('a stretch read past its slot goes whole to its line, and the next line starts after it (nes-rebuild episode 1, line 33)', () => {
  const voiced = [[238.94, 242.44], [242.78, 244.8]]
  const a = lineStretch(voiced, [238.35, 241.5])
  const b = lineStretch(voiced, [241.5, 246.1])
  assert.equal(a.v1, 242.44)
  assert.equal(a.to, 242.69)   // the word is not cut at the slot edge (241.5)
  assert.equal(b.v0, 242.78)
  assert.equal(b.from, 242.66) // and the next line does not start with it
})

test('two lines read in one run of a take are one piece with the take\'s own audio between them', () => {
  const state = {
    lines: [line(1, 10, 12), line(2, 12.5, 14)],
    segments: [{ file: 'take-1.wav', offset: 9, dur: 7, voiced: [[10.1, 11.9], [12.6, 13.8]] }],
  }
  const plan = assemblePlan(state)
  assert.equal(plan.pieces.length, 1)
  assert.deepEqual(plan.pieces[0].lines, [1, 2])
  assert.equal(plan.pieces[0].from, 9.98)
  assert.equal(plan.pieces[0].to, 14.05)
})

test('two lines in one take whose stretches overlap (tight regions) are one piece: the overlap is never played twice', () => {
  // the second line's voice starts 0.1 s before the first one's ends
  const plan = assemblePlan({ lines: [line(1, 10, 11.5), line(2, 11.6, 13)], segments: [{ file: 'take-1.wav', offset: 9, dur: 6, voiced: [[10.1, 11.8], [11.7, 12.9]] }] })
  assert.equal(plan.pieces.length, 1)
  assert.deepEqual(plan.pieces[0].lines, [1, 2])
})

test('staleLines: a line edited, added or removed since it was recorded', () => {
  const state = { lines: [line(1, 0, 1, 'One two.'), line(2, 2, 3, 'Three  four.')] }
  assert.deepEqual(staleLines(state, [{ voice: 'One two.' }, {}, { voice: 'Three four.' }]), [])
  assert.deepEqual(staleLines(state, [{ voice: 'One two!' }, { voice: 'Three four.' }]), [{ n: 1, old: 'One two.', now: 'One two!' }])
  assert.deepEqual(staleLines(state, [{ voice: 'One two.' }, { voice: 'Three four.' }, { voice: 'Five.' }]), [{ n: 3, old: null, now: 'Five.' }])
})

test('lines from different takes, or far apart in one take, are separate pieces (the gap goes between them)', () => {
  const two = assemblePlan({
    lines: [line(1, 10, 12), line(2, 12.5, 14)],
    segments: [{ file: 'take-1.wav', offset: 9, dur: 4, voiced: [[10.1, 11.9]] }, { file: 'take-2.wav', offset: 12, dur: 3, voiced: [[12.6, 13.8]] }],
  })
  assert.deepEqual(two.pieces.map((p) => [p.file, p.lines]), [['take-1.wav', [1]], ['take-2.wav', [2]]])
  const far = assemblePlan({ lines: [line(1, 10, 12), line(2, 15, 17)], segments: [{ file: 'take-1.wav', offset: 9, dur: 9, voiced: [[10.1, 11.9], [15.1, 16.8]] }] })
  assert.equal(far.pieces.length, 2)
})

test('a line with no take is named; a guide reading is never a take', () => {
  const state = { lines: [line(1, 10, 12), line(2, 20, 22)], segments: [{ file: 'take-1.wav', offset: 9, dur: 4, voiced: [[10.1, 11.9]] }] }
  assert.deepEqual(assemblePlan(state).missing, [2])
  const guide = { ...state, segments: [...state.segments, { file: 'draft-guide-2.wav', offset: 19, dur: 4, voiced: [[20.1, 21.9]] }] }
  assert.deepEqual(assemblePlan(guide).missing, [2])
  assert.match(boothProblems(guide).join('\n'), /draft-guide-2\.wav is a guide reading, never a take/)
})

test('the reading: pieces in order with the gap between them, and where each starts', () => {
  const plan = { pieces: [{ file: 'a.wav', offset: 0, from: 1, to: 2, lines: [1] }, { file: 'b.wav', offset: 0, from: 0, to: 0.5, lines: [2, 3] }] }
  const read = (_f, from, to) => new Float32Array(Math.round((to - from) * 48000)).fill(0.5)
  const { samples, at } = renderReading(plan, '/takes', { gapSec: 0.6, read })
  assert.equal(samples.length, Math.round((1 + 0.6 + 0.5) * 48000))
  assert.deepEqual(at, [{ lines: [1], at: 0, sec: 1 }, { lines: [2, 3], at: 1.6, sec: 0.5 }])
  assert.equal(samples[0], 0)          // faded in
  assert.equal(samples[48000 + 100], 0) // the gap is silent
})

test('guides are draft files: a draft-guide file as voice.file, and one named in the cut, are both caught', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-guide-'))
  const cfg = { voice: { file: join(dir, 'out', 'audio', 'draft-guide-l3.wav') }, paths: { output: join(dir, 'out') } }
  assert.equal(draftVoiceProblems({ config: cfg, root: dir }).length, 1)
  assert.equal(draftVoiceProblems({ config: {}, root: dir, raw: { media: { G: '/o/audio/draft-guide-l3.wav' } } }).length, 1)
})

test('yt voice assemble writes the reading and its report, and stops on a missing line unless --allow-missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-assemble-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'a', title: 'A', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  const { config } = loadConfig(dir)
  const audio = join(config.paths.output, 'audio')
  mkdirSync(audio, { recursive: true })
  mkdirSync(join(dir, 'voice', 'takes'), { recursive: true })
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6:sample_rate=48000', join(dir, 'voice', 'takes', 'take-1.wav')])
  const state = { version: 1, lines: [line(1, 1, 2.5), line(2, 3, 4.5), line(3, 30, 32)], segments: [{ file: 'take-1.wav', offset: 0.5, dur: 6, voiced: [[1.1, 2.4], [3.1, 4.4]] }] }
  writeFileSync(join(audio, 'booth.json'), JSON.stringify(state))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ beats: [{ voice: 'line 1' }, { voice: 'line 2' }, { voice: 'line 3' }] }))
  const cli = join(here, '..', 'voice.mjs')
  const stop = spawnSync('node', [cli, 'assemble'], { cwd: dir, encoding: 'utf8' })
  assert.equal(stop.status, 1)
  assert.match(stop.stderr, /1 line has no take:\n {2}3: line 3/)
  const ok = spawnSync('node', [cli, 'assemble', '--allow-missing'], { cwd: dir, encoding: 'utf8' })
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /2 of 3 lines from 1 takes, 1 pieces \(1 read in one run\)/)
  assert.ok(existsSync(join(audio, 'voice-assembled.wav')))
  const report = JSON.parse(readFileSync(join(audio, 'voice-assembled.json'), 'utf8'))
  assert.deepEqual(report.missing, [3])
  assert.deepEqual(report.pieces[0].lines, [1, 2])
  // a line edited in the cut after it was recorded stops it
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ beats: [{ voice: 'line 1' }, { voice: 'line two' }, { voice: 'line 3' }] }))
  const changed = spawnSync('node', [cli, 'assemble'], { cwd: dir, encoding: 'utf8' })
  assert.equal(changed.status, 1)
  assert.match(changed.stderr, /line 2 changed since it was recorded: "line 2" -> "line two"\nrecord it again, or reset it in the booth/)
})
