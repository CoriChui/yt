import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { readRecord, writeRecord } from '../lib/records.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-')))

test('readRecord: null when the file is missing', () => {
  assert.equal(readRecord(path.join(tmp(), 'nope.json'), { kind: 'set' }), null)
})

test('readRecord: a hand-made file without schema_version gets schema_version 1 and hand_made true', () => {
  const f = path.join(tmp(), 'set.json')
  fs.writeFileSync(f, '{"proven": []}')
  assert.deepEqual(readRecord(f, { kind: 'set' }), { proven: [], schema_version: 1, hand_made: true })
})

test('readRecord: a stamped file is returned as is', () => {
  const f = path.join(tmp(), 'set.json')
  fs.writeFileSync(f, '{"schema_version": 1, "proven": []}')
  assert.deepEqual(readRecord(f, { kind: 'set' }), { schema_version: 1, proven: [] })
})

test('readRecord: a newer schema_version is refused', () => {
  const f = path.join(tmp(), 'set.json')
  fs.writeFileSync(f, '{"schema_version": 2}')
  assert.throws(() => readRecord(f, { kind: 'set' }), /schema_version 2/)
})

test('writeRecord: pretty JSON with a trailing newline, stamps schema_version, no temp file left', () => {
  const d = tmp()
  const f = path.join(d, 'sub', 'set.json')
  writeRecord(f, { proven: [] })
  const text = fs.readFileSync(f, 'utf8')
  assert.equal(text, '{\n  "schema_version": 1,\n  "proven": []\n}\n')
  assert.deepEqual(fs.readdirSync(path.join(d, 'sub')), ['set.json'])
})

test('writeRecord keeps a schema_version already set', () => {
  const f = path.join(tmp(), 'a.json')
  writeRecord(f, { schema_version: 1, x: 1 })
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).schema_version, 1)
})
