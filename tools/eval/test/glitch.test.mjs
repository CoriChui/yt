import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { appendGlitch, glitchRow, readGlitches } from '../lib/glitch.mjs'

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval.mjs')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-glitch-'))
const project = () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: path.join(dir, 'base') } }))
  return dir
}
const run = (cwd, args) => spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8' })

test('a row keeps the owner\'s words as given', () => {
  const words = '  the box is on the wrong text,  é "quoted"  '
  const r = glitchRow({ time: '1:02.5', what: 'box off', owner: words, rule: 'box-on-text', now: new Date('2026-11-18T10:00:00Z') })
  assert.equal(r.owner, words)
  assert.equal(r.at, '2026-11-18T10:00:00.000Z')
  assert.equal(r.time, '1:02.5')
  assert.equal(r.rule, 'box-on-text')
  assert.deepEqual(Object.keys(glitchRow({ time: '0:01.0', what: 'w', now: new Date() })), ['at', 'time', 'what'])
})

test('a time not in m:ss.s is refused', () => {
  for (const t of ['62.5', '1:2.5', '1:02', '1:02.55', 'abc', '1:60.0', '']) {
    assert.throws(() => glitchRow({ time: t, what: 'w', now: new Date() }), /m:ss\.s/, t)
  }
  assert.doesNotThrow(() => glitchRow({ time: '1:02:03.4', what: 'w', now: new Date() }))
})

test('readGlitches: missing file is empty, a bad line is skipped with a warning', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  assert.deepEqual(readGlitches(f), [])
  fs.writeFileSync(f, '{"at":"a","time":"0:01.0","what":"w"}\nnot json\n\n[1]\n')
  const warn = []
  const orig = console.error
  console.error = (m) => warn.push(m)
  try { assert.equal(readGlitches(f).length, 1) } finally { console.error = orig }
  assert.equal(warn.length, 2)
})

test('the command appends a row in the current video folder', () => {
  const dir = project()
  const r = run(dir, ['glitch', '0:12.3', 'flicker', '--owner', ' it flickers ', '--rule', 'flicker'])
  assert.equal(r.status, 0, r.stderr)
  const rows = readGlitches(path.join(dir, 'glitches.jsonl'))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].owner, ' it flickers ')
  assert.equal(rows[0].what, 'flicker')
})

test('a video folder can be the first positional', () => {
  const dir = project()
  const r = run(tmp(), ['glitch', dir, '0:12.3', 'flicker'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readGlitches(path.join(dir, 'glitches.jsonl')).length, 1)
})

test('a time not in m:ss.s is refused and nothing is written', () => {
  const dir = project()
  const r = run(dir, ['glitch', '12.3', 'flicker'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: .*m:ss\.s/)
  assert.equal(fs.existsSync(path.join(dir, 'glitches.jsonl')), false)
})

test('outside a video folder the command refuses with one line', () => {
  const dir = tmp()
  const r = spawnSync(process.execPath, [entry, 'glitch', '0:12.3', 'flicker'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: /)
  assert.equal(r.stderr.trim().split('\n').length, 1)
  assert.equal(fs.existsSync(path.join(dir, 'glitches.jsonl')), false)
  const r2 = run(tmp(), ['glitch', dir, '0:12.3', 'flicker'])
  assert.equal(r2.status, 1)
  assert.equal(r2.stderr.trim().split('\n').length, 1)
})

test('appendGlitch starts a new line when the file does not end with one', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  fs.writeFileSync(f, '{"at":"a","time":"0:01.0","what":"w"}')
  appendGlitch(f, { at: 'b', time: '0:02.0', what: 'x' })
  appendGlitch(f, { at: 'c', time: '0:03.0', what: 'y' })
  assert.equal(readGlitches(f).length, 3)
  assert.equal(fs.readFileSync(f, 'utf8').split('\n').length, 4)
})

test('a rule that is not a rule id is refused and nothing is written', () => {
  const dir = project()
  const r = run(dir, ['glitch', '1:02.5', 'box off', '--rule', 'Box On Text!'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: --rule/)
  assert.equal(fs.existsSync(path.join(dir, 'glitches.jsonl')), false)
})
