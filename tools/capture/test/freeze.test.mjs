import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { freezeState, isTracked, readFreeze, signature } from '../lib/freeze.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-capture-freeze-'))
const put = (file, text) => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}
const settings = (over) => ({ kind: 'copy', paths: [], exclude: ['node_modules', '.git'], build: null, serve: null, ...over })

test('copy freezes the tracked paths whole, ignored files included, minus the excluded names', () => {
  const root = tmp()
  put(join(root, 'world', 'index.html'), 'v1')
  put(join(root, 'world', 'src', 'game.js'), 'x')
  put(join(root, 'world', '.gitignore'), 'secret.txt\n')
  put(join(root, 'world', 'secret.txt'), 'ignored but frozen')
  put(join(root, 'world', 'node_modules', 'pkg', 'index.js'), 'big')
  put(join(root, 'notes.md'), 'n')
  const dest = join(root, 'out', 'R1-before')
  const rec = freezeState({ freeze: settings({ paths: ['world', 'notes.md', 'gone'] }), root, dest, card: 'R1', side: 'before' })
  assert.equal(readFileSync(join(dest, 'files', 'world', 'index.html'), 'utf8'), 'v1')
  assert.equal(readFileSync(join(dest, 'files', 'world', 'secret.txt'), 'utf8'), 'ignored but frozen')
  assert.equal(readFileSync(join(dest, 'files', 'notes.md'), 'utf8'), 'n')
  assert.equal(existsSync(join(dest, 'files', 'world', 'node_modules')), false)
  assert.equal(rec.files, 5)
  assert.equal(rec.card, 'R1')
  assert.deepEqual(rec.paths.map((p) => [p.as, p.missing]), [['files/world', false], ['files/notes.md', false], ['files/gone', true]])
  assert.deepEqual(readFreeze(dest), rec)
  assert.equal(readFreeze(join(root, 'nothing')), null)
})

test('two tracked paths with one base name get -2, and a second freeze replaces the first', () => {
  const root = tmp()
  put(join(root, 'a', 'src', 'x.js'), '1')
  put(join(root, 'b', 'src', 'y.js'), '2')
  const dest = join(root, 'out', 'R2-after')
  freezeState({ freeze: settings({ paths: ['a/src', 'b/src'] }), root, dest })
  assert.equal(readFileSync(join(dest, 'files', 'src', 'x.js'), 'utf8'), '1')
  assert.equal(readFileSync(join(dest, 'files', 'src-2', 'y.js'), 'utf8'), '2')
  put(join(root, 'a', 'src', 'x.js'), 'changed')
  freezeState({ freeze: settings({ paths: ['a/src'] }), root, dest })
  assert.equal(readFileSync(join(dest, 'files', 'src', 'x.js'), 'utf8'), 'changed')
  assert.equal(existsSync(join(dest, 'files', 'src-2')), false)
})

test('static leaves a node_modules link where the original folder had one', () => {
  const root = tmp()
  put(join(root, 'world', 'index.html'), 'v1')
  put(join(root, 'world', 'node_modules', 'vite', 'index.js'), 'v')
  const dest = join(root, 'out', 'R1-before')
  const rec = freezeState({ freeze: settings({ kind: 'static', paths: ['world'] }), root, dest })
  const link = join(dest, 'files', 'world', 'node_modules')
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(readlinkSync(link), join(root, 'world', 'node_modules'))
  assert.equal(rec.paths[0].nodeModules, true)
})

test('commit records each repo HEAD and a patch of the uncommitted changes, and copies untracked files', () => {
  const root = tmp()
  const repo = join(root, 'tool')
  put(join(repo, 'a.txt'), 'one\n')
  const g = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'ignore' })
  g('init', '-q')
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.')
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
  put(join(repo, 'a.txt'), 'two\n')
  put(join(repo, 'new.txt'), 'untracked')
  const dest = join(root, 'out', 'R1-before')
  const rec = freezeState({ freeze: settings({ kind: 'commit', paths: [repo] }), root, dest })
  assert.equal(rec.commits.length, 1)
  assert.equal(rec.commits[0].head, head)
  assert.equal(rec.commits[0].dirty, true)
  assert.match(readFileSync(join(dest, rec.commits[0].patch), 'utf8'), /\+two/)
  assert.equal(readFileSync(join(dest, 'files', 'tool', 'new.txt'), 'utf8'), 'untracked')
  assert.equal(existsSync(join(dest, 'files', 'tool', '.git')), false)
})

test('the signature changes with a file edit, a new file or a deletion, and not with a read', () => {
  const root = tmp()
  put(join(root, 'world', 'a.js'), 'a')
  const f = settings({ paths: ['world'] })
  const s1 = signature(f, root)
  readFileSync(join(root, 'world', 'a.js'))
  assert.equal(signature(f, root), s1)
  put(join(root, 'world', 'a.js'), 'ab')
  const s2 = signature(f, root)
  assert.notEqual(s2, s1)
  put(join(root, 'world', 'b.js'), 'b')
  assert.notEqual(signature(f, root), s2)
  put(join(root, 'world', 'node_modules', 'x.js'), 'ignored')
  const s3 = signature(f, root)
  put(join(root, 'world', 'node_modules', 'x.js'), 'still ignored')
  assert.equal(signature(f, root), s3)
  const t = new Date('2026-01-01')
  utimesSync(join(root, 'world', 'a.js'), t, t)
  assert.notEqual(signature(f, root), s3)
})

test('isTracked is true inside a tracked path and false next to it', () => {
  const root = tmp()
  const f = settings({ paths: ['world', '/abs/notes.md'] })
  assert.equal(isTracked(join(root, 'world', 'src', 'a.js'), f, root), true)
  assert.equal(isTracked(join(root, 'world'), f, root), true)
  assert.equal(isTracked(join(root, 'world2', 'a.js'), f, root), false)
  assert.equal(isTracked('/abs/notes.md', f, root), true)
  assert.equal(isTracked(join(root, 'scratchpad.md'), f, root), false)
})
