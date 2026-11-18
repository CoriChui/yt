// The opening-speech check: a text is refused for a greeting, a question first, a banned phrase, a reaction word or too many words for the window.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { loadChannelLayer } from '../lib/channel.mjs'
import { openingLimit, openingProblems } from '../lib/speech.mjs'

const opening = loadChannelLayer('agent-devlog').layer.speech.opening
const ids = text => openingProblems(text, opening).map(p => p.id)

// The hook the owner picked on 2026-11-18, as written, slot included.
const CANT_PARK = 'I\'ve never built a city. I can barely park a car. So I typed one sentence into an AI, "build a GTA 6-style city", and it built me this. Streets, towers, [real detail]. I\'m driving it right now. Next round, the sentence gets harder. Then harder. Let\'s see where it gives out.'

test('the model hook cant-park has no problem', () => {
  assert.deepEqual(openingProblems(CANT_PARK, opening), [])
})

test('the word limit is the hook pace over the window', () => {
  assert.equal(openingLimit(opening), 66)
  assert.equal(openingLimit({ windowSec: 20, hookWpmMax: 180 }), 60)
})

test('a greeting is refused', () => {
  for (const t of ['Hey guys, today I built a city.', 'Hello everyone. I built a city.', 'Welcome to the channel. I built a city.', 'Hi everyone, I built a city.', "What's up. I built a city."]) {
    assert.ok(ids(t).includes('greeting'), t)
  }
})

test('a greeting word inside another word is not a greeting', () => {
  assert.deepEqual(ids('The shell helloworld program ran. I built a city.'), [])
})

test('"in this video" and "in today\'s video" are banned phrases', () => {
  assert.ok(ids('In this video I build a city.').includes('banned-phrase'))
  assert.ok(ids('In today\'s video I build a city.').includes('banned-phrase'))
  assert.ok(ids('In today’s video I build a city.').includes('banned-phrase'))
})

test('the rest of the ban list and the "it\'s not X, it\'s Y" pattern are refused', () => {
  for (const t of ['Without further ado, a city.', "It's worth noting that I built a city.", 'And honestly? It works.', 'The result? A city.', "It's not a toy, it's a city.", "It’s not luck, it’s a rule."]) {
    assert.ok(ids(t).includes('banned-phrase'), t)
  }
})

test('a first sentence that is a question is refused; a later question is fine', () => {
  assert.ok(ids('Can an AI build a city? I typed one sentence to find out.').includes('question-first'))
  assert.deepEqual(ids('I typed one sentence. Did it build a city? Yes.'), [])
})

test('a reaction word is refused', () => {
  for (const t of ['Bro, it built a city.', 'Wait, it built a city.', 'Whoa. It built a city.']) assert.ok(ids(t).includes('reaction-word'), t)
  assert.deepEqual(ids('The brother built a city. I await the result.'), [])
  for (const t of ['It built a city, bro.', 'It works! Wait! It works?', 'Whoa, it built a city.']) assert.ok(ids(t).includes('reaction-word'), t)
})

test('a reaction word used as a plain word is not refused', () => {
  for (const t of ['We wait for the build.', 'I sit and wait while it builds.', 'So I wait. It builds a city.']) assert.deepEqual(ids(t), [], t)
})

test('more words than the window holds at the hook pace is refused, naming the count', () => {
  const long = Array.from({ length: 70 }, () => 'word').join(' ') + '.'
  const p = openingProblems(long, opening)
  assert.deepEqual(p.map(x => x.id), ['too-many-words'])
  assert.match(p[0].detail, /70/)
  assert.match(p[0].detail, /66/)
  assert.deepEqual(ids(Array.from({ length: 66 }, () => 'word').join(' ') + '.'), [])
})

test('every problem has an id and a plain detail', () => {
  for (const p of openingProblems('Hey guys. In this video, bro.', opening)) {
    assert.equal(typeof p.id, 'string')
    assert.ok(p.detail.length > 10)
    assert.ok(!p.detail.includes('\u2014'))
  }
})

test('no speech section means no check', () => {
  assert.deepEqual(openingProblems('Hey guys, in this video, bro?', null), [])
  assert.deepEqual(openingProblems('Hey guys', undefined), [])
})

test('the gta6 hook file, when it is on this machine, passes (read only)', { skip: !process.env.YT_GTA6_CANDIDATES }, () => {
  const doc = JSON.parse(readFileSync(process.env.YT_GTA6_CANDIDATES, 'utf8'))
  const c = doc.candidates.find(x => x.id === 'cant-park')
  assert.deepEqual(openingProblems(c.sentence, opening), [])
})
