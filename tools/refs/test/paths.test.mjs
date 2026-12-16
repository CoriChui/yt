import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { libraryDir, libraryRoot, sharedDir, studyDir, studyKey } from '../lib/paths.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-')))

test('studyDir: refs/ in the video folder, or --out', () => {
  assert.equal(studyDir({ root: '/v/snake', out: null }), '/v/snake/refs')
  const t = tmp()
  assert.equal(studyDir({ root: null, out: t }), t)
})

test('studyDir: no root and no --out says to give --out', () => {
  assert.throws(() => studyDir({ root: null, out: null }), /outside a video folder, give --out <dir> \(not in git\)/)
})

test('studyDir: --out inside a git repo is refused', () => {
  const t = tmp()
  fs.mkdirSync(path.join(t, '.git'))
  assert.throws(() => studyDir({ root: null, out: path.join(t, 'x') }), /inside a git repo/)
})

test('library paths: <outputBase>/_study, per video id, shared _refs', () => {
  const t = tmp()
  const cfg = { paths: { outputBase: t } }
  assert.equal(libraryRoot(cfg), path.join(t, '_study'))
  assert.equal(libraryDir(cfg, 'ZKU21Kr6-yI'), path.join(t, '_study', 'ZKU21Kr6-yI', 'refs'))
  assert.equal(sharedDir(cfg), path.join(t, '_study', '_refs'))
  assert.throws(() => libraryDir(cfg, '../x'), /video id/)
  assert.throws(() => libraryDir(cfg, 'short'), /video id/)
})

test('libraryRoot inside a git repo is refused', () => {
  const t = tmp()
  fs.mkdirSync(path.join(t, '.git'))
  assert.throws(() => libraryRoot({ paths: { outputBase: t } }), /inside a git repo/)
})

test('studyKey: the video folder slug, or 12 hex of the --out path', () => {
  assert.equal(studyKey({ root: '/v/ai-plays-snake', out: null }), 'ai-plays-snake')
  assert.match(studyKey({ root: null, out: '/tmp/some/dir' }), /^[0-9a-f]{12}$/)
  assert.notEqual(studyKey({ root: null, out: '/tmp/a' }), studyKey({ root: null, out: '/tmp/b' }))
})
