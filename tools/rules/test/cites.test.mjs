// Citation check: both transcript shapes, quote matching, timestamps and missing transcripts.
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCites, checkRawCites, readTranscript } from '../lib/cites.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const ROOTS = [join(FIX, 'transcripts'), join(FIX, 'captions')]
const A = 'AAAAAAAAAAA'
const bankOf = (...sources) => ({ principles: new Map([['P1', { id: 'P1', concept: 'hooks', sources }]]) })
const cite = (at, quote, video = A) => ({ video, speaker: 's', at, quote })

test('reads both transcript shapes', () => {
  const md = readTranscript(A, ROOTS)
  assert.equal(md[0].t, 0)
  assert.equal(md[0].text, "here's how to make a killer YouTube thumbnail")
  assert.equal(md.at(-1).t, 90)
  const vtt = readTranscript('BBBBBBBBBBB', ROOTS)
  assert.deepEqual(vtt.map((l) => l.text), ['start with the promise', 'then show the proof', 'before the first minute'])
  assert.equal(readTranscript('CCCCCCCCCCC', ROOTS), null)
})

test('a quote found within 60 s of its timestamp passes', () => {
  assert.deepEqual(checkCites(bankOf(cite('0:30', 'one face and three words')), ROOTS), [])
  assert.deepEqual(checkCites(bankOf(cite('0:10', 'start with the promise', 'BBBBBBBBBBB')), ROOTS), [])
})

test('a quote more than the window away is a problem', () => {
  const r = checkCites(bankOf(cite('1:30', 'one face and three words')), ROOTS, { windowSec: 30 })
  assert.equal(r.length, 1)
  assert.match(r[0].problem, /not found/)
})

test('a quote with curly quotes, an ellipsis or a line break matches after normalising', () => {
  assert.deepEqual(checkCites(bankOf(cite('0:00', 'here’s how to make a killer YouTube thumbnail')), ROOTS), [])
  assert.deepEqual(checkCites(bankOf(cite('0:24', 'one face… the whole trick for a “clean” frame')), ROOTS), [])
  assert.deepEqual(checkCites(bankOf(cite('0:20', "that's the whole trick")), ROOTS), [])
})

test('a timestamp past the end of the video is a problem', () => {
  const r = checkCites(bankOf(cite('9:59')), ROOTS)
  assert.equal(r.length, 1)
  assert.match(r[0].problem, /past the end/)
  assert.deepEqual(checkCites(bankOf(cite('1:30')), ROOTS), [])
})

test('a quote not in the transcript is a problem', () => {
  const r = checkCites(bankOf(cite('0:30', 'never gonna give you up')), ROOTS)
  assert.deepEqual(r.map((x) => [x.id, x.video, x.at]), [['P1', A, '0:30']])
  assert.match(r[0].problem, /not found/)
})

test('a missing transcript is reported once per video, not per citation', () => {
  const r = checkCites(bankOf(cite('0:10', 'a', 'ZZZZZZZZZZZ'), cite('0:20', 'b', 'ZZZZZZZZZZZ'), cite('0:30', 'one face')), ROOTS)
  assert.equal(r.length, 1)
  assert.match(r[0].problem, /no transcript for ZZZZZZZZZZZ/)
})

test('raw lines are checked by index', () => {
  const r = checkRawCites([{ video: A, at: '0:00' }, { video: A, at: '0:30', quote: 'nope nope' }], ROOTS)
  assert.deepEqual(r.map((x) => x.line), [1])
})
