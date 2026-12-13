import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pictureFindings, pictureMeasure, pictureReport } from '../lib/picture.mjs'
import { lintDraft, lintLines } from '../lib/draft.mjs'

const targets = { onScreen: 2.4, reaction: 1.9, technical: 0.56 }
const lines = (text) => [{ text }]
const dry = 'The bot sends a command. ' + 'The tank rolls past the wall. '.repeat(20)

test('counts on-screen sentences once, reaction and technical words, with per-100 rates', () => {
  const c = pictureMeasure(lines('Wow, look here! They’re still running. The bot sends commands.'))
  assert.deepEqual(c, { words: 10, counts: { onScreen: 2, reaction: 1, technical: 2 }, per100: { onScreen: 20, reaction: 10, technical: 20 } })
  assert.deepEqual(pictureMeasure([]), { words: 0, counts: { onScreen: 0, reaction: 0, technical: 0 }, per100: { onScreen: 0, reaction: 0, technical: 0 } })
  assert.equal(pictureMeasure(lines('The model outputs data.')).counts.onScreen, 0)
  assert.equal(pictureMeasure(lines('There’s a wall here')).counts.onScreen, 1)
  assert.equal(pictureMeasure(lines('A wall. Look here. Watch it.')).counts.onScreen, 2)
})

test('warns on a dry draft, but only with targets and enough words', () => {
  const ids = (t) => pictureFindings(lines(dry), t).map((w) => w.id)
  assert.deepEqual(ids(targets), ['on-screen-low', 'reaction-low', 'technical-high'])
  assert.deepEqual(ids(null), [])
  assert.deepEqual(ids({ ...targets, minWords: 200 }), [])
  assert.deepEqual(pictureFindings(lines('Code.'), targets), [])
  assert.match(pictureReport(lines('Code.'), targets), /technical words 1 \(100 per 100, style 0.56\)/)
  assert.match(pictureReport(lines('Wow.')), /reaction words 1 \(100 per 100\)/)
})

test('near-target talk is quiet; thresholds and partial targets are respected', () => {
  const text = 'Wow, look here. Nice, they are running. The bot stops. ' + 'The tank rolls past the wall. '.repeat(15)
  assert.deepEqual(pictureFindings(lines(text), targets), [])
  assert.deepEqual(pictureFindings(lines(dry), { technical: 0.56, high: 4 }), [])
  const exact = lines('Look here. Wow. Code. ' + 'tank '.repeat(96))
  assert.equal(pictureMeasure(exact).words, 100)
  assert.deepEqual(pictureFindings(exact, { onScreen: 2, reaction: 2, technical: 0.5, high: 2 }), [])
  assert.deepEqual(pictureFindings(exact, { onScreen: 3, reaction: 3, technical: 0 }).map((w) => w.id), ['on-screen-low', 'reaction-low', 'technical-high'])
})

test('guide lint applies picture warnings without changing the lines', () => {
  const input = [{ n: 1, slug: 'fight', text: dry, slotStart: 0, slotEnd: 90 }]
  const before = structuredClone(input)
  assert.deepEqual(lintLines(input, { picture: targets }).filter((w) => /on-screen|reaction|technical/.test(w.id)).map((w) => w.id), ['on-screen-low', 'reaction-low', 'technical-high'])
  assert.deepEqual(input, before)
})

test('draft lint counts edited picks or suggested versions once, excluding silent and missing beats', () => {
  const draft = { version: 1, bankRead: [], beats: [
    { label: 'a', versions: [{ id: '1a', text: dry, bank: 'live', template: 'live', facts: ['f1'] }, { id: '1b', text: 'Wow! Look here.', bank: 'live', template: 'live', facts: ['f1'] }], suggest: '1b', picked: '1a', edited: dry, words: 'owner' },
    { label: 'silent', versions: [] },
    { label: 'gone', versions: [{ id: '3a', text: 'Wow! Look here.', bank: 'live', template: 'live', facts: ['f1'] }] },
  ] }
  const beats = [{ label: 'a', beat: 1, seconds: 90, room: 200, facts: [{ id: 'f1', text: 'a tank' }] }, { label: 'silent', beat: 2, seconds: 10, facts: [] }]
  const run = () => lintDraft({ draft, beats, bank: null, picture: targets }).filter((w) => /on-screen|reaction|technical/.test(w.id))
  const before = structuredClone(draft)
  assert.deepEqual(run().map((w) => w.id), ['on-screen-low', 'reaction-low', 'technical-high'])
  assert.deepEqual(draft, before)
  draft.beats[0].edited = 'Wow! Look here.'
  assert.deepEqual(run(), [])
  delete draft.beats[0].picked
  assert.deepEqual(run(), [])
})
