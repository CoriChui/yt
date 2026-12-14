import assert from 'node:assert/strict'
import { writeStamp } from '../../codex/lib/provenance.mjs'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { build } from '../../roughcut/build.mjs'
import { beatsSource } from '../lib/inputs.mjs'
import { storyboardInputsGate, voiceSourceGate } from '../lib/gates.mjs'
import { folder } from './lib/folder.mjs'

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const CUT = { name: 'v', sources: {}, beats: [{ label: 'one', placeholder: 5, voice: 'It built a city.' }, { label: 'two', placeholder: 4, voice: 'Then it broke.' }] }
const BRIEF = readFileSync(new URL('../../../templates/project/brief.md', import.meta.url), 'utf8').replace(/^## .*$/gm, '$&\n\nFilled in.')
const DRAFT = { beats: [{ label: 'one', versions: [{ id: '1a', text: 'It built a city.' }], picked: '1a', words: 'yes' }] }

// past the recording is not needed here: the beats are in cut.json and nothing was recorded
function video(t, { flow = {}, files = {}, voice } = {}) {
  const f = folder(t, { config: { ...(flow ? { flow } : {}), ...(voice ? { voice } : {}) } })
  f.put('video.json', { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, capture: 'final', paths: { output: f.output }, ...(flow ? { flow } : {}), ...(voice ? { voice } : {}) })
  for (const [p, v] of Object.entries({ 'cut.json': CUT, 'hook/outliers/outliers.md': 'x', 'brief.md': BRIEF, ...files })) f.put(p, v)
  f.env = { ...process.env, YT_PROJECT: '', HOME: f.base }
  f.yt = (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: f.root, encoding: 'utf8', env: f.env })
  f.checked = (more = {}) => {
    f.put('flow/data-check.json', { beats: beatsSource(f.root, f.config).hash, sources: ['x'], findings: [], ...more })
    writeStamp(join(f.root, 'flow/data-check.json'), { engine: 'codex', model: 'm', promptHash: 'h' })
  }
  f.gate = () => storyboardInputsGate(f.root, f.config)
  return f
}

async function said(fn) {
  const out = []
  const keep = [console.log, console.error]
  console.log = console.error = (...a) => out.push(a.join(' '))
  try { return { value: await fn(), text: out.join('\n') } } finally { [console.log, console.error] = keep }
}

