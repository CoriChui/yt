// The opening-speech check in the story check: on for Agent Devlog, off for the story channel and for a config with no speech section.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { analyzeStory, storyOptions, STORY_RULES } from '../lib/story.mjs'

const beat = (o) => ({ type: 'footage', src: 'A', in: 0, dur: 10, shows: 'artifact', ...o })
const cutWith = (first, second = 'It ran, so we kept it.') => ({
  story: { artifact: 'a city', use: 'drive it', claim: 'one sentence builds it' },
  beats: [beat({ label: 'a', voice: first, goal: true, peak: 'reveal' }), beat({ label: 'b', voice: second })],
})
const video = (channel) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-speech-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 's', title: 'S', pitch: { id: 'p' }, ...(channel ? { channel } : {}), paths: { outputBase: path.join(dir, 'out') } }))
  return dir
}
const hits = (result) => result.findings.filter((f) => f.rule === 'speech-opening')

test('speech-opening is a known story rule id', () => {
  assert.ok(STORY_RULES.includes('speech-opening'))
})

test('Agent Devlog: a greeting in the first beat is an error that names the beat and the problem', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const r = analyzeStory(cutWith('Hey guys, I built a city.'), storyOptions(config))
    const h = hits(r)
    assert.equal(h.length, 1)
    assert.equal(h[0].level, 'error')
    assert.match(h[0].detail, /greeting/)
    assert.equal(h[0].beats[0].n, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: a clean opening raises nothing, and a greeting after the window is left alone', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    assert.deepEqual(hits(analyzeStory(cutWith("I've never built a city. I can barely park a car."), storyOptions(config))), [])
    const late = { story: cutWith('x').story, beats: [beat({ label: 'a', dur: 30, voice: 'I built a city.', goal: true, peak: 'reveal' }), beat({ label: 'b', voice: 'Hey guys, welcome back.' })] }
    assert.deepEqual(hits(analyzeStory(late, storyOptions(config))), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: a reaction word, a question first and a banned phrase are each named', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const detail = (text) => hits(analyzeStory(cutWith(text), storyOptions(config))).map((h) => h.detail).join(' | ')
    assert.match(detail('Bro, I built a city.'), /reaction-word/)
    assert.match(detail('Can AI build a city? I tried.'), /question-first/)
    assert.match(detail('In this video I build a city.'), /banned-phrase/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: too many words in the window is an error; a beat that runs past the window counts only its share', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const words = (n) => Array.from({ length: n }, () => 'word').join(' ') + '.'
    // 80 words in a 10 s beat that starts at 0: all 80 inside the 20 s window
    assert.match(hits(analyzeStory(cutWith(words(80)), storyOptions(config)))[0].detail, /too-many-words/)
    // the same 80 words spread over a 40 s beat: half fall inside the window, 40 <= 66
    const slow = { story: cutWith('x').story, beats: [beat({ label: 'a', dur: 40, voice: words(80), goal: true, peak: 'reveal' })] }
    assert.deepEqual(hits(analyzeStory(slow, storyOptions(config))), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the story channel and a config with no speech section get no speech-opening finding', () => {
  const dir = video('story')
  try {
    const { config } = loadConfig(dir)
    assert.equal(config.speech, undefined)
    assert.deepEqual(hits(analyzeStory(cutWith('Hey guys, in this video, bro?'), storyOptions(config))), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  assert.deepEqual(hits(analyzeStory(cutWith('Hey guys, in this video, bro?'), {})), [])
})

// Owner pick 2026-11-18: banned phrases stay an error in the opening and become a warning in the rest of the script.
const later = (result) => result.findings.filter((f) => f.rule === 'speech-banned')

test('speech-banned is a known story rule id', () => {
  assert.ok(STORY_RULES.includes('speech-banned'))
})

test('Agent Devlog: a banned phrase after the opening window is a warning that names the beat', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const cut = cutWith('I built a city from one sentence.', 'The result? It held up.')
    cut.beats[0].dur = 25
    const r = analyzeStory(cut, storyOptions(config))
    const w = later(r)
    assert.equal(w.length, 1)
    assert.equal(w[0].level, 'warn')
    assert.match(w[0].detail, /the result\?/i)
    assert.equal(w[0].beats[0].n, 2)
    assert.deepEqual(hits(r), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: a banned phrase inside the window stays an opening error, not a second warning', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const r = analyzeStory(cutWith('In this video I build a city.'), storyOptions(config))
    assert.equal(hits(r).length, 1)
    assert.deepEqual(later(r), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the story channel gets no speech-banned finding', () => {
  const cut = cutWith('I built a city.', 'Without further ado, it runs.')
  cut.beats[0].dur = 25
  assert.deepEqual(later(analyzeStory(cut, {})), [])
})
