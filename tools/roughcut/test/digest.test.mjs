import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cutDigest, notesTail, parseRange } from '../lib/digest.mjs'

const cut = {
  fps: 60,
  beats: [
    { label: 'Hook: sells', dur: 3.4, src: 'R3C', section: 'Hook', voice: 'ChatGPT sells its war factory.', overlay: { src: 'ORD_210', at: 1.4 }, note: 'a long note that must not appear' },
    { label: 'Card', dur: 2, section: 'Hook', shows: 'graphic', standin: 'new shot not built yet', synthetic: true },
    { label: 'Fight', dur: 4.5, speed: 0.5, src: 'R3C', section: 'Round 3', voiceSpan: 2, mute: true },
  ],
}

test('one line per beat: number, timeline time, length, label, media key, marks and the voice line', () => {
  const lines = cutDigest(cut).split('\n')
  assert.equal(lines.length, 3)
  assert.match(lines[0], /^1 0:00\.0 3\.4s Hook: sells \[R3C\+ORD_210\] "ChatGPT sells its war factory\."$/)
  assert.match(lines[1], /^2 0:03\.4 2\.0s Card \[graphic\] standin synthetic$/)
  assert.match(lines[2], /^3 0:05\.4 9\.0s Fight \[R3C\] span2 mute speed0\.5$/)
  assert.ok(!cutDigest(cut).includes('long note'))
})

test('a range keeps the real beat numbers and timeline times', () => {
  const lines = cutDigest(cut, { range: [2, 3] }).split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /^2 0:03\.4 /)
  assert.deepEqual(parseRange('20-40'), [20, 40])
  assert.deepEqual(parseRange('7'), [7, 7])
  assert.throws(() => parseRange('9-3'), /range/)
  assert.throws(() => parseRange('x'), /range/)
})

test('a long voice line is cut short', () => {
  const long = { fps: 60, beats: [{ label: 'a', dur: 1, voice: 'word '.repeat(60) }] }
  assert.ok(cutDigest(long).length < 200)
})

test('the notes tail is the last N rounds, with the heading list of the rest', () => {
  const text = '# Notes\nintro line\n\n## Round 1 (a)\none\n\n## Round 2 (b)\ntwo\n\n## Round 3 (c)\nthree\n'
  const out = notesTail(text, 2)
  assert.match(out, /Earlier: Round 1 \(a\)/)
  assert.ok(out.includes('## Round 2 (b)\ntwo'))
  assert.ok(out.includes('## Round 3 (c)\nthree'))
  assert.ok(!out.includes('\none\n'))
  assert.equal(notesTail('no headings', 2), 'no headings')
})
