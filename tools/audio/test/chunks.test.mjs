import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { chunkWords } from '../lib/chunks.mjs'

const L = loadConfig(null).config.shorts.look.captions
const w = (word, start, end) => ({ word, start, end })
const show = cs => cs.map(c => [c.words.join(' '), c.start, c.end])

test('one word a chunk, each up until the next starts; the last ends with its word', () => {
  assert.deepEqual(show(chunkWords([w('It', 0, 0.3), w('failed', 0.35, 0.8), w('fast.', 0.85, 1.3)], L)), [['It', 0, 0.35], ['failed', 0.35, 0.85], ['fast.', 0.85, 1.3]])
})

test('a word under 0.25 s takes the next one, never past 3 words', () => {
  assert.deepEqual(show(chunkWords([w('a', 0, 0.1), w('b', 0.1, 0.2), w('cde', 0.2, 0.6)], L)), [['a b cde', 0, 0.6]])
  const four = chunkWords([w('a', 0, 0.05), w('b', 0.05, 0.1), w('c', 0.1, 0.15), w('d', 0.15, 0.2), w('e', 0.5, 0.9)], L)
  assert.deepEqual(four.map(c => c.words.length), [3, 2])
  assert.ok(four.every(c => c.words.length <= 3))
})

test('a chunk with a long pause after it stays 0.6 s past its word, not until the next', () => {
  assert.deepEqual(show(chunkWords([w('Wait', 0, 0.4), w('there.', 3, 3.5)], L)), [['Wait', 0, 1], ['there.', 3, 3.5]])
})

test('two words a chunk when the look asks for it', () => {
  assert.deepEqual(show(chunkWords([w('one', 0, 0.3), w('two', 0.3, 0.6), w('three', 0.6, 0.9)], { ...L, wordsPerChunk: 2 })), [['one two', 0, 0.6], ['three', 0.6, 0.9]])
})
