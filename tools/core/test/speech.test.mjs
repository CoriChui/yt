// The opening-speech check: a text gets a warning for a greeting, a subscribe ask, "in this video", a sponsor mention
// or an opening that runs much longer than the window. It never refuses; the caller decides how to show a warning.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadChannelLayer } from '../lib/channel.mjs'
import { openingProblems, spokenSeconds } from '../lib/speech.mjs'

const opening = loadChannelLayer('agent-devlog').layer.speech.opening
const ids = text => openingProblems(text, opening).map(p => p.id)

// The owner's own spoken sample, 2026-11-18, one take, as they said it. It is the target sound and must raise nothing.
const OWNER_SAMPLE = "Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice especially the helicopter station right there and we can also drive in the city so I'm driving it right now look and just look at all the textures it's crazy how AI can handle all this so let's try to build an even more beautiful city and see when it gets stuck."

test("the owner's spoken sample raises no warning", () => {
  assert.deepEqual(openingProblems(OWNER_SAMPLE, opening), [])
})

test('the old reaction, question and word-cap checks are gone', () => {
  for (const t of ['Bro, it built a city.', 'Wait, it built a city.', 'Whoa. It built a city.', 'Can an AI build a city? I tried.', 'Honestly? It built a city.']) assert.deepEqual(ids(t), [], t)
  assert.deepEqual(ids(Array.from({ length: 70 }, () => 'word').join(' ') + '.'), [])
})

test('a greeting warns', () => {
  for (const t of ['Hey guys, today I built a city.', 'Hello everyone. I built a city.', 'Welcome to the channel. I built a city.', 'Hi everyone, I built a city.', "What's up. I built a city."]) {
    assert.ok(ids(t).includes('greeting'), t)
  }
})

test('a greeting word inside another word is not a greeting', () => {
  assert.deepEqual(ids('The shell helloworld program ran. I built a city.'), [])
})

test('a subscribe ask warns', () => {
  for (const t of ['Smash that like button and I built a city.', 'Like and subscribe, then watch a city.', "Don't forget to subscribe. I built a city."]) {
    assert.ok(ids(t).includes('subscribe'), t)
  }
})

test('"in this video" and "in today\'s video" warn', () => {
  assert.ok(ids('In this video I build a city.').includes('in-this-video'))
  assert.ok(ids("In today's video I build a city.").includes('in-this-video'))
  assert.ok(ids('In today’s video I build a city.').includes('in-this-video'))
})

test('a sponsor mention warns', () => {
  for (const t of ['This video is sponsored by a tool. I built a city.', 'Thanks to our sponsor, I built a city.', 'Use my code CITY for a discount, I built a city.']) {
    assert.ok(ids(t).includes('sponsor'), t)
  }
})

test('an opening much longer than the window warns, naming the seconds', () => {
  const long = Array.from({ length: 200 }, () => 'word').join(' ') + '.'
  const p = openingProblems(long, opening)
  assert.deepEqual(p.map(x => x.id), ['long-opening'])
  assert.match(p[0].detail, /60 s/)
  assert.match(p[0].detail, new RegExp(`${opening.longSec} s`))
  assert.deepEqual(ids(Array.from({ length: 140 }, () => 'word').join(' ') + '.'), [])
})

test('the long-opening threshold is named in the config and sits above the window', () => {
  assert.equal(typeof opening.longSec, 'number')
  assert.ok(opening.longSec > opening.windowSec)
  assert.equal(spokenSeconds(100, opening), 30)
})

test('every problem has an id and a plain detail', () => {
  for (const p of openingProblems('Hey guys. In this video, like and subscribe, our sponsor.', opening)) {
    assert.equal(typeof p.id, 'string')
    assert.ok(p.detail.length > 10)
    assert.ok(!p.detail.includes(String.fromCharCode(8212)))
  }
})

test('no speech section means no check', () => {
  assert.deepEqual(openingProblems('Hey guys, in this video, bro?', null), [])
  assert.deepEqual(openingProblems('Hey guys', undefined), [])
})

// The roguelike episode's real opening (2026-12-04): lost 31% of viewers by 0:16 (owner, 2026-12-08)
test('a recap of an earlier episode and a word that runs down the subject warn', () => {
  const ep2 = "In the previous episode, we focused on reverse engineering. This time, we turned it into a full-blown survival game. This is Keen, a game from 1986. Honestly, it's boring."
  assert.deepEqual(ids(ep2), ['recap', 'negative'])
  for (const t of ['Last time, the agent built a city.', 'If you missed part one, here it is.', 'As you saw in the last video, it broke.']) assert.ok(ids(t).includes('recap'), t)
  for (const t of ['This game is so dull.', 'The old city looked ugly.', 'Honestly, it sucks.']) assert.ok(ids(t).includes('negative'), t)
  const p = openingProblems(ep2, opening)
  assert.match(p[0].detail, /previous episode/)
  assert.match(p[1].detail, /boring/)
})

test('an opening on the result, and words that only contain the list words, raise no recap or negative warning', () => {
  for (const t of ['This is a brand new game, but it moves exactly like a cartridge from 1986.', 'The drill dug a tunnel.', 'It played the last level first.', 'Sucksess is not a word.']) {
    const got = ids(t).filter(id => id === 'recap' || id === 'negative')
    assert.deepEqual(got, [], t)
  }
})

test('a channel config with no recap or negative lists runs neither check', () => {
  const { recapPhrases, negativeWords, ...rest } = opening
  assert.deepEqual(openingProblems('In the previous episode it was boring.', rest), [])
})

test('termsOf adds the project words as terms, strings and { word, plain } alike', async () => {
  const { termsIn, termsOf, termDetail } = await import('../lib/speech.mjs')
  const t = termsOf({ terms: [{ say: 'tank', not: ['panzer'] }], projectWords: ['showdown', { word: 'auto-send timer', plain: 'countdown' }, {}] })
  assert.equal(t.length, 3)
  const hit = termsIn('The showdown starts and the auto-send timer runs out. A panzer.', t)
  assert.deepEqual(hit.map((x) => x.said), ['panzer', 'showdown', 'auto-send timer'])
  assert.deepEqual(hit.map((x) => Boolean(x.project)), [false, true, true])
  assert.match(termDetail(hit[2]), /project word.*say "countdown"/)
  assert.match(termDetail(hit[1]), /say what it is in plain words/)
  assert.match(termDetail(hit[0]), /is "tank" in this video/)
  assert.deepEqual(termsOf(undefined), [])
})
