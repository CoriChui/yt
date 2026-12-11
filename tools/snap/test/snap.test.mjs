import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { diffSnap, findSiblings, importSiblings, listSnaps, parseSibling, restoreSnap, takeSnap } from '../lib/snap.mjs'

const SNAP = fileURLToPath(new URL('../snap.mjs', import.meta.url))
const video = () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-snap-'))
  writeFileSync(join(root, 'video.json'), '{}')
  writeFileSync(join(root, 'cut.json'), '{"v":1}')
  writeFileSync(join(root, 'brief.md'), 'brief one')
  mkdirSync(join(root, 'packaging'))
  writeFileSync(join(root, 'packaging', 'candidates.json'), '{"c":1}')
  return root
}
const cli = (root, args) => spawnSync(process.execPath, [SNAP, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: root } })

test('snap copies the contract files that exist with a manifest', () => {
  const root = video()
  const s = takeSnap(root, 'Before C150', [], { now: new Date(2026, 11, 12, 10, 30, 5) })
  assert.equal(s.id, '20261212-103005-before-c150')
  assert.deepEqual(s.files.map((f) => f.path).sort(), ['brief.md', 'cut.json', 'packaging/candidates.json'])
  assert.equal(readFileSync(join(root, '.history', s.id, 'packaging', 'candidates.json'), 'utf8'), '{"c":1}')
  assert.equal(listSnaps(root).length, 1)
})

test('two snaps in the same second do not collide', () => {
  const root = video()
  const now = new Date(2026, 11, 12, 10, 0, 0)
  const a = takeSnap(root, 'x', ['cut.json'], { now })
  const b = takeSnap(root, 'x', ['cut.json'], { now })
  assert.notEqual(a.id, b.id)
})

test('snap refuses a missing file, a path outside the folder and an empty label', () => {
  const root = video()
  assert.throws(() => takeSnap(root, 'x', ['nope.json']), /does not exist/)
  assert.throws(() => takeSnap(root, 'x', ['../x.json']), /inside the video folder/)
  assert.throws(() => takeSnap(root, 'x', ['.history/a/cut.json']), /inside the video folder/)
  assert.throws(() => takeSnap(root, '  '), /label/)
})

test('restore puts the file back and snapshots what was there first', () => {
  const root = video()
  takeSnap(root, 'before-c1', ['cut.json'], { now: new Date(2026, 11, 12, 9, 0, 0) })
  writeFileSync(join(root, 'cut.json'), '{"v":2}')
  assert.match(diffSnap(root, 'before-c1', 'cut.json'), /-\{"v":1\}[\s\S]*\+\{"v":2\}/)
  const r = restoreSnap(root, 'before-c1', [], { now: new Date(2026, 11, 12, 9, 5, 0) })
  assert.equal(readFileSync(join(root, 'cut.json'), 'utf8'), '{"v":1}')
  assert.ok(r.undo)
  restoreSnap(root, r.undo)
  assert.equal(readFileSync(join(root, 'cut.json'), 'utf8'), '{"v":2}')
})

test('list shows newest first and can filter by file', () => {
  const root = video()
  takeSnap(root, 'a', ['cut.json'], { now: new Date(2026, 11, 12, 9, 0, 0) })
  takeSnap(root, 'b', ['brief.md'], { now: new Date(2026, 11, 12, 10, 0, 0) })
  assert.deepEqual(listSnaps(root).map((s) => s.label), ['b', 'a'])
  assert.deepEqual(listSnaps(root, { file: 'cut.json' }).map((s) => s.label), ['a'])
})

test('parseSibling reads the old naming', () => {
  assert.deepEqual(parseSibling('cut.before-c108.json'), { target: 'cut.json', label: 'before-c108' })
  assert.deepEqual(parseSibling('editor-notes.before-r46.md'), { target: 'editor-notes.md', label: 'before-r46' })
  assert.deepEqual(parseSibling('candidates.old-20261212-before-a2.json'), { target: 'candidates.json', label: 'old-20261212-before-a2' })
  assert.equal(parseSibling('cut.json'), null)
})

test('import groups sibling backups by label, dates them, keeps the originals and runs once', () => {
  const root = video()
  writeFileSync(join(root, 'cut.before-c108.json'), '{"old":1}')
  writeFileSync(join(root, 'brief.before-c108.md'), 'old brief')
  writeFileSync(join(root, 'packaging', 'candidates.old-20261212-before-a2.json'), '{"old":2}')
  writeFileSync(join(root, 'unrelated.before-x.json'), '{}')
  const t = new Date(2026, 11, 10, 8, 0, 0)
  utimesSync(join(root, 'cut.before-c108.json'), t, t)
  assert.equal(findSiblings(root).length, 3)
  assert.equal(listSnaps(root).length, 0)
  const dry = importSiblings(root)
  assert.equal(dry.plan.length, 2)
  assert.equal(listSnaps(root).length, 0, 'dry run writes nothing')
  const r = importSiblings(root, { apply: true })
  assert.equal(r.made.length, 2)
  assert.ok(existsSync(join(root, 'cut.before-c108.json')), 'originals stay')
  const c108 = listSnaps(root).find((s) => s.label === 'before-c108')
  assert.deepEqual(c108.files.map((f) => f.path).sort(), ['brief.md', 'cut.json'])
  assert.ok(c108.id.startsWith('20261210-'))
  assert.equal(importSiblings(root, { apply: true }).made.length, 0)
  restoreSnap(root, 'before-c108', ['cut.json'])
  assert.equal(readFileSync(join(root, 'cut.json'), 'utf8'), '{"old":1}')
})

test('the CLI takes, lists, diffs and restores', () => {
  const root = video()
  let r = cli(root, ['before-c9', 'cut.json'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /before-c9/)
  writeFileSync(join(root, 'cut.json'), '{"v":3}')
  r = cli(root, ['list'])
  assert.match(r.stdout, /before-c9.*cut\.json/)
  r = cli(root, ['diff', 'before-c9', 'cut.json'])
  assert.match(r.stdout, /\+\{"v":3\}/)
  r = cli(root, ['restore', 'before-c9'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readFileSync(join(root, 'cut.json'), 'utf8'), '{"v":1}')
  r = cli(root, ['restore', 'nothing'])
  assert.equal(r.status, 2)
  r = cli(root, ['import-siblings'])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /nothing to import|dry run/i)
})
