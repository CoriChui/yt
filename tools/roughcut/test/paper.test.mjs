import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { cutHash } from '../lib/cut-hash.mjs'
import { readCut } from '../lib/cut.mjs'
import { paperEdit } from '../lib/paper.mjs'
import { fmtTimeline, timelineStarts } from '../lib/timeline.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const sample = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)

test('the paper edit lists every beat at the times lint gives, under its scene', () => {
  const md = paperEdit(sample, { config })
  const starts = timelineStarts(readCut(sample, { config }))
  sample.beats.forEach((b, i) => assert.ok(md.includes(`**${fmtTimeline(starts[i].start)}**`) && md.includes(`beat ${i + 1} "${b.label}"`), `beat ${i + 1}`))
  assert.match(md, /^## S01$/m)
  assert.match(md, /It counts down, one second at a time\./)
  assert.match(md, new RegExp(`${sample.beats.length} beats, ${fmtTimeline(starts.at(-1).end).replace('.', '\\.')}`))
  assert.ok(md.includes(cutHash(sample).slice(0, 8)), 'the header names the cut hash the approval uses')
})

test('a fast beat shows its timeline length, a placeholder says so, decisions and verify status show', () => {
  const cut = { ...sample, beats: [
    { label: 'Fast', src: 'A', in: 10, dur: 4, speed: 2, voice: 'Quick.', evidence: 'footage', decisions: ['D2'] },
    { label: 'Later', placeholder: 3, note: 'the bell rings here' },
  ] }
  const md = paperEdit(cut, { config, verify: [{ beat: 1, label: 'Fast', src: 'A', status: 'ok' }] })
  assert.match(md, /beat 1 "Fast" \(2\.0 s\): A 0:10 at 2x, footage\. Decisions D2\. Verify: ok\./)
  assert.match(md, /beat 2 "Later" \(3\.0 s\): placeholder \(the bell rings here\)/)
  assert.match(md, /> \(no voice line\)/)
})

test('a verify row shows only on the beat it was made for: number, label and source must match', () => {
  const cut = { ...sample, beats: [
    { label: 'One', src: 'A', in: 0, dur: 2, evidence: 'footage' },
    { label: 'Two', src: 'A', in: 4, dur: 2, evidence: 'footage' },
  ] }
  const verify = [{ beat: 1, label: 'Two', src: 'A', status: 'missing' }, { beat: 2, label: 'Two', src: 'C', status: 'ok' }, { beat: 1, label: 'One', src: 'A', status: 'ok' }]
  const md = paperEdit(cut, { config, verify })
  assert.match(md, /beat 1 "One" .*Verify: ok\./)
  assert.doesNotMatch(md, /Verify: missing/, 'a row for a beat that moved shows nowhere')
  assert.doesNotMatch(md.split('\n').find(l => l.includes('beat 2 "Two"')), /Verify/, 'another source: no status')
})

test('the header names the fingerprint with the motion list in it', () => {
  const motion = { shots: [{ name: 'title', composition: 'Card', beat: 3, props: { lines: [{ text: 'x' }] } }] }
  assert.ok(paperEdit(sample, { config, motion }).includes(cutHash(sample, { motion }).slice(0, 8)))
})

test('the cut hash follows what the viewer sees and hears, not notes or formatting', () => {
  const h = cutHash(sample)
  assert.equal(cutHash(JSON.parse(JSON.stringify(sample, null, 4))), h)
  const noted = structuredClone(sample)
  noted.beats[0].note = 'a different note'
  noted.beats[0].label = 'Renamed'
  assert.equal(cutHash(noted), h)
  const voiced = structuredClone(sample)
  voiced.beats[1].voice = 'Something else.'
  assert.notEqual(cutHash(voiced), h)
  const moved = structuredClone(sample)
  moved.beats[0].in = 0.5
  assert.notEqual(cutHash(moved), h)
})

test('an empty cut is refused with a plain message', () => {
  assert.throws(() => paperEdit({ ...sample, beats: [] }, { config }), /the cut list has no beats/)
})

const yt = join(here, '..', '..', 'yt', 'yt.mjs')
test('yt cut paper writes paper-edit.md, and a broken cut file gets a plain error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-paper-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(sample))
  const run = () => spawnSync(process.execPath, [yt, 'cut', 'paper'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  const ok = run()
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(readFileSync(join(dir, 'paper-edit.md'), 'utf8'), /^# Paper edit: Sample rough cut/)
  writeFileSync(join(dir, 'cut.json'), '{ not json')
  const bad = run()
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /could not read the cut list/)
})
