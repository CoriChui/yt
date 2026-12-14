// The owner's verdicts on disk: a beat or a line to its text, both files, and what a page pick adds.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { parseArgs } from '../auto.mjs'
import { allVerdicts, pickVerdicts, record, textOf, verdictFiles } from '../lib/verdict-run.mjs'

const draft = (over = {}) => ({ version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ id: '1a', text: 'First line.', template: 't', bank: 'live', facts: [] }, { id: '1h', text: 'Eighth line.', template: 't', bank: 'live', facts: [] }], ...over }] })

test('a version id can use any letter', () => {
  assert.deepEqual(validate('voice-draft', draft({ picked: '1h', words: 'w' })), [])
  assert.ok(validate('voice-draft', draft({ picked: '1A' })).length)
})

test('textOf: a beat takes the cut line, else its pick; a quoted line is itself', () => {
  const cut = { beats: [{ label: 'a', voice: 'Cut line.' }] }
  assert.equal(textOf('a', { cut, draft: draft() }).text, 'Cut line.')
  assert.equal(textOf('a', { cut: { beats: [] }, draft: draft({ picked: '1a' }) }).text, 'First line.')
  assert.throws(() => textOf('a', { cut: { beats: [] }, draft: draft() }), /no line/)
  assert.equal(textOf('This is the whole line', { cut, draft: draft() }).beat, null)
  assert.throws(() => textOf('zzz', { cut, draft: draft() }), /no beat/)
})

test('record writes the video file; unclear is a hard reject', () => {
  const root = mkdtempSync(join(tmpdir(), 'verd-'))
  const e = record(root, { channel: { id: 'no-such-channel-xyz' } }, { text: 'Rocketeers for a ceiling.', kind: 'reject', words: "i don't get it", beat: 'a' })
  assert.equal(e.hard, true)
  assert.equal(allVerdicts(root, {}).length, 1)
  assert.ok(JSON.parse(readFileSync(verdictFiles(root, {}).video, 'utf8')).entries[0].hard)
})

test('pickVerdicts: the picked line is liked, an owner pick it replaced is rejected', () => {
  const before = draft({ picked: '1a', words: 'w' })
  const after = draft({ picked: '1h', words: 'better' })
  const v = pickVerdicts(before, after, 'a')
  assert.deepEqual(v.map((x) => [x.kind, x.text]), [['like', 'Eighth line.'], ['reject', 'First line.']])
  assert.deepEqual(pickVerdicts(after, after, 'a'), [])
})

test('auto options: 8 versions and the monologue by default', () => {
  const o = parseArgs([], (m) => { throw new Error(m) })
  assert.equal(o.versions, 8)
  assert.equal(o.monologue, true)
  assert.equal(parseArgs(['--versions', '3', '--no-monologue'], (m) => { throw new Error(m) }).versions, 3)
  assert.throws(() => parseArgs(['--versions', '40'], (m) => { throw new Error(m) }), /1 to 26/)
})
