// The packaging file of a Short (shorts/<name>/packaging.json): the description it makes and the rules it is held to.
// The same text rules as the long video's packaging (private words, em-dash, stock phrases), the disclosure answer,
// and the shape the owner's research of 38 Shorts found: 1 or 2 plain lines, a link, 3 to 6 hashtags, no dates line.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { checkShortPackaging, shortDescription } from '../lib/short.mjs'

const { config } = loadConfig(null)

const DOC = {
  title: 'I Gave Orion One Prompt: Build a Harbour Town',
  intro: ['Orion built a whole harbour town from one sentence.', 'Roads, boats and lamp posts, all from one prompt.'],
  link: 'https://youtu.be/abc123',
  hashtags: ['#AI', '#Orion', '#Shorts', '#Coding'],
  synthetic: { answer: 'no', why: 'Everything shown is real footage of the build.' },
}
const CUT = { name: 's', fps: 30, width: 1080, height: 1920, media: {}, beats: [{ scene: 'A', label: 'one', placeholder: 5, voice: 'Hi.' }] }
const SYN_CUT = { ...CUT, beats: [{ ...CUT.beats[0], synthetic: "a line in the owner's cloned voice" }] }
const clone = (x) => JSON.parse(JSON.stringify(x))
const run = (over = {}, { cut = CUT, privacy = [] } = {}) => checkShortPackaging({ doc: { ...clone(DOC), ...over }, cut: clone(cut), config, privacy })
const text = (ps) => ps.map((p) => `${p.where}: ${p.message}`).join('\n')

test('the description is the intro lines, the link, then the hashtags', () => {
  assert.equal(shortDescription(DOC), `${DOC.intro[0]}\n${DOC.intro[1]}\n\n${DOC.link}\n\n#AI #Orion #Shorts #Coding\n`)
})

test('credits go after the intro and before the link', () => {
  const d = shortDescription({ ...DOC, credits: ['Footage: Pexels creators'] })
  assert.match(d, /one prompt\.\n\nFootage: Pexels creators\n\nhttps:/)
})

test('a clean file passes', () => {
  assert.deepEqual(run(), [])
})

test('a model name passes everywhere', () => {
  assert.deepEqual(run({ title: 'Opus 5.5 built a harbour town', intro: ['GPT-6 would not.'] }), [])
})

test('the title: empty, too long, em-dash, shouting and private words are named', () => {
  assert.match(text(run({ title: '' })), /^title: empty/m)
  assert.match(text(run({ title: 'x'.repeat(61) })), /^title: 61 characters; the limit is 60/m)
  assert.match(text(run({ title: 'Orion — a town' })), /^title: an em-dash/m)
  assert.match(text(run({ title: 'Meet Wonderland' }, { privacy: ['wonderland'] })), /^title: a private word \(wonderland\)/m)
})

test('intro: none, too many, em-dash, stock phrase, private word, a dates line', () => {
  assert.match(text(run({ intro: [] })), /^intro: no lines/m)
  assert.match(text(run({ intro: ['One.', 'Two.', 'Three.'] })), /^intro: 3 lines; the limit is 2/m)
  assert.match(text(run({ intro: ['It built it — fast.'] })), /^intro line 1: an em-dash/m)
  assert.match(text(run({ intro: ["Let's dive into it."] })), /^intro line 1: a stock phrase/m)
  assert.match(text(run({ intro: ['Made in Wonderland.'] }, { privacy: ['wonderland'] })), /^intro line 1: a private word/m)
  assert.match(text(run({ intro: ['Orion built a town.', 'Recorded 2026-11-25.'] })), /^intro line 2: a dates line/m)
  assert.match(text(run({ intro: ['Filmed on November 25.'] })), /^intro line 1: a dates line/m)
  assert.match(text(run({ intro: ['Orion built a town.', ''] })), /^intro line 2: empty/m)
})

test('credits get the same text rules', () => {
  assert.match(text(run({ credits: ['Thanks — Pexels'] })), /^credits line 1: an em-dash/m)
})

test('the link must be an https address', () => {
  assert.match(text(run({ link: '' })), /^link: empty/m)
  assert.match(text(run({ link: 'youtu.be/abc' })), /^link: not an https address/m)
})

test('hashtags: 3 to 6, each well formed, no repeats, same text rules', () => {
  assert.match(text(run({ hashtags: ['#AI', '#Orion'] })), /^hashtags: 2; want 3 to 6/m)
  assert.match(text(run({ hashtags: ['#a', '#b', '#c', '#d', '#e', '#f', '#g'] })), /^hashtags: 7; want 3 to 6/m)
  assert.match(text(run({ hashtags: ['AI', '#Orion', '#Shorts'] })), /^hashtag 1: "AI" must start with # and hold letters, digits or underscores/m)
  assert.match(text(run({ hashtags: ['#AI', '#Orion', '#ai'] })), /^hashtag 3: repeats #AI/m)
  assert.match(text(run({ hashtags: ['#AI', '#Orion', '#Wonderland'] }, { privacy: ['wonderland'] })), /^hashtag 3: a private word/m)
})

test('the synthetic answer: missing, bad, no why, and "no" against a marked beat', () => {
  assert.match(text(run({ synthetic: { answer: null, why: '' } })), /^packaging\.json: no answer to the synthetic/m)
  assert.match(text(run({ synthetic: { answer: 'maybe', why: 'x' } })), /^packaging\.json: synthetic\.answer must be "yes" or "no"/m)
  assert.match(text(run({ synthetic: { answer: 'no', why: '' } })), /^packaging\.json: synthetic\.why/m)
  assert.match(text(run({}, { cut: SYN_CUT })), /^packaging\.json: synthetic\.answer is "no", but the cut marks realistic AI media: beat 1 "one" at 0:00/m)
  assert.deepEqual(run({ synthetic: { answer: 'yes', why: "A line in the owner's cloned voice." } }, { cut: SYN_CUT }), [])
})

test('an unknown key or a wrong type is named by the schema', () => {
  assert.match(text(run({ dates: 'x' })), /packaging\.json: .*dates/)
  assert.match(text(run({ hashtags: 'nope' })), /packaging\.json: \/hashtags must be array/)
})

test('a missing file says where it goes', () => {
  assert.match(text(checkShortPackaging({ doc: null, cut: CUT, config, privacy: [] })), /^packaging\.json: no file/m)
})
