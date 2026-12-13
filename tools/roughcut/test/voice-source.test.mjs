import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ownerLines, unsourcedIn, unsourcedLines } from '../lib/voice-source.mjs'

const cut = (...lines) => ({ beats: lines.map((voice, i) => ({ label: `b${i}`, voice })) })
const draft = { beats: [
  { label: 'b0', versions: [{ id: 'a', text: 'It built a city.' }, { id: 'b', text: 'It made a town.' }], picked: 'a' },
  { label: 'b1', versions: [{ id: 'c', text: 'Then it fell over.' }], edited: 'Then it broke.' },
  { label: 'b2', versions: [{ id: 'd', text: 'Nobody picked this.' }] },
] }
const labels = (args) => unsourcedLines(args).map((u) => u.label)

test('a picked or an edited line has a source, whatever its spaces, case and punctuation', () => {
  assert.deepEqual(labels({ raw: cut(' it built  a city ', 'Then it broke!'), draft }), [])
})

test('one changed word, a version nobody picked and the text before an edit have none', () => {
  assert.deepEqual(labels({ raw: cut('It built a town.', 'It made a town.', 'Then it fell over.', 'Nobody picked this.'), draft }), ['b0', 'b1', 'b2', 'b3'])
})

test('the owner\'s own words cover a line inside them, at word ends', () => {
  const owner = ['well, I never thought it would work, not really']
  assert.deepEqual(labels({ raw: cut('I never thought it would work.', 'I never thought it would wor'), owner }), ['b1'])
})

test('lines that were there at switch-on are left alone until they change; a beat with no line needs no source', () => {
  const baseline = [{ label: 'b0', line: 'An old line.' }]
  assert.deepEqual(labels({ raw: cut('An old line', 'An old line, new', ''), baseline }), ['b1'])
  assert.deepEqual(labels({ raw: null }), [])
})

test('owner lines come from facts of kind owner and the words in the voice changes; a file that does not parse is named', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'yt-src-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'voice-facts.json'), JSON.stringify({ b0: [{ id: 'a', text: 'I was wrong', kind: 'owner' }, { id: 'b', text: 'a fact' }], odd: 3 }))
  writeFileSync(join(root, 'voice-changes.json'), JSON.stringify([{ from: 'x', to: 'y', words: 'say it was fast' }]))
  assert.deepEqual(ownerLines(root, {}), ['I was wrong', 'say it was fast'])
  assert.deepEqual(unsourcedIn({ root, config: {}, raw: cut('I was wrong', 'a fact') }).map((u) => u.line), ['a fact'])
  mkdirSync(join(root, 'hook'))
  writeFileSync(join(root, 'hook', 'pick.json'), JSON.stringify({ id: 'a', sentence: 'A fact.' }))
  assert.deepEqual(unsourcedIn({ root, config: {}, raw: cut('a fact', 'other') }).map((u) => u.line), ['other'], 'the hook the owner picked')
  writeFileSync(join(root, 'voice-draft.json'), '{')
  assert.throws(() => unsourcedIn({ root, config: {}, raw: cut('x') }), /voice-draft\.json/)
})

test('a night pick counts only when asked for, and never over the owner\'s pick', () => {
  const v = (id, text) => ({ id, text })
  const raw = { beats: [{ label: 'a', voice: 'It broke.' }] }
  const draft = { beats: [{ label: 'a', versions: [v('1a', 'It broke.'), v('1b', 'It fell.')], night: { picked: '1a' } }] }
  assert.equal(unsourcedLines({ raw, draft }).length, 1)
  assert.deepEqual(unsourcedLines({ raw, draft, night: true }), [])
  draft.beats[0].picked = '1b'
  assert.equal(unsourcedLines({ raw, draft, night: true }).length, 1)
})
