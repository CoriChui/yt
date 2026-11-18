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

const quiet = (fn) => {
  const warn = []
  const orig = console.error
  console.error = (m) => warn.push(m)
  try { return { value: fn(), warn } } finally { console.error = orig }
}
const ROW = '{"at":"a","time":"0:01.0","what":"w"}'

test('readGlitches: an empty or blank file is an empty list with no warning', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  fs.writeFileSync(f, '')
  assert.deepEqual(quiet(() => readGlitches(f)), { value: [], warn: [] })
  fs.writeFileSync(f, '\n  \n\n')
  assert.deepEqual(quiet(() => readGlitches(f)), { value: [], warn: [] })
})

test('readGlitches: lines that are valid JSON but not a glitch row are skipped, with their line number', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  fs.writeFileSync(f, ['null', '5', '"text"', '{}', '{"time":"0:01.0"}', '{"what":"w"}', '{"time":1,"what":"w"}', ROW, ''].join('\n'))
  const { value, warn } = quiet(() => readGlitches(f))
  assert.equal(value.length, 1)
  assert.equal(warn.length, 7)
  assert.match(warn[0], /line 1 of/)
  assert.match(warn[6], /line 7 of/)
})

test('readGlitches: a file with Windows line ends or a byte order mark still reads', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  fs.writeFileSync(f, `﻿${ROW}\r\n${ROW}\r\n`)
  assert.deepEqual(quiet(() => readGlitches(f)), { value: [JSON.parse(ROW), JSON.parse(ROW)], warn: [] })
})

test('readGlitches: a file with no trailing newline reads its last row', () => {
  const f = path.join(tmp(), 'glitches.jsonl')
  fs.writeFileSync(f, `${ROW}\n${ROW}`)
  assert.equal(readGlitches(f).length, 2)
})

test('the same glitch logged twice is two rows (the log is a record, nothing is merged)', () => {
  const dir = project()
  for (let i = 0; i < 2; i++) assert.equal(run(dir, ['glitch', '0:12.3', 'flicker']).status, 0)
  assert.equal(readGlitches(path.join(dir, 'glitches.jsonl')).length, 2)
})

test('an empty or blank "what" is refused and nothing is written', () => {
  const dir = project()
  for (const what of ['', '   ']) {
    const r = run(dir, ['glitch', '0:12.3', what])
    assert.equal(r.status, 1)
    assert.match(r.stderr, /^yt eval: say what/)
  }
  assert.equal(fs.existsSync(path.join(dir, 'glitches.jsonl')), false)
})

test('wrong argument shapes are refused and nothing is written', () => {
  const dir = project()
  const cases = [
    ['glitch'],
    ['glitch', '0:12.3'],
    ['glitch', dir, '0:12.3', 'a', 'extra'],
    ['glitch', '0:12.3', 'flicker', '--owner'],
    ['glitch', '0:12.3', 'flicker', '--rule'],
    ['glitch', '0:12.3', 'flicker', '--bogus'],
  ]
  for (const args of cases) {
    const r = run(dir, args)
    assert.equal(r.status, 1, args.join(' '))
    assert.match(r.stderr, /^yt eval: /)
  }
  const notVideo = run(dir, ['glitch', tmp(), '0:12.3', 'x'])
  assert.equal(notVideo.status, 1)
  assert.match(notVideo.stderr, /not a video folder/)
  assert.equal(fs.existsSync(path.join(dir, 'glitches.jsonl')), false)
})

test('an empty --owner string is kept as an empty string', () => {
  const dir = project()
  assert.equal(run(dir, ['glitch', '0:12.3', 'flicker', '--owner', '']).status, 0)
  assert.equal(readGlitches(path.join(dir, 'glitches.jsonl'))[0].owner, '')
})
