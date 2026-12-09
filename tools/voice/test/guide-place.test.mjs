// Guide voice placement and mix (lib/guide-place.mjs, guide.mjs). The fixture is six lines an animated story night
// (what-if-boss-ai, 2026-12-08) placed by hand: the rule must give the same starts.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { guideMix } from '../guide.mjs'
import { guideSlots, mixArgs, placeLines, placementProblems } from '../lib/guide-place.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const night = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'guide-night-lines.json'), 'utf8')).lines
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const { config: base } = loadConfig(null)

test('the night\'s lines land where the lead put them by hand, the first at 0 with no gap', () => {
  const placed = placeLines(night)
  assert.deepEqual(placed.map((l) => l.start), night.map((l) => l.at))
  assert.equal(placed[0].start, 0)
  assert.ok(placed.every((l) => l.late === 0 && l.over === 0))
  assert.deepEqual(placementProblems(placed), [])
})

test('a line never starts before the one before it ends plus the gap, and an overrun is measured', () => {
  const placed = placeLines([
    { n: 1, label: 'A', slotStart: 0, slotEnd: 2, sec: 2.5 },
    { n: 2, label: 'B', slotStart: 2, slotEnd: 5, sec: 1 },
    { n: 3, label: 'C', slotStart: 5, slotEnd: 6, sec: 1 },
  ], { gapSec: 0.2 })
  assert.deepEqual(placed.map((l) => [l.start, l.end, l.late, l.over]), [[0, 2.5, 0, 0.5], [2.7, 3.7, 0.7, 0], [5, 6, 0, 0]])
  const said = placementProblems(placed)
  assert.equal(said.length, 2)
  assert.match(said[0], /^beat 1 "A" at 0\.0 s: 2\.50 s line in a 2\.00 s slot, runs 0\.50 s past its slot/)
  assert.match(said[1], /^beat 2 "B" at 2\.7 s: .*starts 0\.70 s late/)
})

test('the slot of a voiced beat runs to the end of its voiceSpan; voiceAt moves its start', () => {
  const raw = {
    name: 'c', fps: 30, media: {},
    beats: [
      { label: 'S01-01', placeholder: 2, voice: 'One.' },
      { label: 'S01-02', placeholder: 3, voice: 'Two runs on.', voiceSpan: 1, voiceAt: 0.5 },
      { label: 'S01-03', placeholder: 1 },
      { label: 'S01-04', placeholder: 2 },
    ],
  }
  const slots = guideSlots(raw, readCut(raw, { config: base }))
  assert.deepEqual(slots.map((s) => [s.n, s.slotStart, s.slotEnd]), [[1, 0, 2], [2, 2.5, 6]])
})

test('the mix is one ffmpeg run with -nostdin, every line an input argument, delayed to its start, padded to the cut', () => {
  const args = mixArgs([{ file: '/a.wav', start: 0 }, { file: '/b.wav', start: 4.2 }], '/out.wav', { totalSec: 10 })
  assert.equal(args[0], '-nostdin')
  assert.deepEqual(args.filter((a, i) => args[i - 1] === '-i'), ['/a.wav', '/b.wav'])
  const graph = args[args.indexOf('-filter_complex') + 1]
  assert.match(graph, /\[0:a\][^;]*adelay=0:all=1\[a0\]/)
  assert.match(graph, /\[1:a\][^;]*adelay=4200:all=1\[a1\]/)
  assert.match(graph, /amix=inputs=2:normalize=0[^;]*apad=whole_dur=10\.000\[out\]/)
})

test('yt voice guide reads, places and mixes the cut into one wav with a report', { skip: !hasFfmpeg && 'no ffmpeg' }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-guide-mix-')))
  const config = { ...base, paths: { ...base.paths, output: path.join(dir, 'out') } }
  const raw = { name: 'c', fps: 30, media: {}, beats: night.slice(0, 3).map((l, i, all) => ({ label: l.slug, placeholder: Math.round(((all[i + 1]?.slotStart ?? l.slotEnd) - l.slotStart) * 30) / 30, voice: l.text })) }
  const python = path.join(dir, 'python')
  fs.writeFileSync(python, '')
  // the fake guide writes a real 1 s tone per line; the real ffmpeg converts and mixes them
  const run = async (spec) => {
    const listFile = spec.args.find((a) => a.endsWith('lines.json'))
    const outDir = spec.args[spec.args.indexOf(listFile) + 1]
    const index = {}
    for (const l of JSON.parse(fs.readFileSync(listFile, 'utf8')).lines) {
      const file = `g-${l.slug}.wav`
      spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', path.join(outDir, file)])
      index[l.slug] = { file, dur: 1 }
    }
    fs.writeFileSync(path.join(outDir, 'guides.json'), JSON.stringify(index))
    return []
  }
  const r = await guideMix({ root: dir, config, raw }, { guide: { python, run } })
  assert.equal(path.basename(r.wav), 'draft-guide-mix.wav', 'a draft- name, so the draft voice check keeps it out of a final')
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', r.wav], { encoding: 'utf8' })
  assert.ok(Math.abs(Number(probe.stdout) - r.totalSec) < 0.05, `the wav is as long as the cut (${probe.stdout.trim()} vs ${r.totalSec})`)
  const report = JSON.parse(fs.readFileSync(r.report, 'utf8'))
  assert.deepEqual(report.lines.map((l) => l.start), [0, 4.2, 8.6])
  assert.deepEqual(r.problems, [])
})
