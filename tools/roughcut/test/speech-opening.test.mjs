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

test('Agent Devlog: a greeting in the first beat is a warning that names the beat and the problem', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const r = analyzeStory(cutWith('Hey guys, I built a city.'), storyOptions(config))
    const h = hits(r)
    assert.equal(h.length, 1)
    assert.equal(h[0].level, 'warn')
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

test("Agent Devlog: the owner's spoken sample raises no speech warning", () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const sample = "Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice especially the helicopter station right there and we can also drive in the city so I'm driving it right now look and just look at all the textures it's crazy how AI can handle all this so let's try to build an even more beautiful city and see when it gets stuck."
    const r = analyzeStory(cutWith(sample), storyOptions(config))
    assert.deepEqual(hits(r), [])
    assert.deepEqual(later(r), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: a subscribe ask, "in this video" and a sponsor mention are each named as warnings', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const found = (text) => hits(analyzeStory(cutWith(text), storyOptions(config)))
    assert.match(found('Like and subscribe, I built a city.')[0].detail, /subscribe/)
    assert.match(found('In this video I build a city.')[0].detail, /in-this-video/)
    assert.match(found('This video is sponsored by a tool. I built a city.')[0].detail, /sponsor/)
    for (const f of found('In this video I build a city.')) assert.equal(f.level, 'warn')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('Agent Devlog: reaction words, a question first and a long word count raise nothing; a very long first line warns', () => {
  const dir = video()
  try {
    const { config } = loadConfig(dir)
    const words = (n) => Array.from({ length: n }, () => 'word').join(' ') + '.'
    assert.deepEqual(hits(analyzeStory(cutWith('Bro, wait, can AI build a city? I tried.'), storyOptions(config))), [])
    assert.deepEqual(hits(analyzeStory(cutWith(words(80)), storyOptions(config))), [])
    const r = hits(analyzeStory(cutWith(words(200)), storyOptions(config)))
    assert.equal(r.length, 1)
    assert.equal(r[0].level, 'warn')
    assert.match(r[0].detail, /long-opening/)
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

// Owner pick 2026-11-18: stock phrases after the opening window are a warning.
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

test('the story channel gets no speech-banned finding', () => {
  const cut = cutWith('I built a city.', 'Without further ado, it runs.')
  cut.beats[0].dur = 25
  assert.deepEqual(later(analyzeStory(cut, {})), [])
})
