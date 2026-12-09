import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { checkRaw } from '../lib/raw.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'rules.mjs')
const good = { video: 'AAAAAAAAAAA', speaker: 'Randy', concept: 'hooks', rule: 'Open on the result.', detail: 'Show the end first.', why: '', at: '1:05', backing: 'data' }
const line = (o) => JSON.stringify(o)

test('a clean line passes, blank lines are skipped', () => {
  assert.deepEqual(checkRaw([line(good), '', line({ ...good, at: '1:02:03', quote: 'One short sentence here.', faceOnly: true })]), [])
})

test('each missing required field is named', () => {
  for (const k of ['video', 'speaker', 'concept', 'rule', 'detail', 'why', 'at', 'backing']) {
    const o = { ...good }
    delete o[k]
    const p = checkRaw([line(o)])
    assert.ok(p.length >= 1 && p.every((x) => x.startsWith('line 1:')), k)
    assert.ok(p.some((x) => x.includes(k)), `${k}: ${p}`)
  }
})

test('a bad concept, backing, at and video are problems', () => {
  assert.match(checkRaw([line({ ...good, concept: 'nope' })])[0], /concept "nope"/)
  assert.match(checkRaw([line({ ...good, backing: 'vibes' })])[0], /backing "vibes"/)
  assert.match(checkRaw([line({ ...good, at: '90' })])[0], /at must be/)
  assert.match(checkRaw([line({ ...good, video: 'short' })])[0], /video must be/)
})

test('an unknown field is a problem', () => {
  assert.match(checkRaw([line({ ...good, extra: 1 })])[0], /unknown field "extra"/)
})

test('a quote with two sentences or over 40 words is a problem', () => {
  assert.match(checkRaw([line({ ...good, quote: 'One thing. Another thing.' })])[0], /more than one sentence/)
  assert.match(checkRaw([line({ ...good, quote: Array(41).fill('word').join(' ') })])[0], /40 words/)
})

test('an em-dash is a problem', () => {
  assert.match(checkRaw([line({ ...good, detail: 'a — b' })])[0], /detail has an em-dash/)
})

test('bad JSON names its line', () => {
  const p = checkRaw([line(good), '{nope'])
  assert.equal(p.length, 1)
  assert.match(p[0], /^line 2: not valid JSON/)
})

test('the CLI prints the per-concept summary, exit 1 on a bad file and 0 on a clean one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-rawcli-'))
  const clean = join(dir, 'clean.jsonl')
  const dirty = join(dir, 'dirty.jsonl')
  writeFileSync(clean, `${line(good)}\n${line({ ...good, concept: 'titles' })}\n${line(good)}\n`)
  writeFileSync(dirty, `${line(good)}\n${line({ ...good, backing: 'x' })}\n`)
  const run = (...files) => spawnSync(process.execPath, [CLI, 'raw-check', ...files], { encoding: 'utf8', cwd: '/' })
  const ok = run(clean)
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /3 lines \(hooks 2, titles 1\), 0 problems/)
  const bad = run(clean, dirty)
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, new RegExp(`^${dirty}:2: backing "x"`, 'm'))
  assert.match(bad.stdout, /5 lines \(hooks 4, titles 1\), 1 problems/)
})
