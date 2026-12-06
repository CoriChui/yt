// yt audio said: a built video's own transcript against the cut.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { saidLines } from '../lib/said.mjs'

const { config } = loadConfig(null)
const raw = { name: 'T', fps: 30, width: 1280, height: 720, beats: [
  { label: 'a', placeholder: 5, voice: 'The wave hits the wall and stops.' },
  { label: 'b', placeholder: 5 },
  { label: 'c', placeholder: 5, voice: 'Four boxes break at once.' },
] }
const say = (text, at, step = 0.4) => text.split(' ').map((word, i) => ({ word, start: at + i * step, end: at + (i + 1) * step - 0.05 }))
const A = 'The wave hits the wall and stops.'
const C = 'Four boxes break at once.'
const got = (words) => saidLines(words, raw, { config }).map((l) => l.problems)

test('every line whole and in its beat', () => assert.deepEqual(got([...say(A, 0.3), ...say(C, 10.3)]), [[], []]))

test('a line that was cut off, a missing line, and a line in another beat', () => {
  assert.match(got([...say('The wave hits the wall', 0.3), ...say(C, 10.3)])[0][0], /words heard, missing: and stops|end was not heard/)
  assert.match(got(say(A, 0.3))[1][0], /not heard/)
  assert.match(got([...say(A, 0.3), ...say(C, 5.5)])[1][0], /outside its beat/)
})

test('a line said twice', () => assert.deepEqual(got([...say(A, 0.3), ...say(C, 10.1), ...say(C, 12.6)])[1], ['said twice']))

test('one misheard name is not a problem', () => assert.deepEqual(got([...say('The wave hits the wool and stops.', 0.3), ...say(C, 10.3)])[0], []))
