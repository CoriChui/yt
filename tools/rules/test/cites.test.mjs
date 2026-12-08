// Citation check: both transcript shapes, quote matching, timestamps and missing transcripts.
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCites, checkRawCites, defaultRoots, readTranscript } from '../lib/cites.mjs'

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

const D = 'DDDDDDDDDDD'

test('a quote inside a long paragraph passes when cited later than the paragraph start', () => {
  // said inside the [0:00] paragraph, cited at 1:15 (the paragraph spans 0:00 to 1:15)
  assert.deepEqual(checkCites(bankOf(cite('1:15', 'never vague', D)), ROOTS), [])
  assert.deepEqual(checkCites(bankOf(cite('1:30', 'never vague', D)), ROOTS, { windowSec: 20 }), [])
  assert.equal(checkCites(bankOf(cite('2:30', 'never vague', D)), ROOTS, { windowSec: 20 }).length, 1)
})

test('the end of the video is estimated from the last line', () => {
  // last line has about 90 words (36 s), the median span is 75 s, so the end is 2:30 + 75 s = 3:45; cutoff 4:15
  assert.deepEqual(checkCites(bankOf(cite('4:15', undefined, D)), ROOTS), [])
  const r = checkCites(bankOf(cite('4:16', undefined, D)), ROOTS)
  assert.equal(r.length, 1)
  assert.match(r[0].problem, /past the end of the video \(estimated end 3:45\)/)
})

test('h:mm:ss stamps in md are read', () => {
  assert.equal(readTranscript('EEEEEEEEEEE', ROOTS).at(-1).t, 3723)
})

test('a transcript with no lines counts as missing', () => {
  assert.equal(readTranscript('FFFFFFFFFFF', ROOTS), null)
  assert.match(checkCites(bankOf(cite('0:10', undefined, 'FFFFFFFFFFF')), ROOTS)[0].problem, /no transcript/)
})

test('hyphens and dashes match as spaces', () => {
  assert.deepEqual(checkCites(bankOf(cite('0:00', 'killer-YouTube thumbnail')), ROOTS), [])
})

test('defaultRoots reads YT_RULES_TRANSCRIPTS, colon-separated', () => {
  assert.deepEqual(defaultRoots({ YT_RULES_TRANSCRIPTS: '/a/b:/c' }), ['/a/b', '/c'])
})

test('a why source with a bad quote is a problem tagged why', () => {
  const bank = { principles: new Map([['P1', { id: 'P1', concept: 'hooks', sources: [], why: { sources: [cite('0:30', 'never said this anywhere')] } }]]) }
  const r = checkCites(bank, ROOTS)
  assert.equal(r.length, 1)
  assert.equal(r[0].id, 'P1 (why)')
  const ok = { principles: new Map([['P1', { id: 'P1', concept: 'hooks', sources: [], why: { sources: [cite('0:30', 'one face and three words')] } }]]) }
  assert.deepEqual(checkCites(ok, ROOTS), [])
})
