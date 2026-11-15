// The scenes' own item schedule (itemTimes) is what QA reads: it must agree with the schedule revealPlan plays.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { revealPlan as cardPlan } from '../hf/Card/scene.mjs'
import { revealPlan as deckPlan } from '../hf/Deck/scene.mjs'
import { revealPlan as linesPlan } from '../hf/Lines/scene.mjs'
import { revealPlan as notesPlan } from '../hf/Notes/scene.mjs'
import { hfItemTimes } from '../lib/hf-times.mjs'

const near = (a, b) => assert.equal(a.length, b.length) || a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${x} vs ${b[i]}`))

test('Card: line starts are the first word of each line in revealPlan', () => {
  const props = { heading: 'A heading', lines: [{ text: 'one two' }, { text: 'three', at: 2.5 }, { text: 'four' }], step: 0.5 }
  const got = hfItemTimes('Card', props)
  assert.equal(got.key, 'lines')
  const firstWords = cardPlan(props).words.slice(2)
  near(got.times, [firstWords[0].at, firstWords[2].at, firstWords[3].at])
})

test('Lines: a line with voice times starts at the voice, not at 0.25 plus a step', () => {
  const props = { lines: [{ text: 'alpha beta' }, { text: 'gamma delta' }], times: [{ word: 'alpha', at: 1.2 }, { word: 'beta', at: 1.5 }, { word: 'gamma', at: 3.1 }, { word: 'delta', at: 3.4 }] }
  const got = hfItemTimes('Lines', props)
  const words = linesPlan(props).words
  near(got.times, [words[0].at, words[2].at])
  assert.ok(got.times[1] > 2.5, `the voice start, not ${0.25 + 0.8}`)
})

test('Deck: the first card is 0 and a card that would come before the one ahead is pushed after it', () => {
  const props = { cards: [{ title: 'a' }, { title: 'b', at: 3 }, { title: 'c', at: 2 }] }
  const got = hfItemTimes('Deck', props)
  near(got.times, deckPlan(props).marks.map(m => m.at))
  assert.equal(got.times[0], 0)
  assert.ok(got.times[2] > got.times[1], 'pushed after the card before')
})

test('Notes: a sheet with no at lands 0.2 s plus 0.8 s a sheet', () => {
  const props = { pages: [{ lines: ['x'] }, { lines: ['y'], at: 5 }, { lines: ['z'] }] }
  near(hfItemTimes('Notes', props).times, notesPlan(props).marks.filter(m => m.what === 'sheet').map(m => m.at))
})

test('a scene with no item schedule gives null', () => {
  assert.equal(hfItemTimes('Picture', { image: 'a.png' }), null)
  assert.equal(hfItemTimes('Lines', {}), null)
})
