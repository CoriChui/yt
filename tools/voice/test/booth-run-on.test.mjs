// The booth for run-on lines: a line with voiceSpan gets its whole group's time, and a pair (voiceContinues) is read as
// one sentence: its slots meet at the cut, the page draws it as one card, and assemble keeps it in one piece.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { assemblePlan } from '../lib/assemble.mjs'
import { boothLines } from '../lib/booth-lines.mjs'

const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cut = {
  name: 't',
  beats: [
    { label: 'ROOM 2: in', placeholder: 1.5, voice: 'Then I got through rooms two and three and made it out.', voiceSpan: 3 },
    { label: 'ROOM 3', placeholder: 1.5 },
    { label: 'ROOM 4', placeholder: 1.5 },
    { label: 'ROOM 5', placeholder: 1.5 },
    { label: 'SOUND: ask', placeholder: 3, voice: 'For sound, I asked for things the NES could actually play,' },
    { label: 'SCREEN: test', placeholder: 3, voice: 'plus a test screen so I could hear every one of them.', voiceContinues: true },
    { label: 'QUIET', placeholder: 2 },
  ],
}

test('a line with voiceSpan is read over its whole group', () => {
  const [l] = boothLines(cut, { config })
  assert.equal(l.slotStart, 0.25)
  assert.equal(l.slotEnd, 5.7) // the group ends at 6, less the tail
})

test('a pair: the slots meet at the cut, with no tail and no lead between them', () => {
  const [, a, b] = boothLines(cut, { config })
  assert.equal(a.slotStart, 6.25)
  assert.equal(a.slotEnd, 9)
  assert.equal(a.joinsNext, true)
  assert.equal(b.slotStart, 9)
  assert.equal(b.slotEnd, 11.7)
  assert.equal(b.continues, true)
})

test('lines without the fields carry no pair flags', () => {
  const plain = boothLines({ beats: [{ label: 'A', placeholder: 2, voice: 'x' }, { label: 'B', placeholder: 2, voice: 'y' }] }, { config })
  for (const l of plain) assert.deepEqual(Object.keys(l).sort(), ['beat', 'label', 'n', 'slotEnd', 'slotStart', 'slug', 'text'])
})

test('a pair read in one breath in one take is one piece', () => {
  const lines = boothLines(cut, { config })
  const state = { lines, segments: [{ file: 'seg-0001.wav', offset: 5.5, dur: 7, voiced: [[6.3, 8.9], [9.05, 11.5]] }], approved: {}, picked: {}, cleared: {} }
  const plan = assemblePlan(state)
  assert.deepEqual(plan.pieces.map((p) => p.lines), [[2, 3]])
})

test('the booth page draws a continuing line as part of the card before it, with the cut marked', () => {
  const html = readFileSync(new URL('../lib/booth-page.html', import.meta.url), 'utf8')
  assert.match(html, /\.ln\.cont\b/)
  assert.match(html, /l\.continues \? ' cont'/)
})