test('a storyboard waits for the brief and the data check, and passes with both', (t) => {
  const f = video(t, { files: { 'brief.md': BRIEF.replace(/## The question[\s\S]*?(?=\n## )/, '## The question\n') } })
  assert.equal(f.gate().ok, false)
  assert.match(f.gate().message, /The question/)
  assert.match(f.gate().message, /beats were not checked against the data \(the yt:beat-checker agent/)
  f.put('brief.md', BRIEF)
  assert.doesNotMatch(f.gate().message, /The question/)
  f.checked({ findings: [{ level: 'wrong', beat: 'one' }] })
  assert.match(f.gate().message, /1 wrong claim/)
  f.checked()
  assert.deepEqual(f.gate(), { ok: true, message: null })
  f.put('cut.json', { ...CUT, beats: CUT.beats.slice(1) })
  assert.match(f.gate().message, /changed since the data check/)
})

test('a skipped brief and data check do not hold it back, and neither does anything with the flow off', (t) => {
  const f = video(t, { files: { 'brief.md': '', 'flow/baseline.json': { at: '2026-11-30T00:00:00Z', skipped: ['brief', 'data'], accepted: {}, lines: [] } } })
  assert.equal(f.gate().ok, true)
  assert.deepEqual(video(t, { flow: null, files: { 'brief.md': '' } }).gate(), { ok: true, message: null })
})

test('yt storyboard approve refuses by name, and records nothing', (t) => {
  const f = video(t)
  const r = f.yt('storyboard', 'approve', '--words', 'yes')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /not approved yet\. .*beat-checker/)
  assert.throws(() => f.read('storyboard/approvals.jsonl'))
  f.checked()
  assert.match(f.yt('storyboard', 'approve', '--words', 'yes').stderr, /make the storyboard with yt storyboard/, 'the check that was there before is next')
  const off = video(t, { flow: null, files: { 'brief.md': '' } })
  assert.match(off.yt('storyboard', 'approve', '--words', 'yes').stderr, /make the storyboard with yt storyboard/)
})

test('yt flow --json gives the beat checker its hash', (t) => {
  const f = video(t)
  const j = JSON.parse(f.yt('flow', '--json').stdout)
  assert.equal(j.beats.kind, 'cut')
  f.put('flow/data-check.json', { beats: j.beats.hash, sources: ['x'], findings: [] })
  assert.equal(f.gate().ok, true, JSON.stringify(f.gate()))
})

test('a final build refuses a line with no source before any step and names it by timeline time; a draft build warns', async (t) => {
  const f = video(t, { files: { 'voice-draft.json': DRAFT } })
  f.checked()
  f.approve(CUT)
  const at = { root: f.root, config: f.config, file: join(f.root, 'cut.json') }
  const fin = await said(() => build(at, { final: true }))
  assert.equal(fin.value, false)
  assert.match(fin.text, /1 voice line has no source: 0:05\.0 "two": "Then it broke\."/)
  assert.doesNotMatch(fin.text, /lint/)
  const draft = voiceSourceGate(f.root, CUT, { config: f.config })
  assert.equal(draft.ok, true)
  assert.match(draft.message, /Then it broke/)
})

test('free mode is held to the same source, the owner\'s words count, and baseline lines are left alone until they change', (t) => {
  const f = video(t, { voice: { mode: 'free' }, files: { 'voice-facts.json': { two: [{ id: 'f', text: 'well, then it broke, honestly', kind: 'owner' }] } } })
  const gate = (cut = CUT) => voiceSourceGate(f.root, cut, { config: f.config, final: true })
  assert.match(gate().message, /1 voice line has no source: 0:00\.0 "one"/)
  f.put('flow/baseline.json', { at: '2026-11-30T00:00:00Z', skipped: [], accepted: {}, lines: [{ label: 'one', line: 'It built a city.' }] })
  f.put('flow/state.json', { baselineOpen: true })
  assert.equal(gate().ok, false, 'the owner has not seen them yet')
  f.put('flow/state.json', { baselineOpen: false })
  assert.deepEqual(gate(), { ok: true, message: null })
  const changed = structuredClone(CUT)
  changed.beats[0].voice = 'It built a town.'
  assert.equal(gate(changed).ok, false)
  assert.equal(voiceSourceGate(f.root, changed, { config: { ...f.config, flow: undefined }, final: true }).ok, true)
})

test('a draft that cannot be read stops a final build and only warns otherwise', async (t) => {
  const f = video(t, { files: { 'voice-draft.json': '{' } })
  f.approve(CUT)
  const r = await said(() => build({ root: f.root, config: f.config, file: join(f.root, 'cut.json') }, { final: true }))
  assert.equal(r.value, false)
  assert.match(r.text, /could not be checked: .*voice-draft\.json/)
})

test('a night pick is a source for a final build and is named; the owner\'s pick on the beat wins over it', (t) => {
  const v = (id, text) => ({ id, text, template: 't', bank: 'b', facts: [] })
  const draft = { beats: [DRAFT.beats[0], { label: 'two', versions: [v('2a', 'Then it broke.'), v('2b', 'It broke.')], night: { picked: '2a', words: 'w', night: '/n', at: 'x' } }] }
  const f = video(t, { files: { 'voice-draft.json': draft } })
  const gate = () => voiceSourceGate(f.root, CUT, { config: f.config, final: true })
  assert.equal(gate().ok, true)
  assert.match(gate().message, /1 voice line is a night pick/)
  draft.beats[1].picked = '2b'
  draft.beats[1].words = 'this one'
  f.put('voice-draft.json', draft)
  assert.equal(gate().ok, false, 'the owner picked another version: the night line has no source now')
})
