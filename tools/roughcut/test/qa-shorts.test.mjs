// The Shorts QA rules (lib/qa-shorts.mjs).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { checkCornerText, checkMediaOrigin, checkNoSynthetic, shortReading } from '../lib/qa-shorts.mjs'
import { RULES, isNeverWaivable } from '../lib/qa-waivers.mjs'

const { config: base } = loadConfig(null)

test('shorts-no-watermark: media under raw passes, a file in Downloads fails, named on the beat that plays it', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-shorts-')))
  const config = { ...base, paths: { ...base.paths, output: path.join(root, 'out') } }
  fs.mkdirSync(path.join(root, 'raw'))
  const raw = { media: { A: 'raw/session.mp4', B: path.join(root, 'out', 'focus', 'x.mp4'), C: '~/Downloads/clip.mp4' }, beats: [{ src: 'A' }, { src: 'C' }] }
  const r = checkMediaOrigin(raw, { root, config })
  assert.equal(r.length, 1)
  assert.equal(r[0].beat, 2)
  assert.equal(r[0].severity, 'error')
  assert.match(r[0].evidence, /^media "C" is .*Downloads\/clip\.mp4, outside raw, casts, voice and the output folder; a Short uses only the original recordings and renders from real code$/)
  // a stack bottom counts as playing it
  const s = checkMediaOrigin({ media: { C: '/elsewhere/c.mp4' }, beats: [{ src: 'A' }, { src: 'A', frame: { mode: 'stack', bottom: { src: 'C' } } }] }, { root, config })
  assert.equal(s[0].beat, 2)
  // a folder named raw-ish next to raw does not count
  assert.equal(checkMediaOrigin({ media: { A: 'rawish/a.mp4' }, beats: [] }, { root, config }).length, 1)
})

test('shorts-no-watermark: a platform word in a corner warns', () => {
  const r = checkCornerText([{ beat: 2, t: 3.25, corner: 'bottom right', text: '@someone TikTok' }, { beat: 1, t: 0, corner: 'top left', text: 'ROOM 1' }], base)
  assert.deepEqual(r, [{ beat: 2, rule: 'shorts-no-watermark', severity: 'warn', t: 3.25, evidence: '"tiktok" in the bottom right corner at 3.3 s: a platform\'s watermark?' }])
})

test('shorts-no-synthetic: a piece with a clone sidecar fails; clone false or no sidecar passes; no reading is fine', () => {
  const files = { '/s/voice.json': { clone: false }, '/s/p1.json': { clone: true } }
  const exists = (f) => f in files
  const read = (f) => files[f]
  assert.deepEqual(checkNoSynthetic({ voiceFile: '/s/voice.wav', pieces: ['/s/p2.wav'], exists, read }), [])
  const r = checkNoSynthetic({ voiceFile: '/s/voice.wav', pieces: ['/s/p1.loud.wav'], exists, read })
  assert.deepEqual(r.map(f => [f.rule, f.severity, f.evidence]), [['shorts-no-synthetic', 'error', "the Short's reading uses /s/p1.loud.wav, a cloned voice; a Short is the owner's own voice only"]])
  assert.deepEqual(checkNoSynthetic({}), [])
})

test('the Short reading is voice.file and the pieces of voice.json next to the list', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-shorts-v-')))
  const dir = path.join(root, 'shorts', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify({ pieces: [{ file: 'take-1.wav' }] }))
  const r = shortReading({ root, config: { ...base, voice: { file: 'shorts/demo/voice.wav' } }, file: path.join(dir, 'cut.json') })
  assert.deepEqual(r, { voiceFile: path.join(dir, 'voice.wav'), pieces: [path.join(dir, 'take-1.wav')] })
  assert.deepEqual(shortReading({ root, config: { ...base, voice: { file: null } }, file: path.join(root, 'shorts', 'none', 'cut.json') }), { voiceFile: null, pieces: [] })
})

test('the Shorts rules are known to the waiver check; a cloned voice can never be waived', () => {
  for (const r of ['shorts-no-watermark', 'shorts-no-synthetic']) assert.ok(RULES.includes(r), r)
  assert.equal(isNeverWaivable('shorts-no-synthetic'), true)
  assert.equal(isNeverWaivable('shorts-no-watermark'), false)
  const skill = fs.readFileSync(new URL('../../../skills/video-qa/SKILL.md', import.meta.url), 'utf8')
  for (const r of ['shorts-no-watermark', 'shorts-no-synthetic']) assert.ok(skill.includes(`\`${r}\``), r)
})
